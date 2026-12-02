'use client';

import { useState } from 'react';
import { formatNpr } from '@samay/core';
import { RequirePerm } from '@/components/Guard';
import { useLabel } from '@/components/labels';
import { Alert, Badge, Button, Card, Dialog, ErrorAlert, LinkButton, Loading, PageHeader, SelectField } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { formatDateKey, formatDateTime, formatNumber } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import type { Plan } from '@/lib/types';

interface Subscription {
  subscription: { planCode: string; planName: string; status: string; billingCycle: string | null; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
  usage: { activeEmployees: number; maxEmployees: number | null; maxBranches: number | null; overLimit: boolean };
  features: string[];
  providers: string[];
  payments: Array<{ id: string; provider: string; amountPaisa: number; months: number; status: string; createdAt: string; failureReason: string | null }>;
  invoices: Array<{ id: string; number: string; periodStart: string; periodEnd: string; subtotalPaisa: number; vatPaisa: number; totalPaisa: number; issuedAt: string }>;
}

/** Submit a gateway form (eSewa) in the top window. */
function postForm(action: string, fields: Record<string, string>) {
  const f = document.createElement('form');
  f.method = 'POST';
  f.action = action;
  for (const [k, v] of Object.entries(fields)) {
    const i = document.createElement('input');
    i.type = 'hidden';
    i.name = k;
    i.value = v;
    f.appendChild(i);
  }
  document.body.appendChild(f);
  f.submit();
}

function Checkout({ plan, providers, onClose }: { plan: Plan; providers: string[]; onClose: () => void }) {
  const { t, locale } = usePrefs();
  const [months, setMonths] = useState('1');
  const [provider, setProvider] = useState(providers[0] ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const total = (plan.monthlyPricePaisa ?? 0) * Number(months);
  async function pay() {
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<{ redirectUrl?: string; form?: { action: string; fields: Record<string, string> } }>('/v1/org/billing/checkout', { planCode: plan.code, months: Number(months), provider });
      if (r.redirectUrl) window.location.href = r.redirectUrl;
      else if (r.form) postForm(r.form.action, r.form.fields);
    } catch (e) {
      setErr(e);
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('bill.choose', { plan: locale === 'ne' ? (plan.nameNe ?? plan.name) : plan.name })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} onClick={pay} disabled={!provider}>
            {t('bill.pay')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <SelectField label={t('bill.months')} value={months} onChange={(e) => setMonths(e.target.value)}>
          {['1', '3', '6', '12'].map((m) => (
            <option key={m} value={m}>
              {t('bill.monthsN', { n: Number(m) })}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('bill.provider')} value={provider} onChange={(e) => setProvider(e.target.value)}>
          {providers.map((p) => (
            <option key={p} value={p}>
              {p.charAt(0).toUpperCase() + p.slice(1)}
            </option>
          ))}
        </SelectField>
        <p className="text-lg font-semibold">
          {t('bill.amount')}: {formatNpr(total, locale)}
        </p>
        <p className="text-sm text-muted">{t('l.pricing.vat')}</p>
        {busy && <p className="text-sm text-muted">{t('bill.redirecting')}</p>}
        {err ? <ErrorAlert error={err} /> : null}
      </div>
    </Dialog>
  );
}

function Billing() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const label = useLabel();
  const { can } = useSession();
  const sub = useApi<Subscription>('/v1/org/subscription');
  const plans = useApi<{ plans: Plan[] }>('/v1/plans');
  const [checkout, setCheckout] = useState<Plan | null>(null);
  const [err, setErr] = useState<unknown>(null);

  if (sub.error) return <ErrorAlert error={sub.error} onRetry={sub.reload} />;
  if (!sub.data) return <Loading />;
  const s = sub.data;
  const manage = can('billing.manage');
  const n = (x: number) => formatNumber(x, locale, 0);

  async function toggleCancel(cancel: boolean) {
    setErr(null);
    try {
      await api.post('/v1/org/billing/cancel', { cancel });
      await sub.reload();
    } catch (e) {
      setErr(e);
    }
  }

  return (
    <>
      <PageHeader title={t('bill.title')} />
      {s.usage.overLimit && (
        <div className="mb-4">
          <Alert tone="warning">{t('bill.overLimit')}</Alert>
        </div>
      )}
      <div className="grid gap-5 md:grid-cols-2">
        <Card title={t('bill.current')}>
          <p className="text-2xl font-bold">{s.subscription?.planName ?? '—'}</p>
          {s.subscription && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge tone={s.subscription.status === 'active' ? 'success' : 'warning'}>{label('bill.status.', s.subscription.status)}</Badge>
              {s.subscription.currentPeriodEnd && <span className="text-sm text-muted">{t('bill.renews', { date: formatDateKey(s.subscription.currentPeriodEnd.slice(0, 10), prefs) })}</span>}
            </div>
          )}
          {s.subscription?.cancelAtPeriodEnd && <p className="mt-2 text-sm text-warning">{t('bill.cancelScheduled')}</p>}
          {manage && s.subscription && s.subscription.planCode !== 'free' && (
            <div className="mt-3">
              {s.subscription.cancelAtPeriodEnd ? (
                <Button size="sm" variant="secondary" onClick={() => toggleCancel(false)}>
                  {t('bill.keep')}
                </Button>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => toggleCancel(true)}>
                  {t('bill.cancelAtEnd')}
                </Button>
              )}
            </div>
          )}
          {err ? <ErrorAlert error={err} /> : null}
        </Card>
        <Card title={t('bill.usage')}>
          <p className="text-2xl font-bold tabular-nums">
            {n(s.usage.activeEmployees)} / {s.usage.maxEmployees === null ? t('bill.unlimited') : n(s.usage.maxEmployees)}
          </p>
          {s.usage.maxEmployees !== null && (
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-alt" aria-hidden="true">
              <div className={`h-full ${s.usage.overLimit ? 'bg-danger' : 'bg-primary'}`} style={{ width: `${Math.min(100, (s.usage.activeEmployees / Math.max(1, s.usage.maxEmployees)) * 100)}%` }} />
            </div>
          )}
          <p className="mt-3 text-sm font-semibold">{t('bill.features')}</p>
          <ul className="mt-1 flex flex-wrap gap-1">
            {s.features.map((f) => (
              <li key={f}>
                <Badge tone="brand">{label('l.feature.', f)}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <h2 className="mt-8 mb-3 text-lg font-semibold">{t('bill.plans')}</h2>
      {s.providers.length === 0 && (
        <div className="mb-4">
          <Alert
            tone="info"
            action={
              <LinkButton href="/#enterprise" size="sm" variant="secondary">
                {t('bill.contact')}
              </LinkButton>
            }
          >
            {t('bill.noProvider')}
          </Alert>
        </div>
      )}
      {plans.error ? (
        <ErrorAlert error={plans.error} onRetry={plans.reload} />
      ) : !plans.data ? (
        <Loading />
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {plans.data.plans.map((p) => {
            const current = s.subscription?.planCode === p.code;
            const payable = p.monthlyPricePaisa !== null && p.monthlyPricePaisa > 0;
            return (
              <div key={p.code} className={`card flex flex-col p-5 ${current ? 'border-primary' : ''}`}>
                <p className="text-lg font-bold">{locale === 'ne' ? (p.nameNe ?? p.name) : p.name}</p>
                <p className="text-sm text-muted">
                  {p.maxEmployees === null ? t('l.pricing.employeesPlus', { min: p.minEmployees }) : t('l.pricing.employees', { min: p.minEmployees, max: p.maxEmployees })}
                </p>
                <p className="mt-3 text-2xl font-bold">
                  {p.monthlyPricePaisa === null ? t('plans.contactUs') : formatNpr(p.monthlyPricePaisa, locale)}
                  {payable && <span className="ml-1 text-sm font-normal text-muted">/ {t('plans.perMonth')}</span>}
                </p>
                <div className="mt-auto pt-4">
                  {current ? (
                    <Badge tone="success">{t('bill.current')}</Badge>
                  ) : p.monthlyPricePaisa === null ? (
                    <LinkButton href="/#enterprise" variant="secondary" size="sm">
                      {t('bill.contact')}
                    </LinkButton>
                  ) : payable && manage && s.providers.length > 0 ? (
                    <Button size="sm" onClick={() => setCheckout(p)}>
                      {t('bill.choose', { plan: locale === 'ne' ? (p.nameNe ?? p.name) : p.name })}
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-8 grid gap-5 lg:grid-cols-2">
        <Card title={t('bill.invoices')}>
          {s.invoices.length === 0 ? (
            <p className="text-sm text-muted">{t('bill.noInvoices')}</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('bill.invoiceNo')}</th>
                    <th>{t('c.date')}</th>
                    <th className="text-right">{t('bill.vat')}</th>
                    <th className="text-right">{t('c.total')}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.invoices.map((i) => (
                    <tr key={i.id}>
                      <td className="font-mono text-sm">{i.number}</td>
                      <td>{formatDateTime(i.issuedAt, prefs)}</td>
                      <td className="text-right tabular-nums">{formatNpr(i.vatPaisa, locale)}</td>
                      <td className="text-right font-semibold tabular-nums">{formatNpr(i.totalPaisa, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title={t('bill.payments')}>
          {s.payments.length === 0 ? (
            <p className="text-sm text-muted">{t('c.empty')}</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {s.payments.map((p) => (
                <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>
                    {formatDateTime(p.createdAt, prefs)} · {p.provider} · {t('bill.monthsN', { n: p.months })}
                  </span>
                  <span className="flex items-center gap-2">
                    {formatNpr(p.amountPaisa, locale)}
                    <Badge tone={p.status === 'completed' ? 'success' : p.status === 'failed' ? 'danger' : 'warning'}>{p.status}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {checkout && <Checkout plan={checkout} providers={s.providers} onClose={() => setCheckout(null)} />}
    </>
  );
}

export default function BillingPage() {
  return (
    <RequirePerm perm="billing.read">
      <Billing />
    </RequirePerm>
  );
}
