import type { PoolClient } from 'pg';
import { bsFiscalYear, dateKeyToBs, localDateKey } from '@samay/core';
import type { Config } from '../config';
import { audit, emitWebhook, notify } from '../lib/audit';

export interface BillingSettings {
  graceDays: number;
  vatRatePercent: number;
  invoicePrefix: string;
  /** Whether published prices already include VAT (decision for the product owner; default true). */
  pricesIncludeVat: boolean;
}

export async function billingSettings(c: PoolClient): Promise<BillingSettings> {
  const { rows } = await c.query("SELECT value FROM system_settings WHERE key = 'billing'");
  const v = rows[0]?.value ?? {};
  return { graceDays: v.graceDays ?? 7, vatRatePercent: v.vatRatePercent ?? 13, invoicePrefix: v.invoicePrefix ?? 'SMY', pricesIncludeVat: v.pricesIncludeVat ?? true };
}

/**
 * Apply a VERIFIED payment: extend the subscription and issue an invoice. Idempotent: a payment that is
 * already completed is not applied twice (row lock + status check).
 */
export async function applyVerifiedPayment(c: PoolClient, cfg: Config, paymentId: string, providerRef: string, raw: unknown, actorUserId: string | null): Promise<{ applied: boolean; invoiceNumber?: string }> {
  const p = (await c.query('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [paymentId])).rows[0];
  if (!p) throw new Error('payment not found');
  if (p.status === 'completed') return { applied: false };
  await c.query("UPDATE payments SET status = 'completed', completed_at = now(), provider_ref = coalesce(provider_ref, $2), provider_payload = $3 WHERE id = $1", [paymentId, providerRef, raw]);

  const sub = (await c.query('SELECT * FROM subscriptions WHERE org_id = $1 FOR UPDATE', [p.org_id])).rows[0];
  const now = new Date();
  const samePlan = sub && sub.plan_id === p.plan_id;
  const base = samePlan && sub.current_period_end && new Date(sub.current_period_end) > now ? new Date(sub.current_period_end) : now;
  const end = new Date(base);
  end.setUTCMonth(end.getUTCMonth() + p.months);
  await c.query(
    `UPDATE subscriptions SET plan_id = $2, status = 'active', current_period_start = CASE WHEN $5 THEN current_period_start ELSE now() END,
            current_period_end = $3, grace_until = NULL, cancel_at_period_end = false, billing_cycle = $4 WHERE org_id = $1`,
    [p.org_id, p.plan_id, end, p.months >= 12 ? 'annual' : 'monthly', samePlan],
  );

  const s = await billingSettings(c);
  const vatApplies = !!cfg.SELLER_PAN && s.vatRatePercent > 0;
  const total = Number(p.amount_paisa);
  const subtotal = vatApplies ? (s.pricesIncludeVat ? Math.round(total / (1 + s.vatRatePercent / 100)) : total) : total;
  const vat = vatApplies ? (s.pricesIncludeVat ? total - subtotal : Math.round(subtotal * (s.vatRatePercent / 100))) : 0;
  const org = (await c.query('SELECT name, address, pan_vat, email FROM organizations WHERE id = $1', [p.org_id])).rows[0];
  const plan = (await c.query('SELECT name FROM plans WHERE id = $1', [p.plan_id])).rows[0];
  const fy = bsFiscalYear(dateKeyToBs(localDateKey(now)));
  const seq = (await c.query("SELECT nextval('invoice_number_seq') AS n")).rows[0].n;
  const number = `${s.invoicePrefix}-${fy.label.replace('/', '')}-${String(seq).padStart(6, '0')}`;
  await c.query(
    `INSERT INTO invoices (org_id, number, payment_id, period_start, period_end, subtotal_paisa, vat_paisa, total_paisa, buyer, seller, lines)
     VALUES ($1,$2,$3,$4::timestamptz::date,$5::timestamptz::date,$6,$7,$8,$9,$10,$11)`,
    [
      p.org_id, number, p.id, base, end, subtotal, vat, subtotal + vat,
      { name: org.name, address: org.address, panVat: org.pan_vat, email: org.email },
      { name: 'Digital Solution Pvt. Ltd.', pan: cfg.SELLER_PAN ?? null, website: 'digitalsolutionnepal.com' },
      JSON.stringify([{ description: `SAMAY ${plan.name} plan — ${p.months} month(s)`, quantity: p.months, amountPaisa: subtotal }]),
    ],
  );
  await audit(c, { orgId: p.org_id, actorUserId, actorKind: actorUserId ? 'user' : 'system', action: 'billing.payment_completed', targetType: 'payment', targetId: p.id, meta: { provider: p.provider, amountPaisa: total, invoice: number } });
  await emitWebhook(c, p.org_id, 'subscription.updated', { planId: p.plan_id, status: 'active', currentPeriodEnd: end.toISOString() });
  const owners = (await c.query("SELECT m.user_id FROM memberships m JOIN roles r ON r.id = m.role_id WHERE m.org_id = $1 AND 'billing.read' = ANY(r.permissions) AND m.status = 'active'", [p.org_id])).rows;
  for (const o of owners) await notify(c, { orgId: p.org_id, userId: o.user_id, kind: 'billing.payment_confirmed', title: 'Payment received', body: `Invoice ${number}`, data: { paymentId: p.id }, dedupeKey: `pay:${p.id}` });
  return { applied: true, invoiceNumber: number };
}

/** Daily sweep: move lapsed subscriptions to grace → expired; send renewal reminders. Data is never deleted. */
export async function sweepSubscriptions(c: PoolClient): Promise<{ grace: number; expired: number; reminders: number }> {
  const s = await billingSettings(c);
  const grace = await c.query(
    `UPDATE subscriptions SET status = 'grace', grace_until = current_period_end + make_interval(days => $1)
      WHERE status IN ('active','trialing','past_due') AND current_period_end IS NOT NULL AND current_period_end < now() RETURNING org_id`,
    [s.graceDays],
  );
  const expired = await c.query("UPDATE subscriptions SET status = 'expired' WHERE status = 'grace' AND grace_until < now() RETURNING org_id");
  const due = await c.query(
    `SELECT s.org_id, s.current_period_end, (s.current_period_end::date - current_date) AS days_left FROM subscriptions s
      WHERE s.status = 'active' AND s.current_period_end IS NOT NULL AND (s.current_period_end::date - current_date) IN (7, 3, 1)`,
  );
  let reminders = 0;
  for (const d of due.rows) {
    const owners = (await c.query("SELECT m.user_id FROM memberships m JOIN roles r ON r.id = m.role_id WHERE m.org_id = $1 AND 'billing.manage' = ANY(r.permissions) AND m.status = 'active'", [d.org_id])).rows;
    for (const o of owners) {
      await notify(c, { orgId: d.org_id, userId: o.user_id, kind: 'billing.renewal', title: 'Subscription renewal', body: `Your plan renews in ${d.days_left} day(s).`, dedupeKey: `renew:${d.org_id}:${new Date(d.current_period_end).toISOString().slice(0, 10)}:${d.days_left}` });
      reminders++;
    }
  }
  return { grace: grace.rowCount ?? 0, expired: expired.rowCount ?? 0, reminders };
}
