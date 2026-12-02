'use client';

import { useState } from 'react';
import { Alert, Button, Card, Checkbox, ErrorAlert, Loading, PageHeader, TextAreaField, TextField } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { usePrefs } from '@/lib/prefs';

interface PlatformPlan {
  code: string;
  name: string;
  nameNe: string | null;
  monthlyPricePaisa: number | null;
  minEmployees: number;
  maxEmployees: number | null;
  maxBranches: number | null;
  active: boolean;
  isPublic: boolean;
  features: string[];
}

function PlanEditor({ plan, onSaved }: { plan: PlatformPlan; onSaved: () => void }) {
  const { t } = usePrefs();
  const [f, setF] = useState({
    name: plan.name,
    nameNe: plan.nameNe ?? '',
    price: plan.monthlyPricePaisa === null ? '' : String(plan.monthlyPricePaisa / 100),
    minEmployees: String(plan.minEmployees),
    maxEmployees: plan.maxEmployees === null ? '' : String(plan.maxEmployees),
    maxBranches: plan.maxBranches === null ? '' : String(plan.maxBranches),
    active: plan.active,
    isPublic: plan.isPublic,
    features: plan.features.join(', '),
    justification: '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setOk(false);
    try {
      await api.patch(`/v1/platform/plans/${plan.code}`, {
        name: f.name.trim(),
        nameNe: f.nameNe.trim() || undefined,
        monthlyPricePaisa: f.price.trim() === '' ? null : Math.round(Number(f.price) * 100),
        minEmployees: Number(f.minEmployees) || 1,
        maxEmployees: f.maxEmployees.trim() === '' ? null : Number(f.maxEmployees),
        maxBranches: f.maxBranches.trim() === '' ? null : Number(f.maxBranches),
        active: f.active,
        isPublic: f.isPublic,
        features: f.features.split(',').map((x) => x.trim()).filter(Boolean),
        justification: f.justification.trim(),
      });
      setOk(true);
      setF((s) => ({ ...s, justification: '' }));
      onSaved();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title={`${plan.name} (${plan.code})`}>
      <form onSubmit={save} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <TextField label={t('c.name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={60} />
          <TextField label={t('c.nameNe')} value={f.nameNe} onChange={(e) => setF({ ...f, nameNe: e.target.value })} maxLength={60} />
          <TextField label={t('pf.monthlyNpr')} type="number" min={0} step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
          <TextField label="Min" type="number" min={1} value={f.minEmployees} onChange={(e) => setF({ ...f, minEmployees: e.target.value })} />
          <TextField label={t('pf.maxEmployees')} type="number" min={1} value={f.maxEmployees} onChange={(e) => setF({ ...f, maxEmployees: e.target.value })} />
          <TextField label={t('pf.maxBranches')} type="number" min={1} value={f.maxBranches} onChange={(e) => setF({ ...f, maxBranches: e.target.value })} />
        </div>
        <TextAreaField label={t('pf.features')} value={f.features} onChange={(e) => setF({ ...f, features: e.target.value })} rows={2} />
        <div className="flex flex-wrap gap-4">
          <Checkbox label={t('pf.active')} checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          <Checkbox label={t('pf.public')} checked={f.isPublic} onChange={(e) => setF({ ...f, isPublic: e.target.checked })} />
        </div>
        <TextField label={t('pf.justification')} value={f.justification} onChange={(e) => setF({ ...f, justification: e.target.value })} required minLength={5} maxLength={500} />
        {err ? <ErrorAlert error={err} /> : null}
        {ok && <Alert tone="success">{t('c.saved')}</Alert>}
        <Button type="submit" loading={busy} disabled={f.justification.trim().length < 5}>
          {t('common.save')}
        </Button>
      </form>
    </Card>
  );
}

export default function PlatformPlans() {
  const { t } = usePrefs();
  const { data, error, reload } = useApi<{ plans: PlatformPlan[] }>('/v1/platform/plans');
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title={t('pf.plans')} />
      <div className="space-y-5">
        {data.plans.map((p) => (
          <PlanEditor key={p.code} plan={p} onSaved={() => void reload()} />
        ))}
      </div>
    </>
  );
}
