import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { isValidTimezone } from '@samay/core';
import { requireUser } from '../lib/context';
import { withOrg, withPlatform, camel } from '../db/pool';
import { badRequest } from '../lib/errors';

const prefsSchema = z.object({
  locale: z.enum(['en', 'ne']).optional(),
  calendar: z.enum(['BS', 'AD']).optional(),
  showSecondaryCalendar: z.boolean().optional(),
  timeFormat: z.enum(['12h', '24h']).optional(),
  numerals: z.enum(['auto', 'latin', 'devanagari']).optional(),
  theme: z.enum(['system', 'light', 'dark']).optional(),
  timezone: z.string().max(64).nullable().optional(),
  quietHours: z.object({ start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/) }).nullable().optional(),
  notificationPrefs: z.record(z.string(), z.boolean()).optional(),
  lastOrgId: z.string().uuid().nullable().optional(),
  onboardingCompleted: z.boolean().optional(),
});

export const meRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;

  app.get('/me', { schema: { tags: ['me'] } }, async (req) => {
    const a = requireUser(req);
    return withOrg(db, { orgId: null, userId: a.userId }, async (c) => {
      const u = (await c.query('SELECT id, email, email_verified_at, phone, phone_verified_at, full_name, avatar_url, platform_role, created_at FROM users WHERE id = $1', [a.userId])).rows[0];
      const p = (await c.query('SELECT * FROM user_preferences WHERE user_id = $1', [a.userId])).rows[0];
      const orgs = (
        await c.query(
          `SELECT o.id, o.name, o.logo_url, o.code, o.status AS org_status, o.timezone, o.default_calendar, r.key AS role_key, r.name AS role_name, r.name_ne AS role_name_ne,
                  r.permissions, r.scope, m.employee_id, m.status
             FROM memberships m JOIN organizations o ON o.id = m.org_id JOIN roles r ON r.id = m.role_id
            WHERE m.user_id = $1 AND m.status = 'active' ORDER BY o.name`,
          [a.userId],
        )
      ).rows;
      // join_requests are tenant-scoped; this narrow privileged count is limited to the caller's own requests.
      const pending = await withPlatform(db, async (p) => (await p.query("SELECT count(*)::int AS n FROM join_requests WHERE user_id = $1 AND status = 'pending'", [a.userId])).rows[0].n as number);
      return {
        user: { id: u.id, email: u.email, emailVerified: !!u.email_verified_at, phone: u.phone, phoneVerified: !!u.phone_verified_at, fullName: u.full_name, avatarUrl: u.avatar_url, platformRole: u.platform_role, createdAt: u.created_at },
        preferences: p ? camel(p) : null,
        organizations: orgs.map((o) => ({
          id: o.id,
          name: o.name,
          logoUrl: o.logo_url,
          status: o.org_status,
          timezone: o.timezone,
          defaultCalendar: o.default_calendar,
          role: { key: o.role_key, name: o.role_name, nameNe: o.role_name_ne, scope: o.scope, permissions: o.permissions },
          employeeId: o.employee_id,
        })),
        pendingJoinRequests: pending,
      };
    });
  });

  app.patch('/me', { schema: { tags: ['me'], body: z.object({ fullName: z.string().trim().min(1).max(120).optional(), avatarUrl: z.string().url().max(500).nullable().optional() }) } }, async (req) => {
    const a = requireUser(req);
    await db.app.query('UPDATE users SET full_name = coalesce($2, full_name), avatar_url = CASE WHEN $3::boolean THEN $4 ELSE avatar_url END WHERE id = $1', [
      a.userId,
      req.body.fullName ?? null,
      req.body.avatarUrl !== undefined,
      req.body.avatarUrl ?? null,
    ]);
    return { ok: true };
  });

  app.patch('/me/preferences', { schema: { tags: ['me'], body: prefsSchema } }, async (req) => {
    const a = requireUser(req);
    const b = req.body;
    if (b.timezone && !isValidTimezone(b.timezone)) throw badRequest('invalid_timezone', 'Unknown timezone');
    const sets: string[] = [];
    const params: unknown[] = [a.userId];
    const set = (col: string, v: unknown) => {
      params.push(v);
      sets.push(`${col} = $${params.length}`);
    };
    if (b.locale) set('locale', b.locale);
    if (b.calendar) set('calendar', b.calendar);
    if (b.showSecondaryCalendar !== undefined) set('show_secondary_calendar', b.showSecondaryCalendar);
    if (b.timeFormat) set('time_format', b.timeFormat);
    if (b.numerals) set('numerals', b.numerals);
    if (b.theme) set('theme', b.theme);
    if (b.timezone !== undefined) set('timezone', b.timezone);
    if (b.quietHours !== undefined) set('quiet_hours', b.quietHours);
    if (b.notificationPrefs) set('notification_prefs', b.notificationPrefs);
    if (b.lastOrgId !== undefined) set('last_org_id', b.lastOrgId);
    if (b.onboardingCompleted) sets.push('onboarding_completed_at = coalesce(onboarding_completed_at, now())');
    sets.push('updated_at = now()');
    await db.app.query('INSERT INTO user_preferences (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [a.userId]);
    const { rows } = await db.app.query(`UPDATE user_preferences SET ${sets.join(', ')} WHERE user_id = $1 RETURNING *`, params);
    return camel(rows[0]);
  });

  app.post('/me/push-tokens', { schema: { tags: ['me'], body: z.object({ token: z.string().min(10).max(300), platform: z.enum(['android', 'ios', 'web']) }) } }, async (req) => {
    const a = requireUser(req);
    await db.app.query('INSERT INTO push_tokens (user_id, token, platform) VALUES ($1,$2,$3) ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id', [a.userId, req.body.token, req.body.platform]);
    return { ok: true };
  });

  app.get('/me/notifications', { schema: { tags: ['me'], querystring: z.object({ unread: z.coerce.boolean().optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }) } }, async (req) => {
    const a = requireUser(req);
    return withOrg(db, { orgId: null, userId: a.userId }, async (c) => {
      const { rows } = await c.query(
        `SELECT id, org_id, kind, title, body, data, read_at, created_at FROM notifications WHERE user_id = $1 ${req.query.unread ? 'AND read_at IS NULL' : ''} ORDER BY created_at DESC LIMIT $2`,
        [a.userId, req.query.limit],
      );
      return { notifications: rows.map((r) => camel(r)) };
    });
  });

  app.post('/me/notifications/read', { schema: { tags: ['me'], body: z.object({ ids: z.array(z.string().uuid()).max(200).optional(), all: z.boolean().optional() }) } }, async (req) => {
    const a = requireUser(req);
    return withOrg(db, { orgId: null, userId: a.userId }, async (c) => {
      const r = req.body.all
        ? await c.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [a.userId])
        : await c.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL', [a.userId, req.body.ids ?? []]);
      return { updated: r.rowCount };
    });
  });

  /**
   * Account deletion: revokes sessions and anonymises the user. Organization-owned records
   * (attendance, employee profile) remain with the organization as employment records, unlinked from the account.
   */
  app.delete('/me', { schema: { tags: ['me'], body: z.object({ confirm: z.literal('DELETE') }) } }, async (req) => {
    const a = requireUser(req);
    const owned = await withOrg(db, { orgId: null, userId: a.userId }, async (c) =>
      (await c.query("SELECT count(*)::int AS n FROM memberships m JOIN roles r ON r.id = m.role_id WHERE m.user_id = $1 AND r.key = 'owner' AND m.status = 'active'", [a.userId])).rows[0].n,
    );
    if (owned > 0) throw badRequest('owner_cannot_delete', 'Transfer ownership of your organizations before deleting your account');
    await withPlatform(db, async (c) => {
      await c.query("UPDATE memberships SET status = 'removed' WHERE user_id = $1", [a.userId]);
      await c.query('UPDATE employees SET user_id = NULL WHERE user_id = $1', [a.userId]);
      await c.query(
        "UPDATE users SET status = 'deleted', deleted_at = now(), email = NULL, phone = NULL, password_hash = NULL, full_name = 'Deleted user', avatar_url = NULL WHERE id = $1",
        [a.userId],
      );
      await c.query('DELETE FROM auth_identities WHERE user_id = $1', [a.userId]);
      await c.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1', [a.userId]);
      await c.query("INSERT INTO audit_logs (actor_user_id, actor_kind, action, target_type, target_id) VALUES ($1::uuid, 'user', 'user.deleted', 'user', $1::text)", [a.userId]);
    });
    return { ok: true };
  });
};
