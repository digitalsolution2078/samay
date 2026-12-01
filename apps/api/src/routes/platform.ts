import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { withStatus } from '../lib/tx';
import type { FastifyRequest } from 'fastify';
import { registerYearData } from '@samay/core';
import { camel, camelAll, withPlatform } from '../db/pool';
import { requireUser, type UserAuth } from '../lib/context';
import { audit } from '../lib/audit';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { applyVerifiedPayment } from '../services/billing';

type PlatformRole = 'super_admin' | 'support' | 'billing';
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * Platform (Digital Solution staff) routes. Every mutating action is audited with actor_kind = 'platform'.
 * Deliberately NO endpoint exposes an organization's employee records, attendance, locations or files:
 * support works from aggregate data or exports the organization provides.
 */
export const platformRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  const need = (req: FastifyRequest, roles: PlatformRole[]): UserAuth => {
    const a = requireUser(req);
    if (!a.platformRole || !roles.includes(a.platformRole)) throw forbidden('Platform access required');
    return a;
  };
  const ALL: PlatformRole[] = ['super_admin', 'support', 'billing'];

  app.get('/platform/metrics', { schema: { tags: ['platform'] } }, async (req) => {
    need(req, ALL);
    return withPlatform(db, async (c) => {
      const r = (
        await c.query(`
          SELECT
            (SELECT count(*) FROM organizations)::int AS total_orgs,
            (SELECT count(*) FROM organizations WHERE status = 'active')::int AS active_orgs,
            (SELECT count(*) FROM employees WHERE status = 'active')::int AS active_employees,
            (SELECT count(DISTINCT employee_id) FROM attendance_events WHERE server_received_at > now() - interval '1 day')::int AS daily_active_employees,
            (SELECT count(DISTINCT employee_id) FROM attendance_events WHERE server_received_at > now() - interval '30 days')::int AS monthly_active_employees,
            (SELECT count(*) FROM attendance_events WHERE server_received_at > now() - interval '1 day')::int AS events_24h,
            (SELECT count(*) FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE p.code = 'free')::int AS free_orgs,
            (SELECT count(*) FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE p.code <> 'free' AND s.status IN ('active','grace','past_due'))::int AS paid_orgs,
            (SELECT count(*) FROM enterprise_inquiries WHERE status = 'new')::int AS open_inquiries,
            (SELECT coalesce(sum(CASE WHEN s.billing_cycle = 'annual' THEN coalesce(p.annual_price_paisa, p.monthly_price_paisa * 12) / 12 ELSE p.monthly_price_paisa END), 0)
               FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.status = 'active' AND p.monthly_price_paisa > 0)::bigint AS mrr_paisa,
            (SELECT count(*) FROM payments WHERE status = 'failed' AND created_at > now() - interval '30 days')::int AS failed_payments_30d,
            (SELECT count(*) FROM subscriptions WHERE status IN ('expired','cancelled') AND updated_at > now() - interval '30 days')::int AS churned_30d,
            (SELECT count(*) FROM attendance_events WHERE is_offline AND server_received_at > now() - interval '1 day')::int AS offline_synced_24h,
            (SELECT count(*) FROM jobs WHERE done_at IS NULL AND attempts >= max_attempts)::int AS dead_jobs,
            (SELECT count(*) FROM webhook_deliveries WHERE status = 'failed')::int AS failed_webhooks
        `)
      ).rows[0];
      const everPaid = (await c.query("SELECT count(DISTINCT org_id)::int AS n FROM payments WHERE status = 'completed'")).rows[0].n;
      return { ...camel(r), arrPaisa: Number(r.mrr_paisa) * 12, freeToPaidConversion: r.total_orgs ? Math.round((everPaid / r.total_orgs) * 1000) / 10 : null };
    });
  });

  app.get('/platform/orgs', { schema: { tags: ['platform'], querystring: z.object({ q: z.string().max(100).optional(), status: z.enum(['active', 'suspended', 'closed']).optional(), page: z.coerce.number().int().min(1).default(1) }) } }, async (req) => {
    need(req, ALL);
    return withPlatform(db, async (c) => {
      const { rows } = await c.query(
        `SELECT o.id, o.name, o.code, o.status, o.created_at, o.province, p.code AS plan_code, s.status AS subscription_status, s.current_period_end,
                (SELECT count(*)::int FROM employees e WHERE e.org_id = o.id AND e.status = 'active') AS active_employees,
                (SELECT max(server_received_at) FROM attendance_events a WHERE a.org_id = o.id) AS last_activity
           FROM organizations o LEFT JOIN subscriptions s ON s.org_id = o.id LEFT JOIN plans p ON p.id = s.plan_id
          WHERE ($1::text IS NULL OR o.name ILIKE '%' || $1 || '%' OR o.code = upper($1)) AND ($2::text IS NULL OR o.status = $2)
          ORDER BY o.created_at DESC LIMIT 50 OFFSET $3`,
        [req.query.q ?? null, req.query.status ?? null, (req.query.page - 1) * 50],
      );
      return { organizations: camelAll(rows) };
    });
  });

  app.post('/platform/orgs/:id/suspend', { schema: { tags: ['platform'], params: z.object({ id: z.string().uuid() }), body: z.object({ suspend: z.boolean(), reason: z.string().min(5).max(500) }) } }, async (req) => {
    const a = need(req, ['super_admin']);
    return withPlatform(db, async (c) => {
      const r = await c.query('UPDATE organizations SET status = $2, suspended_reason = $3 WHERE id = $1 RETURNING id', [req.params.id, req.body.suspend ? 'suspended' : 'active', req.body.suspend ? req.body.reason : null]);
      if (!r.rowCount) throw notFound('Organization');
      await audit(c, { orgId: req.params.id, actorUserId: a.userId, actorKind: 'platform', action: req.body.suspend ? 'platform.org_suspended' : 'platform.org_reactivated', justification: req.body.reason, ip: req.ip });
      return { ok: true };
    });
  });

  app.post('/platform/orgs/:id/subscription', {
    schema: { tags: ['platform'], params: z.object({ id: z.string().uuid() }), body: z.object({ planCode: z.string(), status: z.enum(['trialing', 'active', 'past_due', 'grace', 'expired', 'cancelled']), currentPeriodEnd: z.coerce.date().nullable(), justification: z.string().min(5).max(500) }) },
  }, async (req) => {
    const a = need(req, ['super_admin', 'billing']);
    return withPlatform(db, async (c) => {
      const plan = (await c.query('SELECT id FROM plans WHERE code = $1', [req.body.planCode])).rows[0];
      if (!plan) throw notFound('Plan');
      await c.query(
        `INSERT INTO subscriptions (org_id, plan_id, status, current_period_end) VALUES ($1,$2,$3,$4)
         ON CONFLICT (org_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, status = EXCLUDED.status, current_period_end = EXCLUDED.current_period_end, grace_until = NULL`,
        [req.params.id, plan.id, req.body.status, req.body.currentPeriodEnd],
      );
      await audit(c, { orgId: req.params.id, actorUserId: a.userId, actorKind: 'platform', action: 'platform.subscription_changed', justification: req.body.justification, meta: { planCode: req.body.planCode, status: req.body.status } });
      return { ok: true };
    });
  });

  /** Manually verified bank transfer (staff confirmed the deposit in the bank statement). */
  app.post('/platform/payments/bank-transfer', {
    schema: { tags: ['platform'], body: z.object({ orgId: z.string().uuid(), planCode: z.string(), months: z.number().int().min(1).max(36), amountPaisa: z.number().int().positive(), bankReference: z.string().min(3).max(100) }) },
  }, async (req) => {
    const a = need(req, ['super_admin', 'billing']);
    return withPlatform(db, async (c) => {
      const plan = (await c.query('SELECT id FROM plans WHERE code = $1', [req.body.planCode])).rows[0];
      if (!plan) throw notFound('Plan');
      const { rows } = await c.query(
        "INSERT INTO payments (org_id, plan_id, provider, amount_paisa, months, status, provider_ref, created_by) VALUES ($1,$2,'bank_transfer',$3,$4,'pending',$5,$6) RETURNING id",
        [req.body.orgId, plan.id, req.body.amountPaisa, req.body.months, req.body.bankReference, a.userId],
      );
      const r = await applyVerifiedPayment(c, config, rows[0].id, req.body.bankReference, { verifiedBy: a.userId, method: 'bank_statement' }, a.userId);
      return { paymentId: rows[0].id, invoiceNumber: r.invoiceNumber };
    });
  });

  app.get('/platform/plans', { schema: { tags: ['platform'] } }, async (req) => {
    need(req, ALL);
    return withPlatform(db, async (c) => {
      const { rows } = await c.query(`SELECT p.*, coalesce(array_agg(f.feature) FILTER (WHERE f.feature IS NOT NULL), '{}') AS features FROM plans p LEFT JOIN plan_features f ON f.plan_id = p.id GROUP BY p.id ORDER BY p.sort`);
      return { plans: camelAll(rows) };
    });
  });

  app.patch('/platform/plans/:code', {
    schema: {
      tags: ['platform'],
      params: z.object({ code: z.string() }),
      body: z.object({ name: z.string().max(60).optional(), nameNe: z.string().max(60).optional(), monthlyPricePaisa: z.number().int().min(0).nullable().optional(), annualPricePaisa: z.number().int().min(0).nullable().optional(), minEmployees: z.number().int().min(1).optional(), maxEmployees: z.number().int().min(1).nullable().optional(), maxBranches: z.number().int().min(1).nullable().optional(), trialDays: z.number().int().min(0).max(90).optional(), active: z.boolean().optional(), isPublic: z.boolean().optional(), features: z.array(z.string().max(60)).max(50).optional(), justification: z.string().min(5).max(500) }),
    },
  }, async (req) => {
    const a = need(req, ['super_admin']);
    return withPlatform(db, async (c) => {
      const b = req.body;
      const map: Record<string, string> = { name: 'name', nameNe: 'name_ne', monthlyPricePaisa: 'monthly_price_paisa', annualPricePaisa: 'annual_price_paisa', minEmployees: 'min_employees', maxEmployees: 'max_employees', maxBranches: 'max_branches', trialDays: 'trial_days', active: 'active', isPublic: 'is_public' };
      const sets: string[] = [];
      const params: unknown[] = [req.params.code];
      for (const [k, col] of Object.entries(map)) {
        const v = (b as Record<string, unknown>)[k];
        if (v !== undefined) sets.push(`${col} = $${params.push(v)}`);
      }
      const plan = sets.length ? (await c.query(`UPDATE plans SET ${sets.join(', ')} WHERE code = $1 RETURNING id`, params)).rows[0] : (await c.query('SELECT id FROM plans WHERE code = $1', [req.params.code])).rows[0];
      if (!plan) throw notFound('Plan');
      if (b.features) {
        await c.query('DELETE FROM plan_features WHERE plan_id = $1', [plan.id]);
        for (const f of b.features) await c.query('INSERT INTO plan_features (plan_id, feature) VALUES ($1,$2)', [plan.id, f]);
      }
      await audit(c, { orgId: null, actorUserId: a.userId, actorKind: 'platform', action: 'platform.plan_updated', targetType: 'plan', targetId: req.params.code, justification: b.justification, meta: { ...b, justification: undefined } });
      return { ok: true };
    });
  });

  /** Publish officially verified BS month lengths for a year (from the published Panchanga). Applied immediately. */
  app.put('/platform/calendar-years/:year', {
    schema: { tags: ['platform'], params: z.object({ year: z.coerce.number().int().min(2000).max(2200) }), body: z.object({ monthDays: z.array(z.number().int().min(29).max(32)).length(12), source: z.string().min(5).max(300) }) },
  }, async (req) => {
    const a = need(req, ['super_admin']);
    try {
      registerYearData(req.params.year, req.body.monthDays);
    } catch (e) {
      throw badRequest('invalid_calendar_year', (e as Error).message);
    }
    return withPlatform(db, async (c) => {
      await c.query(
        'INSERT INTO calendar_years (year, month_days, source, verified_by) VALUES ($1,$2,$3,$4) ON CONFLICT (year) DO UPDATE SET month_days = EXCLUDED.month_days, source = EXCLUDED.source, verified_by = EXCLUDED.verified_by, verified_at = now()',
        [req.params.year, req.body.monthDays, req.body.source, a.userId],
      );
      await audit(c, { orgId: null, actorUserId: a.userId, actorKind: 'platform', action: 'platform.calendar_year_published', targetId: String(req.params.year), meta: { source: req.body.source } });
      return { ok: true, note: 'Other API instances apply this on restart.' };
    });
  });

  // ---- national/provincial holiday catalogue (published only after staff verify against official notices)
  app.get('/platform/holidays', { schema: { tags: ['platform'], querystring: z.object({ from: dateKey, to: dateKey }) } }, async (req) => {
    need(req, ALL);
    return withPlatform(db, async (c) => ({ holidays: camelAll((await c.query('SELECT * FROM holidays WHERE org_id IS NULL AND date BETWEEN $1 AND $2 ORDER BY date', [req.query.from, req.query.to])).rows) }));
  });

  app.post('/platform/holidays', {
    schema: { tags: ['platform'], body: z.object({ date: dateKey, name: z.string().min(1).max(120), nameNe: z.string().max(120).optional(), kind: z.enum(['national', 'provincial']), province: z.string().max(60).optional(), isOptional: z.boolean().default(false), source: z.string().min(5).max(300), status: z.enum(['draft', 'published']).default('draft') }) },
  }, async (req, reply) => {
    const a = need(req, ['super_admin', 'support']);
    return withPlatform(db, async (c) => {
      const b = req.body;
      if (b.kind === 'provincial' && !b.province) throw badRequest('province_required', 'Provincial holidays need a province');
      const { rows } = await c.query(
        'INSERT INTO holidays (org_id, date, name, name_ne, kind, province, is_optional, status, source, created_by) VALUES (NULL,$1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
        [b.date, b.name, b.nameNe ?? null, b.kind, b.province ?? null, b.isOptional, b.status, b.source, a.userId],
      );
      await audit(c, { orgId: null, actorUserId: a.userId, actorKind: 'platform', action: 'platform.holiday_created', targetId: rows[0].id, meta: { status: b.status, source: b.source } });
      return withStatus(reply, 201, { id: rows[0].id });
    });
  });

  app.post('/platform/holidays/:id/publish', { schema: { tags: ['platform'], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const a = need(req, ['super_admin']);
    return withPlatform(db, async (c) => {
      await c.query("UPDATE holidays SET status = 'published' WHERE id = $1 AND org_id IS NULL", [req.params.id]);
      await audit(c, { orgId: null, actorUserId: a.userId, actorKind: 'platform', action: 'platform.holiday_published', targetId: req.params.id });
      return { ok: true };
    });
  });

  app.get('/platform/inquiries', { schema: { tags: ['platform'] } }, async (req) => {
    need(req, ALL);
    return withPlatform(db, async (c) => ({ inquiries: camelAll((await c.query('SELECT * FROM enterprise_inquiries ORDER BY created_at DESC LIMIT 200')).rows) }));
  });

  app.patch('/platform/inquiries/:id', { schema: { tags: ['platform'], params: z.object({ id: z.string().uuid() }), body: z.object({ status: z.enum(['new', 'contacted', 'won', 'lost']) }) } }, async (req) => {
    const a = need(req, ALL);
    return withPlatform(db, async (c) => {
      await c.query('UPDATE enterprise_inquiries SET status = $2 WHERE id = $1', [req.params.id, req.body.status]);
      await audit(c, { orgId: null, actorUserId: a.userId, actorKind: 'platform', action: 'platform.inquiry_updated', targetId: req.params.id, meta: req.body });
      return { ok: true };
    });
  });

  app.get('/platform/audit', { schema: { tags: ['platform'], querystring: z.object({ orgId: z.string().uuid().optional(), platformOnly: z.coerce.boolean().optional(), before: z.coerce.number().int().optional() }) } }, async (req) => {
    need(req, ['super_admin']);
    return withPlatform(db, async (c) => {
      const { rows } = await c.query(
        `SELECT a.*, u.full_name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
          WHERE ($1::uuid IS NULL OR a.org_id = $1) AND ($2::boolean IS NOT TRUE OR a.actor_kind = 'platform') AND ($3::bigint IS NULL OR a.id < $3) ORDER BY a.id DESC LIMIT 200`,
        [req.query.orgId ?? null, req.query.platformOnly ?? null, req.query.before ?? null],
      );
      return { logs: camelAll(rows) };
    });
  });

  app.get('/platform/settings', { schema: { tags: ['platform'] } }, async (req) => {
    need(req, ALL);
    return withPlatform(db, async (c) => ({
      settings: Object.fromEntries((await c.query('SELECT key, value FROM system_settings')).rows.map((r) => [r.key, r.value])),
      featureFlags: camelAll((await c.query('SELECT * FROM feature_flags ORDER BY key')).rows),
      appVersions: camelAll((await c.query('SELECT * FROM app_versions')).rows),
    }));
  });

  app.put('/platform/settings/:key', { schema: { tags: ['platform'], params: z.object({ key: z.enum(['billing', 'maintenance', 'support']) }), body: z.object({ value: z.record(z.string(), z.unknown()), justification: z.string().min(5).max(300) }) } }, async (req) => {
    const a = need(req, ['super_admin']);
    return withPlatform(db, async (c) => {
      await c.query('INSERT INTO system_settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()', [req.params.key, req.body.value]);
      await audit(c, { orgId: null, actorUserId: a.userId, actorKind: 'platform', action: 'platform.setting_changed', targetId: req.params.key, justification: req.body.justification });
      return { ok: true };
    });
  });

  app.put('/platform/feature-flags/:key', { schema: { tags: ['platform'], params: z.object({ key: z.string().regex(/^[a-z0-9_.]{2,60}$/) }), body: z.object({ enabled: z.boolean(), rules: z.record(z.string(), z.unknown()).default({}) }) } }, async (req) => {
    const a = need(req, ['super_admin']);
    return withPlatform(db, async (c) => {
      await c.query('INSERT INTO feature_flags (key, enabled, rules) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled, rules = EXCLUDED.rules, updated_at = now()', [req.params.key, req.body.enabled, req.body.rules]);
      await audit(c, { orgId: null, actorUserId: a.userId, actorKind: 'platform', action: 'platform.flag_changed', targetId: req.params.key, meta: req.body });
      return { ok: true };
    });
  });

  app.put('/platform/app-versions/:platform', { schema: { tags: ['platform'], params: z.object({ platform: z.enum(['android', 'ios']) }), body: z.object({ minSupported: z.string().regex(/^\d+\.\d+\.\d+$/), latest: z.string().regex(/^\d+\.\d+\.\d+$/) }) } }, async (req) => {
    const a = need(req, ['super_admin']);
    return withPlatform(db, async (c) => {
      await c.query('INSERT INTO app_versions (platform, min_supported, latest) VALUES ($1,$2,$3) ON CONFLICT (platform) DO UPDATE SET min_supported = EXCLUDED.min_supported, latest = EXCLUDED.latest, updated_at = now()', [req.params.platform, req.body.minSupported, req.body.latest]);
      await audit(c, { orgId: null, actorUserId: a.userId, actorKind: 'platform', action: 'platform.app_version_changed', targetId: req.params.platform, meta: req.body });
      return { ok: true };
    });
  });

  app.post('/platform/announcements', { schema: { tags: ['platform'], body: z.object({ title: z.string().min(3).max(120), body: z.string().min(3).max(2000), publish: z.boolean().default(true) }) } }, async (req, reply) => {
    const a = need(req, ['super_admin', 'support']);
    return withPlatform(db, async (c) => {
      const { rows } = await c.query('INSERT INTO announcements (org_id, title, body, published_at, created_by) VALUES (NULL,$1,$2,$3,$4) RETURNING id', [req.body.title, req.body.body, req.body.publish ? new Date() : null, a.userId]);
      await audit(c, { orgId: null, actorUserId: a.userId, actorKind: 'platform', action: 'platform.announcement', targetId: rows[0].id });
      return withStatus(reply, 201, { id: rows[0].id });
    });
  });

  app.get('/platform/support-tickets', { schema: { tags: ['platform'], querystring: z.object({ status: z.enum(['open', 'pending', 'resolved', 'closed']).optional() }) } }, async (req) => {
    need(req, ['super_admin', 'support']);
    return withPlatform(db, async (c) => ({
      tickets: camelAll((await c.query('SELECT t.*, o.name AS org_name, u.full_name, u.email FROM support_tickets t LEFT JOIN organizations o ON o.id = t.org_id JOIN users u ON u.id = t.user_id WHERE ($1::text IS NULL OR t.status = $1) ORDER BY t.created_at DESC LIMIT 200', [req.query.status ?? null])).rows),
    }));
  });

  app.patch('/platform/support-tickets/:id', { schema: { tags: ['platform'], params: z.object({ id: z.string().uuid() }), body: z.object({ status: z.enum(['open', 'pending', 'resolved', 'closed']).optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).optional() }) } }, async (req) => {
    const a = need(req, ['super_admin', 'support']);
    return withPlatform(db, async (c) => {
      await c.query('UPDATE support_tickets SET status = coalesce($2, status), priority = coalesce($3, priority) WHERE id = $1', [req.params.id, req.body.status ?? null, req.body.priority ?? null]);
      await audit(c, { orgId: null, actorUserId: a.userId, actorKind: 'platform', action: 'platform.ticket_updated', targetId: req.params.id, meta: req.body });
      return { ok: true };
    });
  });
};
