'use client';

import { useState } from 'react';
import { BalanceTable } from '@/components/BalanceTable';
import { DateField } from '@/components/DateField';
import { RequireEmployee } from '@/components/Guard';
import { RequestStatusBadge } from '@/components/labels';
import { Alert, Button, Card, Checkbox, ConfirmDialog, EmptyState, ErrorAlert, Loading, PageHeader, SelectField, TextAreaField } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { formatDualDate, formatNumber, todayKey } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import type { LeaveBalance, LeaveRequest } from '@/lib/types';

function MyLeave() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const balances = useApi<{ period: { label: string }; balances: LeaveBalance[] }>('/v1/leave/balances');
  const requests = useApi<{ requests: LeaveRequest[] }>('/v1/leave/requests?mine=true&status=all');
  const [typeId, setTypeId] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [startHalf, setStartHalf] = useState(false);
  const [endHalf, setEndHalf] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  const [cancel, setCancel] = useState<LeaveRequest | null>(null);
  const selected = balances.data?.balances.find((b) => b.leaveTypeId === typeId);
  const today = todayKey(prefs.timezone);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setOk(false);
    try {
      await api.post('/v1/leave/requests', { leaveTypeId: typeId, startDate: start, endDate: end || start, startHalf, endHalf: (end || start) !== start ? endHalf : false, reason: reason.trim() });
      setOk(true);
      setReason('');
      setStart('');
      setEnd('');
      setStartHalf(false);
      setEndHalf(false);
      await Promise.all([balances.reload(), requests.reload()]);
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={t('shell.myLeave')} subtitle={balances.data ? t('lv.period', { label: balances.data.period.label }) : undefined} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t('leave.request')}>
          <form onSubmit={submit} className="space-y-4">
            <SelectField label={t('leave.type')} value={typeId} onChange={(e) => setTypeId(e.target.value)} required>
              <option value="">{t('c.select')}</option>
              {balances.data?.balances.map((b) => (
                <option key={b.leaveTypeId} value={b.leaveTypeId}>
                  {(locale === 'ne' ? (b.nameNe ?? b.name) : b.name) + (b.unlimited ? '' : ` — ${t('lv.available')}: ${formatNumber(b.available, locale)}`)}
                </option>
              ))}
            </SelectField>
            <div className="grid gap-3 sm:grid-cols-2">
              <DateField label={t('leave.from')} value={start} onChange={setStart} required />
              <DateField label={t('leave.to')} value={end} onChange={setEnd} optional />
            </div>
            {selected?.allowHalfDay !== false && (
              <div>
                <Checkbox label={t('lv.startHalf')} checked={startHalf} onChange={(e) => setStartHalf(e.target.checked)} />
                {end && end !== start && <Checkbox label={t('lv.endHalf')} checked={endHalf} onChange={(e) => setEndHalf(e.target.checked)} />}
              </div>
            )}
            <TextAreaField label={t('common.reason')} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={1000} rows={3} />
            {err ? <ErrorAlert error={err} /> : null}
            {ok && <Alert tone="success">{t('lv.requestSent')}</Alert>}
            <Button type="submit" loading={busy} disabled={!typeId || !start || reason.trim().length < 3 || (!!end && end < start)}>
              {t('common.submit')}
            </Button>
          </form>
        </Card>
        <Card title={t('leave.balance')}>
          {balances.error ? <ErrorAlert error={balances.error} onRetry={balances.reload} /> : !balances.data ? <Loading /> : <BalanceTable balances={balances.data.balances} />}
        </Card>
      </div>
      <Card title={t('lv.requests')} className="mt-5">
        {requests.error ? (
          <ErrorAlert error={requests.error} onRetry={requests.reload} />
        ) : !requests.data ? (
          <Loading />
        ) : requests.data.requests.length === 0 ? (
          <EmptyState>{t('lv.empty')}</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {requests.data.requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-medium">
                    {locale === 'ne' ? (r.leaveTypeNameNe ?? r.leaveTypeName) : r.leaveTypeName} · {t('leave.days', { count: r.days })}
                  </p>
                  <p className="text-sm text-muted">
                    {formatDualDate(r.startDate, prefs)}
                    {r.endDate !== r.startDate ? ` → ${formatDualDate(r.endDate, prefs)}` : ''}
                  </p>
                  <p className="text-sm text-muted">{r.reason}</p>
                </div>
                <div className="flex items-center gap-2">
                  <RequestStatusBadge status={r.status} />
                  {(r.status === 'pending' || (r.status === 'approved' && r.startDate > today)) && (
                    <Button size="sm" variant="ghost" onClick={() => setCancel(r)}>
                      {t('common.cancel')}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <ConfirmDialog
        open={!!cancel}
        onClose={() => setCancel(null)}
        title={t('c.areYouSure')}
        confirmLabel={t('c.confirm')}
        tone="danger"
        onConfirm={async () => {
          await api.post(`/v1/leave/requests/${cancel!.id}/cancel`);
          await Promise.all([balances.reload(), requests.reload()]);
        }}
      />
    </>
  );
}

export default function MyLeavePage() {
  return (
    <RequireEmployee>
      <MyLeave />
    </RequireEmployee>
  );
}
