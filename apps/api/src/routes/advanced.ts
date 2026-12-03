import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { summarize, localDateKey } from '@samay/core';
import { camel, camelAll, withOrg, withPlatform } from '../db/pool';
import { orgTx, selfTx, withStatus } from '../lib/tx';
import { can, employeeInScope } from '../lib/context';
import { audit, enqueueJob, notify } from '../lib/audit';
import { AppError, badRequest, forbidden, notFound } from '../lib/errors';
import { hashToken, randomToken } from '../lib/crypto';
import { assertFeature } from '../services/orgs';
import { effectiveBranding } from '../services/branding';
import { computeDays } from '../services/days';
import { recordAttendance, stateFor } from '../services/attendance';

const id = z.object({ id: z.string().uuid() });
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const WEBHOOK_EVENTS = ['employee.created', 'employee.updated', 'employee.deactivated', 'attendance.checked_in', 'attendance.checked_out', 'attendance.flagged', 'attendance.corrected', 'leave.requested', 'leave.approved', 'leave.rejected', 'subscription.updated'] as const;
/** API-key scopes are a read-mostly subset of org permissions. */
const API_SCOPES = ['employees.read', 'attendance.read', 'leave.read', 'reports.read', 'branches.read', 'holidays.read'] as const;

export const advancedRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;

  // ================================================================ ID cards
  app.post('/id-cards', { schema: { tags: ['id-cards'], body: z.object({ employeeId: z.string().uuid(), validUntil: dateKey.nullable().optional() }) } }, async (req, reply) =>
    orgTx(app, req, 'idcards.manage', async (c, ctx) => {
      await assertFeature(c, ctx.orgId, 'idcards');
      const e = (await c.query('SELECT id, employee_code, status FROM employees WHERE org_id = $1 AND id = $2', [ctx.orgId, req.body.employeeId])).rows[0];
      if (!e || e.status !== 'active') throw notFound('Active employee');
      await c.query('UPDATE id_cards SET revoked_at = now() WHERE org_id = $1 AND employee_id = $2 AND revoked_at IS NULL', [ctx.orgId, e.id]);
      const token = randomToken(18);
      const serial = `${e.employee_code}-${Date.now().toString(36).toUpperCase()}`;
      const { rows } = await c.query('INSERT INTO id_cards (org_id, employee_id, serial, public_token, valid_until, issued_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [
        ctx.orgId, e.id, serial, token, req.body.validUntil ?? null, ctx.userId,
      ]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'idcard.issued', targetType: 'employee', targetId: e.id });
      return withStatus(reply, 201, { ...camel<Record<string, unknown>>(rows[0]), verifyUrl: `${config.PUBLIC_WEB_URL}/verify/id/${token}` });
    }),
  );

  app.post('/id-cards/:id/revoke', { schema: { tags: ['id-cards'], params: id } }, async (req) =>
    orgTx(app, req, 'idcards.manage', async (c, ctx) => {
      const r = await c.query('UPDATE id_cards SET revoked_at = now() WHERE org_id = $1 AND id = $2 AND revoked_at IS NULL', [ctx.orgId, req.params.id]);
      if (!r.rowCount) throw notFound('Active ID card');
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'idcard.revoked', targetType: 'id_card', targetId: req.params.id });
      return { ok: true };
    }),
  );

  app.get('/id-cards/me', { schema: { tags: ['id-cards'] } }, async (req) =>
    selfTx(app, req, async (c, ctx) => {
      const r = (
        await c.query(
          `SELECT k.*, e.full_name, e.employee_code, e.designation, e.photo_url, d.name AS department, o.name AS org_name, o.logo_url, o.brand_color, o.id_card_template
             FROM id_cards k JOIN employees e ON e.id = k.employee_id LEFT JOIN departments d ON d.id = e.department_id JOIN organizations o ON o.id = k.org_id
            WHERE k.org_id = $1 AND k.employee_id = $2 AND k.revoked_at IS NULL`,
          [ctx.orgId, ctx.employeeId],
        )
      ).rows[0];
      if (!r) return { card: null };
      const branding = await effectiveBranding(c, ctx.orgId, r);
      const { brand_color: _bc, id_card_template: _t, ...rest } = r;
      return {
        card: { ...camel<Record<string, unknown>>(rest), logoUrl: branding.logoUrl, verifyUrl: `${config.PUBLIC_WEB_URL}/verify/id/${r.public_token}` },
        branding,
      };
    }),
  );

  app.get('/id-cards', { schema: { tags: ['id-cards'] } }, async (req) =>
    orgTx(app, req, 'idcards.manage', async (c, ctx) => ({
      cards: camelAll((await c.query('SELECT k.id, k.serial, k.valid_until, k.revoked_at, k.issued_at, e.full_name, e.employee_code FROM id_cards k JOIN employees e ON e.id = k.employee_id WHERE k.org_id = $1 ORDER BY k.issued_at DESC LIMIT 500', [ctx.orgId])).rows),
    })),
  );

  // ================================================================ attendance certificates
  app.post('/certificates', {
    schema: { tags: ['certificates'], body: z.object({ employeeId: z.string().uuid(), periodStart: dateKey, periodEnd: dateKey, signatory: z.object({ name: z.string().min(2).max(120), title: z.string().min(2).max(120) }), supersedesId: z.string().uuid().optional() }) },
  }, async (req, reply) =>
    orgTx(app, req, 'certificates.manage', async (c, ctx) => {
      await assertFeature(c, ctx.orgId, 'certificates');
      const b = req.body;
      if (b.periodEnd < b.periodStart) throw badRequest('invalid_range', 'End date is before start date');
      const today = localDateKey(app.deps.now(), ctx.org.timezone);
      if (b.periodEnd >= today) throw badRequest('period_not_closed', 'Certificates can only cover completed days');
      const e = (await c.query('SELECT id, full_name, designation, branch_id, team_id FROM employees WHERE org_id = $1 AND id = $2', [ctx.orgId, b.employeeId])).rows[0];
      if (!e || !employeeInScope(ctx, e)) throw notFound('Employee');
      const [res] = await computeDays(c, { orgId: ctx.orgId, tz: ctx.org.timezone, weeklyOff: ctx.org.weeklyOff, employeeIds: [e.id], start: b.periodStart, end: b.periodEnd, now: app.deps.now(), verifiedOnly: true });
      const s = summarize(res?.days ?? []);
      const data = { scheduledDays: s.scheduledDays, presentDays: s.presentDays, halfDays: s.halfDays, leaveDays: s.leaveDays, workedHours: Math.round(s.workedMinutes / 6) / 10, attendancePercent: s.attendancePercent, basis: 'verified attendance records only' };
      const token = randomToken(18);
      const number = `CERT-${new Date().getFullYear()}-${randomToken(4).toUpperCase().replace(/[^A-Z0-9]/g, 'X')}`;
      if (b.supersedesId) await c.query("UPDATE certificates SET status = 'revoked', revoked_at = now() WHERE org_id = $1 AND id = $2", [ctx.orgId, b.supersedesId]);
      const { rows } = await c.query(
        'INSERT INTO certificates (org_id, employee_id, number, public_token, period_start, period_end, data, signatory, issued_by, supersedes_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',
        [ctx.orgId, e.id, number, token, b.periodStart, b.periodEnd, data, b.signatory, ctx.userId, b.supersedesId ?? null],
      );
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'certificate.issued', targetType: 'certificate', targetId: rows[0].id });
      return withStatus(reply, 201, { ...camel<Record<string, unknown>>(rows[0]), verifyUrl: `${config.PUBLIC_WEB_URL}/verify/certificate/${token}` });
    }),
  );

  app.post('/certificates/:id/revoke', { schema: { tags: ['certificates'], params: id, body: z.object({ reason: z.string().min(3).max(300) }) } }, async (req) =>
    orgTx(app, req, 'certificates.manage', async (c, ctx) => {
      const r = await c.query("UPDATE certificates SET status = 'revoked', revoked_at = now() WHERE org_id = $1 AND id = $2 AND status = 'issued'", [ctx.orgId, req.params.id]);
      if (!r.rowCount) throw notFound('Issued certificate');
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'certificate.revoked', targetType: 'certificate', targetId: req.params.id, meta: { reason: req.body.reason } });
      return { ok: true };
    }),
  );

  app.get('/certificates', { schema: { tags: ['certificates'], querystring: z.object({ mine: z.coerce.boolean().optional() }) } }, async (req) =>
    orgTx(app, req, null, async (c, ctx) => {
      const mine = req.query.mine || !can(ctx, 'certificates.manage');
      if (mine && !ctx.employeeId) return { certificates: [] };
      const { rows } = await c.query(
        `SELECT k.*, e.full_name FROM certificates k JOIN employees e ON e.id = k.employee_id WHERE k.org_id = $1 ${mine ? 'AND k.employee_id = $2' : ''} ORDER BY k.issued_at DESC LIMIT 300`,
        mine ? [ctx.orgId, ctx.employeeId] : [ctx.orgId],
      );
      return { certificates: rows.map((r) => ({ ...camel<Record<string, unknown>>(r), verifyUrl: `${config.PUBLIC_WEB_URL}/verify/certificate/${r.public_token}` })) };
    }),
  );

  // ================================================================ SOS (no silent location; explicit opt-in per alert)
  app.post('/sos', {
    config: { rateLimit: { max: 5, timeWindow: '10 minutes' } },
    schema: { tags: ['sos'], body: z.object({ message: z.string().max(500).optional(), shareLocation: z.boolean().default(false), location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracyM: z.number().min(0).max(100000) }).optional() }) },
  }, async (req, reply) =>
    selfTx(app, req, async (c, ctx) => {
      const b = req.body;
      if (b.location && !b.shareLocation) throw badRequest('location_consent_required', 'Location is only sent when you choose to share it');
      const emp = (await c.query('SELECT full_name, branch_id, emergency_contact FROM employees WHERE org_id = $1 AND id = $2', [ctx.orgId, ctx.employeeId])).rows[0];
      const { rows } = await c.query('INSERT INTO sos_events (org_id, employee_id, message, location_shared, lat, lng, accuracy_m) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, created_at', [
        ctx.orgId, ctx.employeeId, b.message ?? null, b.shareLocation && !!b.location, b.shareLocation ? b.location?.lat ?? null : null, b.shareLocation ? b.location?.lng ?? null : null, b.shareLocation ? b.location?.accuracyM ?? null : null,
      ]);
      const { rows: receivers } = await c.query(
        `SELECT DISTINCT m.user_id FROM memberships m JOIN roles r ON r.id = m.role_id
          WHERE m.org_id = $1 AND m.status = 'active' AND 'sos.receive' = ANY(r.permissions) AND m.user_id <> $2
            AND (r.scope = 'organization' OR $3::uuid = ANY(m.scope_branch_ids)) LIMIT 50`,
        [ctx.orgId, ctx.userId, emp.branch_id],
      );
      for (const r of receivers) {
        await notify(c, { orgId: ctx.orgId, userId: r.user_id, kind: 'sos.alert', title: `SOS: ${emp.full_name}`, body: b.message ?? 'Emergency assistance requested', data: { sosId: rows[0].id, locationShared: b.shareLocation && !!b.location }, dedupeKey: `sos:${rows[0].id}` });
      }
      await c.query('UPDATE sos_events SET delivered_count = $3 WHERE org_id = $1 AND id = $2', [ctx.orgId, rows[0].id, receivers.length]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'sos.sent', targetType: 'sos', targetId: rows[0].id, meta: { receivers: receivers.length, locationShared: b.shareLocation && !!b.location } });
      return withStatus(reply, 201, {
        id: rows[0].id,
        deliveredTo: receivers.length,
        emergencyContact: emp.emergency_contact ?? null,
        disclaimer: 'SAMAY is not an emergency service. In danger, call Nepal Police 100, Ambulance 102 or Fire 101.',
      });
    }),
  );

  app.get('/sos', { schema: { tags: ['sos'] } }, async (req) =>
    orgTx(app, req, 'sos.receive', async (c, ctx) => ({
      alerts: camelAll((await c.query('SELECT s.*, e.full_name, e.phone FROM sos_events s JOIN employees e ON e.id = s.employee_id WHERE s.org_id = $1 ORDER BY s.created_at DESC LIMIT 100', [ctx.orgId])).rows),
    })),
  );

  app.post('/sos/:id/acknowledge', { schema: { tags: ['sos'], params: id } }, async (req) =>
    orgTx(app, req, 'sos.receive', async (c, ctx) => {
      await c.query('UPDATE sos_events SET acknowledged_by = $3, acknowledged_at = now() WHERE org_id = $1 AND id = $2 AND acknowledged_at IS NULL', [ctx.orgId, req.params.id, ctx.userId]);
      return { ok: true };
    }),
  );

  // ================================================================ API keys (scoped, hashed, rotatable)
  app.post('/integrations/api-keys', { schema: { tags: ['integrations'], body: z.object({ name: z.string().min(2).max(80), scopes: z.array(z.enum(API_SCOPES)).min(1), expiresInDays: z.number().int().min(1).max(730).optional() }) } }, async (req, reply) =>
    orgTx(app, req, 'integrations.manage', async (c, ctx) => {
      await assertFeature(c, ctx.orgId, 'integrations.api');
      const secret = `smy_${randomToken(30)}`;
      const prefix = secret.slice(0, 16);
      const { rows } = await c.query(
        'INSERT INTO api_keys (org_id, name, prefix, key_hash, scopes, expires_at, created_by) VALUES ($1,$2,$3,$4,$5, CASE WHEN $6::int IS NULL THEN NULL ELSE now() + make_interval(days => $6) END, $7) RETURNING id, prefix, scopes, expires_at',
        [ctx.orgId, req.body.name, prefix, hashToken(secret, config.TOKEN_PEPPER), req.body.scopes, req.body.expiresInDays ?? null, ctx.userId],
      );
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'api_key.created', targetType: 'api_key', targetId: rows[0].id, meta: { scopes: req.body.scopes } });
      return withStatus(reply, 201, { ...camel<Record<string, unknown>>(rows[0]), secret, note: 'Store this key now. It cannot be shown again.' });
    }),
  );

  app.get('/integrations/api-keys', { schema: { tags: ['integrations'] } }, async (req) =>
    orgTx(app, req, 'integrations.manage', async (c, ctx) => ({
      keys: camelAll((await c.query('SELECT id, name, prefix, scopes, last_used_at, expires_at, revoked_at, created_at FROM api_keys WHERE org_id = $1 ORDER BY created_at DESC', [ctx.orgId])).rows),
    })),
  );

  app.delete('/integrations/api-keys/:id', { schema: { tags: ['integrations'], params: id } }, async (req) =>
    orgTx(app, req, 'integrations.manage', async (c, ctx) => {
      await c.query('UPDATE api_keys SET revoked_at = now() WHERE org_id = $1 AND id = $2 AND revoked_at IS NULL', [ctx.orgId, req.params.id]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'api_key.revoked', targetType: 'api_key', targetId: req.params.id });
      return { ok: true };
    }),
  );

  // ================================================================ webhooks (HMAC-signed, retried by worker)
  app.post('/integrations/webhooks', { schema: { tags: ['integrations'], body: z.object({ url: z.string().url().max(500), events: z.array(z.enum(WEBHOOK_EVENTS)).min(1) }) } }, async (req, reply) =>
    orgTx(app, req, 'integrations.manage', async (c, ctx) => {
      await assertFeature(c, ctx.orgId, 'integrations.webhooks');
      const u = new URL(req.body.url);
      if (config.NODE_ENV === 'production' && u.protocol !== 'https:') throw badRequest('https_required', 'Webhook URLs must use HTTPS');
      if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?$)/.test(u.hostname) && config.NODE_ENV === 'production') throw badRequest('private_url', 'Webhook URL must be publicly reachable');
      const secret = `whsec_${randomToken(24)}`;
      const { rows } = await c.query('INSERT INTO webhook_endpoints (org_id, url, secret, events) VALUES ($1,$2,$3,$4) RETURNING id, url, events, active, created_at', [ctx.orgId, req.body.url, secret, req.body.events]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'webhook.created', targetType: 'webhook', targetId: rows[0].id });
      return withStatus(reply, 201, { ...camel<Record<string, unknown>>(rows[0]), secret, signing: 'Header X-Samay-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<body>">. Reject if |now − t| > 300s.' });
    }),
  );

  app.get('/integrations/webhooks', { schema: { tags: ['integrations'] } }, async (req) =>
    orgTx(app, req, 'integrations.manage', async (c, ctx) => ({
      endpoints: camelAll((await c.query('SELECT id, url, events, active, created_at FROM webhook_endpoints WHERE org_id = $1 ORDER BY created_at', [ctx.orgId])).rows),
      recentDeliveries: camelAll((await c.query('SELECT id, endpoint_id, event, status, attempts, last_status_code, last_error, delivered_at, created_at FROM webhook_deliveries WHERE org_id = $1 ORDER BY created_at DESC LIMIT 100', [ctx.orgId])).rows),
      events: WEBHOOK_EVENTS,
    })),
  );

  app.delete('/integrations/webhooks/:id', { schema: { tags: ['integrations'], params: id } }, async (req) =>
    orgTx(app, req, 'integrations.manage', async (c, ctx) => {
      await c.query('DELETE FROM webhook_endpoints WHERE org_id = $1 AND id = $2', [ctx.orgId, req.params.id]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'webhook.deleted', targetType: 'webhook', targetId: req.params.id });
      return { ok: true };
    }),
  );

  // ================================================================ biometric devices (push model via LAN gateway; no biometric templates)
  app.post('/devices', { schema: { tags: ['devices'], body: z.object({ name: z.string().min(2).max(80), vendor: z.string().min(2).max(60), model: z.string().max(60).optional(), serial: z.string().max(80).optional(), branchId: z.string().uuid().optional() }) } }, async (req, reply) =>
    orgTx(app, req, 'devices.manage', async (c, ctx) => {
      await assertFeature(c, ctx.orgId, 'devices.biometric');
      const key = `smyd_${randomToken(30)}`;
      const { rows } = await c.query('INSERT INTO devices (org_id, branch_id, name, vendor, model, serial, key_prefix, key_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id', [
        ctx.orgId, req.body.branchId ?? null, req.body.name, req.body.vendor, req.body.model ?? null, req.body.serial ?? null, key.slice(0, 17), hashToken(key, config.TOKEN_PEPPER),
      ]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'device.registered', targetType: 'device', targetId: rows[0].id });
      return withStatus(reply, 201, { id: rows[0].id, deviceKey: key, note: 'Configure this key in the SAMAY gateway. It cannot be shown again.' });
    }),
  );

  app.get('/devices', { schema: { tags: ['devices'] } }, async (req) =>
    orgTx(app, req, 'devices.manage', async (c, ctx) => ({
      devices: camelAll((await c.query('SELECT id, branch_id, name, vendor, model, serial, status, last_seen_at, created_at FROM devices WHERE org_id = $1 ORDER BY name', [ctx.orgId])).rows),
      syncLogs: camelAll((await c.query('SELECT * FROM device_sync_logs WHERE org_id = $1 ORDER BY created_at DESC LIMIT 50', [ctx.orgId])).rows),
    })),
  );

  app.put('/devices/:id/users', { schema: { tags: ['devices'], params: id, body: z.object({ mappings: z.array(z.object({ deviceUserId: z.string().min(1).max(40), employeeId: z.string().uuid() })).max(5000) }) } }, async (req) =>
    orgTx(app, req, 'devices.manage', async (c, ctx) => {
      const dev = (await c.query('SELECT id FROM devices WHERE org_id = $1 AND id = $2', [ctx.orgId, req.params.id])).rows[0];
      if (!dev) throw notFound('Device');
      await c.query('DELETE FROM device_user_map WHERE org_id = $1 AND device_id = $2', [ctx.orgId, dev.id]);
      for (const m of req.body.mappings) await c.query('INSERT INTO device_user_map (org_id, device_id, device_user_id, employee_id) VALUES ($1,$2,$3,$4)', [ctx.orgId, dev.id, m.deviceUserId, m.employeeId]);
      return { mapped: req.body.mappings.length };
    }),
  );

  /** Gateway ingestion: punches identified by (device, device user id, timestamp). Idempotent per punch. */
  app.post('/devices/ingest', {
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    schema: { tags: ['devices'], security: [], body: z.object({ punches: z.array(z.object({ deviceUserId: z.string().min(1).max(40), at: z.coerce.date(), direction: z.enum(['in', 'out', 'break_start', 'break_end', 'auto']).default('auto') })).min(1).max(1000) }) },
  }, async (req) => {
    const key = req.headers['x-device-key'];
    if (typeof key !== 'string' || !key.startsWith('smyd_')) throw new AppError(401, 'invalid_device_key', 'Device key required');
    const dev = await withPlatform(db, async (c) => (await c.query("SELECT id, org_id, key_hash, status FROM devices WHERE key_prefix = $1", [key.slice(0, 17)])).rows[0]);
    if (!dev || dev.status !== 'active' || dev.key_hash !== hashToken(key, config.TOKEN_PEPPER)) throw new AppError(401, 'invalid_device_key', 'Invalid device key');
    const org = await withPlatform(db, async (c) => (await c.query('SELECT timezone, status FROM organizations WHERE id = $1', [dev.org_id])).rows[0]);
    if (org.status !== 'active') throw forbidden('Organization is not active');
    const map = await withOrg(db, { orgId: dev.org_id, userId: null }, async (c) => new Map((await c.query('SELECT device_user_id, employee_id FROM device_user_map WHERE org_id = $1 AND device_id = $2', [dev.org_id, dev.id])).rows.map((r) => [r.device_user_id, r.employee_id])));
    let accepted = 0;
    let duplicates = 0;
    const errors: Array<{ deviceUserId: string; at: string; code: string }> = [];
    const punches = [...req.body.punches].sort((a, b) => a.at.getTime() - b.at.getTime());
    for (const p of punches) {
      const empId = map.get(p.deviceUserId);
      if (!empId) {
        errors.push({ deviceUserId: p.deviceUserId, at: p.at.toISOString(), code: 'unmapped_user' });
        continue;
      }
      // Deterministic client id → re-sending the same punch is a no-op.
      const clientEventId = uuidFromString(`${dev.id}:${p.deviceUserId}:${p.at.toISOString()}`);
      try {
        await withOrg(db, { orgId: dev.org_id, userId: null }, async (c) => {
          let type: 'check_in' | 'check_out' | 'break_start' | 'break_end' = p.direction === 'out' ? 'check_out' : p.direction === 'break_start' ? 'break_start' : p.direction === 'break_end' ? 'break_end' : 'check_in';
          if (p.direction === 'auto') {
            type = (await stateFor(c, dev.org_id, empId, p.at)) === 'off' ? 'check_in' : 'check_out';
          }
          const owner = (await c.query("SELECT m.user_id FROM memberships m JOIN roles r ON r.id = m.role_id WHERE m.org_id = $1 AND r.key = 'owner' LIMIT 1", [dev.org_id])).rows[0];
          const res = await recordAttendance(
            c,
            { orgId: dev.org_id, userId: owner.user_id, employeeId: empId, tz: org.timezone, now: p.at > app.deps.now() ? app.deps.now() : p.at, manualBy: owner.user_id },
            { clientEventId, type, method: 'biometric', note: `Device ${dev.id}` },
          );
          if (res.duplicate) duplicates++;
          else accepted++;
        });
      } catch (e) {
        if (e instanceof AppError) errors.push({ deviceUserId: p.deviceUserId, at: p.at.toISOString(), code: e.code });
        else throw e;
      }
    }
    await withOrg(db, { orgId: dev.org_id, userId: null }, async (c) => {
      await c.query('UPDATE devices SET last_seen_at = now() WHERE org_id = $1 AND id = $2', [dev.org_id, dev.id]);
      await c.query('INSERT INTO device_sync_logs (org_id, device_id, received, accepted, duplicates, rejected, errors) VALUES ($1,$2,$3,$4,$5,$6,$7)', [dev.org_id, dev.id, punches.length, accepted, duplicates, errors.length, JSON.stringify(errors.slice(0, 200))]);
    });
    return { received: punches.length, accepted, duplicates, rejected: errors.length, errors: errors.slice(0, 200) };
  });

  // ================================================================ org announcements
  app.post('/announcements', { schema: { tags: ['announcements'], body: z.object({ title: z.string().min(3).max(120), body: z.string().min(3).max(2000) }) } }, async (req, reply) =>
    orgTx(app, req, 'announcements.manage', async (c, ctx) => {
      const { rows } = await c.query('INSERT INTO announcements (org_id, title, body, published_at, created_by) VALUES ($1,$2,$3,now(),$4) RETURNING id', [ctx.orgId, req.body.title, req.body.body, ctx.userId]);
      await enqueueJob(c, 'announcement.fanout', { orgId: ctx.orgId, announcementId: rows[0].id });
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'announcement.published', targetId: rows[0].id });
      return withStatus(reply, 201, { id: rows[0].id });
    }),
  );
};

/** RFC 4122 v5-style deterministic UUID from a string (SHA-1 based). */
function uuidFromString(s: string): string {
  const h = createHash('sha1').update(`samay-device:${s}`).digest();
  h[6] = (h[6]! & 0x0f) | 0x50;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const hex = h.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
