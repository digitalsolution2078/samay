import { createHmac } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Db } from '../db/pool';
import { withPlatform } from '../db/pool';
import { sweepSubscriptions } from '../services/billing';

/**
 * Background worker. Jobs live in Postgres and are claimed with FOR UPDATE SKIP LOCKED, so any number
 * of workers can run safely. Recurring maintenance runs on a simple interval.
 */
export interface WorkerOptions {
  db: Db;
  workerId: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

const BACKOFF_S = [30, 120, 600, 3600, 6 * 3600];

export async function deliverWebhooks(opts: WorkerOptions, limit = 20): Promise<number> {
  const http = opts.fetchImpl ?? fetch;
  return withPlatform(opts.db, async (c) => {
    const { rows } = await c.query(
      `SELECT d.id, d.payload, d.attempts, e.url, e.secret FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id = d.endpoint_id
        WHERE d.status = 'pending' AND d.next_attempt_at <= now() AND e.active ORDER BY d.next_attempt_at LIMIT $1 FOR UPDATE OF d SKIP LOCKED`,
      [limit],
    );
    for (const d of rows) {
      const body = JSON.stringify(d.payload);
      const t = Math.floor(Date.now() / 1000);
      const sig = createHmac('sha256', d.secret).update(`${t}.${body}`).digest('hex');
      let status = 0;
      let error: string | null = null;
      try {
        const res = await http(d.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-samay-signature': `t=${t},v1=${sig}`, 'x-samay-delivery': d.id, 'user-agent': 'SAMAY-Webhooks/1.0' },
          body,
          redirect: 'manual',
          signal: AbortSignal.timeout(10_000),
        });
        status = res.status;
      } catch (e) {
        error = (e as Error).message.slice(0, 300);
      }
      const ok = status >= 200 && status < 300;
      const attempts = d.attempts + 1;
      const failed = !ok && attempts >= BACKOFF_S.length + 1;
      await c.query(
        `UPDATE webhook_deliveries SET attempts = $2, last_status_code = $3, last_error = $4,
                status = CASE WHEN $5 THEN 'delivered' WHEN $6 THEN 'failed' ELSE 'pending' END,
                delivered_at = CASE WHEN $5 THEN now() ELSE NULL END,
                next_attempt_at = now() + make_interval(secs => $7) WHERE id = $1`,
        [d.id, attempts, status || null, error, ok, failed, BACKOFF_S[Math.min(attempts - 1, BACKOFF_S.length - 1)]],
      );
    }
    return rows.length;
  });
}

/** Redact precise coordinates older than each organization's retention window (geofence result is kept). */
export async function redactExpiredLocations(c: PoolClient): Promise<number> {
  const r = await c.query(`
    UPDATE attendance_events a SET lat = NULL, lng = NULL, accuracy_m = NULL, location_redacted_at = now()
      FROM attendance_policy_versions v
     WHERE v.policy_id = a.policy_id AND v.version = a.policy_version AND a.lat IS NOT NULL
       AND a.occurred_at < now() - make_interval(days => coalesce((v.config->>'locationRetentionDays')::int, 90))`);
  const s = await c.query(`
    UPDATE sos_events SET lat = NULL, lng = NULL, accuracy_m = NULL WHERE lat IS NOT NULL AND created_at < now() - interval '30 days'`);
  return (r.rowCount ?? 0) + (s.rowCount ?? 0);
}

async function runJob(c: PoolClient, job: { kind: string; payload: Record<string, unknown> }): Promise<void> {
  switch (job.kind) {
    case 'push.send':
      // Push delivery (FCM/APNs via Expo push service) requires credentials; until configured, in-app notifications are the source of truth.
      return;
    case 'announcement.fanout': {
      const { orgId, announcementId } = job.payload as { orgId: string; announcementId: string };
      const a = (await c.query('SELECT title, body FROM announcements WHERE id = $1', [announcementId])).rows[0];
      if (!a) return;
      await c.query(
        `INSERT INTO notifications (org_id, user_id, kind, title, body, data, dedupe_key)
         SELECT $1, m.user_id, 'announcement', $2, $3, jsonb_build_object('announcementId', $4::text), 'ann:' || $4 FROM memberships m WHERE m.org_id = $1 AND m.status = 'active'
         ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
        [orgId, a.title, a.body, announcementId],
      );
      return;
    }
    default:
      throw new Error(`Unknown job kind ${job.kind}`);
  }
}

export async function processJobs(opts: WorkerOptions, limit = 50): Promise<number> {
  return withPlatform(opts.db, async (c) => {
    const { rows } = await c.query(
      `SELECT id, kind, payload, attempts, max_attempts FROM jobs WHERE done_at IS NULL AND run_at <= now() AND attempts < max_attempts
        ORDER BY run_at LIMIT $1 FOR UPDATE SKIP LOCKED`,
      [limit],
    );
    for (const j of rows) {
      await c.query('SAVEPOINT job');
      try {
        await runJob(c, j);
        await c.query('UPDATE jobs SET done_at = now(), attempts = attempts + 1, locked_by = $2 WHERE id = $1', [j.id, opts.workerId]);
        await c.query('RELEASE SAVEPOINT job');
      } catch (e) {
        await c.query('ROLLBACK TO SAVEPOINT job');
        await c.query("UPDATE jobs SET attempts = attempts + 1, last_error = $2, run_at = now() + make_interval(secs => 60 * (attempts + 1)) WHERE id = $1", [j.id, (e as Error).message.slice(0, 500)]);
      }
    }
    return rows.length;
  });
}

export async function dailyMaintenance(opts: WorkerOptions) {
  const billing = await withPlatform(opts.db, (c) => sweepSubscriptions(c));
  const redacted = await withPlatform(opts.db, (c) => redactExpiredLocations(c));
  await withPlatform(opts.db, (c) => c.query("DELETE FROM otp_challenges WHERE created_at < now() - interval '2 days'"));
  await withPlatform(opts.db, (c) => c.query("DELETE FROM qr_nonce_uses WHERE used_at < now() - interval '2 days'"));
  return { billing, redacted };
}
