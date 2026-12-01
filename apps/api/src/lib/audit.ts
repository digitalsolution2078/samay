import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

export interface AuditEntry {
  orgId: string | null;
  actorUserId: string | null;
  actorKind?: 'user' | 'platform' | 'api_key' | 'system' | 'device';
  action: string;
  targetType?: string;
  targetId?: string;
  justification?: string;
  ip?: string;
  /** Must never contain secrets, OTPs, tokens or passwords. */
  meta?: Record<string, unknown>;
}

export async function audit(c: PoolClient, e: AuditEntry): Promise<void> {
  await c.query(
    `INSERT INTO audit_logs (org_id, actor_user_id, actor_kind, action, target_type, target_id, justification, ip, meta)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [e.orgId, e.actorUserId, e.actorKind ?? 'user', e.action, e.targetType ?? null, e.targetId ?? null, e.justification ?? null, e.ip ?? null, e.meta ?? {}],
  );
}

/** Queue a background job (webhooks, notifications, emails, retention). */
export async function enqueueJob(c: PoolClient, kind: string, payload: Record<string, unknown>, opts: { runAt?: Date; dedupeKey?: string } = {}): Promise<void> {
  await c.query(
    `INSERT INTO jobs (kind, payload, run_at, dedupe_key) VALUES ($1, $2, coalesce($3, now()), $4) ON CONFLICT (dedupe_key) DO NOTHING`,
    [kind, payload, opts.runAt ?? null, opts.dedupeKey ?? null],
  );
}

/** Fan an org event out to subscribed webhook endpoints (delivered by the worker). */
export async function emitWebhook(c: PoolClient, orgId: string, event: string, data: Record<string, unknown>): Promise<void> {
  await c.query(
    `INSERT INTO webhook_deliveries (org_id, endpoint_id, event, payload)
     SELECT org_id, id, $2, jsonb_build_object('id', gen_random_uuid(), 'event', $2::text, 'created_at', now(), 'data', $3::jsonb)
       FROM webhook_endpoints WHERE org_id = $1 AND active AND $2 = ANY(events)`,
    [orgId, event, data],
  );
}

/** In-app notification with dedupe (push delivery is queued for the worker). */
export async function notify(
  c: PoolClient,
  n: { orgId: string | null; userId: string; kind: string; title: string; body: string; data?: Record<string, unknown>; dedupeKey?: string },
): Promise<void> {
  // No RETURNING / ON CONFLICT: both make RLS apply the recipient-only SELECT policy to the new row.
  // Dedupe is enforced by the unique index; a duplicate is rolled back to a savepoint and ignored.
  const id = randomUUID();
  await c.query('SAVEPOINT notify_insert');
  let inserted = true;
  try {
    await c.query(
      'INSERT INTO notifications (id, org_id, user_id, kind, title, body, data, dedupe_key) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [id, n.orgId, n.userId, n.kind, n.title, n.body, n.data ?? {}, n.dedupeKey ?? null],
    );
    await c.query('RELEASE SAVEPOINT notify_insert');
  } catch (e) {
    await c.query('ROLLBACK TO SAVEPOINT notify_insert');
    if ((e as { code?: string }).code !== '23505') throw e;
    inserted = false;
  }
  if (inserted) await enqueueJob(c, 'push.send', { notificationId: id });
}
