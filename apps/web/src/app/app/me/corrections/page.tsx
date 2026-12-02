'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { zonedToUtc } from '@samay/core';
import { DateField } from '@/components/DateField';
import { RequireEmployee } from '@/components/Guard';
import { RequestStatusBadge, useLabel } from '@/components/labels';
import { ProposedTimes } from '@/components/ProposedTimes';
import { Alert, Button, Card, ConfirmDialog, EmptyState, ErrorAlert, Loading, PageHeader, SelectField, TextAreaField, TextField } from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';
import { CORRECTION_KINDS } from '@/lib/constants';
import { formatDualDate, hmToMinutes, todayKey } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import type { Correction } from '@/lib/types';

interface Item {
  type: 'check_in' | 'check_out' | 'break_start' | 'break_end';
  date: string;
  time: string;
}

function MyCorrections() {
  const prefs = usePrefs();
  const { t } = prefs;
  const label = useLabel();
  const params = useSearchParams();
  const today = todayKey(prefs.timezone);
  const initialDate = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') ?? '') ? params.get('date')! : today;
  const [workDate, setWorkDate] = useState(initialDate);
  const [kind, setKind] = useState<string>('missed_check_out');
  const [items, setItems] = useState<Item[]>([{ type: 'check_out', date: initialDate, time: '17:00' }]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  const [cancel, setCancel] = useState<Correction | null>(null);
  const list = useApi<{ corrections: Correction[] }>('/v1/corrections?mine=true&status=all');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setOk(false);
    const proposed = [];
    for (const it of items) {
      const mins = hmToMinutes(it.time);
      if (mins === null || !it.date) {
        setErr(new ApiError(400, 'validation', t('errors.validation')));
        return;
      }
      // Times are entered as office wall-clock time in the organization's timezone.
      proposed.push({ type: it.type, at: zonedToUtc(it.date, mins, prefs.timezone).toISOString() });
    }
    setBusy(true);
    try {
      await api.post('/v1/corrections', { workDate, kind, proposed, reason: reason.trim() });
      setOk(true);
      setReason('');
      await list.reload();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={t('shell.myCorrections')} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t('cor.new')}>
          <form onSubmit={submit} className="space-y-4">
            <DateField
              label={t('cor.workDate')}
              value={workDate}
              max={today}
              onChange={(v) => {
                setWorkDate(v);
                setItems((all) => all.map((x) => ({ ...x, date: v })));
              }}
              required
            />
            <SelectField label={t('cor.kind')} value={kind} onChange={(e) => setKind(e.target.value)}>
              {CORRECTION_KINDS.map((k) => (
                <option key={k} value={k}>
                  {label('correction.type.', k)}
                </option>
              ))}
            </SelectField>
            <fieldset className="space-y-3">
              <legend className="field-label">{t('cor.proposed')}</legend>
              {items.map((it, i) => (
                <div key={i} className="grid items-end gap-2 rounded-md border border-line p-3 sm:grid-cols-[1fr_1fr_auto]">
                  <SelectField label={t('att.event')} value={it.type} onChange={(e) => setItems((all) => all.map((x, j) => (j === i ? { ...x, type: e.target.value as Item['type'] } : x)))}>
                    {(['check_in', 'check_out', 'break_start', 'break_end'] as const).map((x) => (
                      <option key={x} value={x}>
                        {label('att.type.', x)}
                      </option>
                    ))}
                  </SelectField>
                  <TextField label={t('c.time')} type="time" value={it.time} onChange={(e) => setItems((all) => all.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))} required />
                  <Button type="button" variant="ghost" size="sm" className="text-danger" onClick={() => setItems((all) => all.filter((_, j) => j !== i))} disabled={items.length === 1}>
                    {t('c.remove')}
                  </Button>
                  <DateField label={t('c.date')} value={it.date} onChange={(v) => setItems((all) => all.map((x, j) => (j === i ? { ...x, date: v } : x)))} className="sm:col-span-3" />
                </div>
              ))}
              {items.length < 6 && (
                <Button type="button" size="sm" variant="secondary" onClick={() => setItems((all) => [...all, { type: 'check_in', date: workDate, time: '10:00' }])}>
                  + {t('cor.addTime')}
                </Button>
              )}
            </fieldset>
            <TextAreaField label={t('common.reason')} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={5} maxLength={1000} rows={3} />
            {err ? <ErrorAlert error={err} /> : null}
            {ok && <Alert tone="success">{t('cor.sent')}</Alert>}
            <Button type="submit" loading={busy} disabled={reason.trim().length < 5}>
              {t('correction.request')}
            </Button>
          </form>
        </Card>
        <Card title={t('lv.requests')}>
          {list.error ? (
            <ErrorAlert error={list.error} onRetry={list.reload} />
          ) : !list.data ? (
            <Loading />
          ) : list.data.corrections.length === 0 ? (
            <EmptyState>{t('cor.empty')}</EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {list.data.corrections.map((c) => (
                <li key={c.id} className="space-y-1 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{formatDualDate(c.workDate, prefs)}</span>
                    <RequestStatusBadge status={c.status} />
                  </div>
                  <p className="text-sm">{label('correction.type.', c.kind)}</p>
                  <ProposedTimes items={c.proposed} />
                  {c.decisionNote && (
                    <p className="text-sm text-muted">
                      {t('cor.decisionNote')}: {c.decisionNote}
                    </p>
                  )}
                  {c.status === 'pending' && (
                    <Button size="sm" variant="ghost" onClick={() => setCancel(c)}>
                      {t('cor.cancel')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <ConfirmDialog
        open={!!cancel}
        onClose={() => setCancel(null)}
        title={t('cor.cancel')}
        confirmLabel={t('c.confirm')}
        tone="danger"
        onConfirm={async () => {
          await api.post(`/v1/corrections/${cancel!.id}/cancel`);
          await list.reload();
        }}
      />
    </>
  );
}

export default function MyCorrectionsPage() {
  return (
    <RequireEmployee>
      <Suspense>
        <MyCorrections />
      </Suspense>
    </RequireEmployee>
  );
}
