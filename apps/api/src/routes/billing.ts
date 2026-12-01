import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { camelAll } from '../db/pool';
import { withPlatform } from '../db/pool';
import { orgTx, withStatus } from '../lib/tx';
import { audit } from '../lib/audit';
import { AppError, badRequest, notFound } from '../lib/errors';
import { entitlements } from '../services/orgs';
import { applyVerifiedPayment } from '../services/billing';

export const billingRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config, payments } = app.deps;

  app.get('/plans', { schema: { tags: ['billing'], security: [] } }, async () => {
    const { rows } = await db.app.query(
      `SELECT p.code, p.name, p.name_ne, p.monthly_price_paisa, p.annual_price_paisa, p.min_employees, p.max_employees, p.max_branches, p.trial_days,
              coalesce(array_agg(f.feature ORDER BY f.feature) FILTER (WHERE f.feature IS NOT NULL), '{}') AS features
         FROM plans p LEFT JOIN plan_features f ON f.plan_id = p.id WHERE p.active AND p.is_public GROUP BY p.id ORDER BY p.sort`,
    );
    return { plans: camelAll(rows).map((p) => ({ ...p, contactSales: p.monthlyPricePaisa === null })) };
  });

  app.get('/org/subscription', { schema: { tags: ['billing'] } }, async (req) =>
    orgTx(app, req, 'billing.read', async (c, ctx) => {
      const sub = (await c.query('SELECT s.*, p.code AS plan_code, p.name AS plan_name, p.monthly_price_paisa FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.org_id = $1', [ctx.orgId])).rows[0];
      const ent = await entitlements(c, ctx.orgId);
      const pays = (await c.query('SELECT id, provider, amount_paisa, months, status, provider_ref, created_at, completed_at, failure_reason FROM payments WHERE org_id = $1 ORDER BY created_at DESC LIMIT 50', [ctx.orgId])).rows;
      const invs = (await c.query('SELECT id, number, period_start, period_end, subtotal_paisa, vat_paisa, total_paisa, issued_at FROM invoices WHERE org_id = $1 ORDER BY issued_at DESC LIMIT 50', [ctx.orgId])).rows;
      return {
        subscription: sub ? { planCode: sub.plan_code, planName: sub.plan_name, status: sub.status, billingCycle: sub.billing_cycle, currentPeriodStart: sub.current_period_start, currentPeriodEnd: sub.current_period_end, graceUntil: sub.grace_until, cancelAtPeriodEnd: sub.cancel_at_period_end } : null,
        usage: { activeEmployees: ent.activeEmployees, maxEmployees: ent.maxEmployees, maxBranches: ent.maxBranches, overLimit: ent.maxEmployees !== null && ent.activeEmployees > ent.maxEmployees },
        features: [...ent.features],
        providers: Object.values(payments).filter((p) => p?.configured()).map((p) => p!.name),
        payments: camelAll(pays),
        invoices: camelAll(invs),
      };
    }),
  );

  app.post('/org/billing/checkout', {
    config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
    schema: { tags: ['billing'], body: z.object({ planCode: z.string(), months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]).default(1), provider: z.enum(['khalti', 'esewa', 'fonepay']) }) },
  }, async (req) =>
    orgTx(app, req, 'billing.manage', async (c, ctx) => {
      const plan = (await c.query('SELECT * FROM plans WHERE code = $1 AND active', [req.body.planCode])).rows[0];
      if (!plan) throw notFound('Plan');
      if (plan.monthly_price_paisa === null) throw badRequest('contact_sales', 'Enterprise pricing is custom. Submit an enterprise inquiry.');
      if (plan.monthly_price_paisa === 0) throw badRequest('free_plan', 'The Free plan needs no payment');
      const ent = await entitlements(c, ctx.orgId);
      if (plan.max_employees !== null && ent.activeEmployees > plan.max_employees) {
        throw badRequest('plan_too_small', `You have ${ent.activeEmployees} active employees; this plan allows ${plan.max_employees}.`);
      }
      const provider = payments[req.body.provider];
      if (!provider?.configured()) throw new AppError(501, 'provider_not_configured', `${req.body.provider} payments are not configured yet`);
      const amount =
        req.body.months === 12 && plan.annual_price_paisa ? Number(plan.annual_price_paisa) : Number(plan.monthly_price_paisa) * req.body.months;
      const { rows } = await c.query(
        "INSERT INTO payments (org_id, plan_id, provider, amount_paisa, months, status, created_by) VALUES ($1,$2,$3,$4,$5,'initiated',$6) RETURNING id",
        [ctx.orgId, plan.id, provider.name, amount, req.body.months, ctx.userId],
      );
      const paymentId = rows[0].id;
      const returnUrl = `${config.PUBLIC_WEB_URL}/app/billing/return?payment=${paymentId}`;
      const init = await provider.initiate({
        paymentId,
        amountPaisa: amount,
        orderName: `SAMAY ${plan.name} (${req.body.months} month${req.body.months > 1 ? 's' : ''})`,
        returnUrl,
        failureUrl: `${returnUrl}&failed=1`,
        websiteUrl: config.PUBLIC_WEB_URL,
      });
      await c.query("UPDATE payments SET provider_ref = $2, status = 'pending' WHERE id = $1", [paymentId, init.providerRef]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'billing.checkout', targetType: 'payment', targetId: paymentId, meta: { provider: provider.name, amountPaisa: amount } });
      return { paymentId, amountPaisa: amount, redirectUrl: init.redirectUrl, form: init.form };
    }),
  );

  /** Called by the return page. Verification is done against the gateway's lookup API, never trusted from the redirect. */
  app.post('/org/billing/verify', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } }, schema: { tags: ['billing'], body: z.object({ paymentId: z.string().uuid() }) } }, async (req) => {
    const pay = await orgTx(app, req, 'billing.read', async (c, ctx) => (await c.query('SELECT * FROM payments WHERE org_id = $1 AND id = $2', [ctx.orgId, req.body.paymentId])).rows[0]);
    if (!pay) throw notFound('Payment');
    if (pay.status === 'completed') return { status: 'completed' };
    const provider = payments[pay.provider as 'khalti' | 'esewa' | 'fonepay'];
    if (!provider?.configured()) throw new AppError(501, 'provider_not_configured', 'Payment provider is not configured');
    const v = await provider.verify({ id: pay.id, amountPaisa: Number(pay.amount_paisa), providerRef: pay.provider_ref });
    if (v.status === 'completed') {
      const r = await withPlatform(db, (c) => applyVerifiedPayment(c, config, pay.id, v.providerRef, v.raw, req.auth?.kind === 'user' ? req.auth.userId : null));
      return { status: 'completed', invoiceNumber: r.invoiceNumber };
    }
    if (v.status === 'failed') {
      await withPlatform(db, (c) => c.query("UPDATE payments SET status = 'failed', provider_payload = $2, failure_reason = 'Gateway reported failure' WHERE id = $1 AND status <> 'completed'", [pay.id, v.raw]));
    }
    return { status: v.status };
  });

  app.get('/org/invoices/:id', { schema: { tags: ['billing'], params: z.object({ id: z.string().uuid() }) } }, async (req) =>
    orgTx(app, req, 'billing.read', async (c, ctx) => {
      const inv = (await c.query('SELECT * FROM invoices WHERE org_id = $1 AND id = $2', [ctx.orgId, req.params.id])).rows[0];
      if (!inv) throw notFound('Invoice');
      return camelAll([inv])[0];
    }),
  );

  /** Downgrade at period end. Nothing is deleted; if active employees exceed the new limit, only additions are blocked. */
  app.post('/org/billing/cancel', { schema: { tags: ['billing'], body: z.object({ cancel: z.boolean() }) } }, async (req) =>
    orgTx(app, req, 'billing.manage', async (c, ctx) => {
      await c.query('UPDATE subscriptions SET cancel_at_period_end = $2 WHERE org_id = $1', [ctx.orgId, req.body.cancel]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: req.body.cancel ? 'billing.cancel_scheduled' : 'billing.cancel_reverted' });
      return { ok: true };
    }),
  );

  app.post('/enterprise-inquiries', {
    config: { rateLimit: { max: 3, timeWindow: '1 hour' } },
    schema: {
      tags: ['billing'],
      security: [],
      body: z.object({ name: z.string().trim().min(2).max(120), email: z.string().email(), phone: z.string().max(20).optional(), company: z.string().trim().min(2).max(160), employeeCount: z.number().int().min(1).max(1_000_000).optional(), message: z.string().max(2000).optional(), website: z.string().max(0).optional() }),
    },
  }, async (req, reply) => {
    if (req.body.website) return withStatus(reply, 202, { ok: true }); // honeypot
    await withPlatform(db, (c) =>
      c.query('INSERT INTO enterprise_inquiries (name, email, phone, company, employee_count, message) VALUES ($1,$2,$3,$4,$5,$6)', [
        req.body.name, req.body.email, req.body.phone ?? null, req.body.company, req.body.employeeCount ?? null, req.body.message ?? null,
      ]),
    );
    return withStatus(reply, 202, { ok: true });
  });
};
