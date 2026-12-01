'use client';

import { useState } from 'react';
import { bsFiscalYear, dateKeyToBs } from '@samay/core';
import { DateField } from '@/components/DateField';
import { useLabel } from '@/components/labels';
import { Badge, Button, Card, Checkbox, ErrorAlert, Loading, PageHeader, SelectField, TextField } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { PROVINCES } from '@/lib/constants';
import { formatDateKey, todayKey } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import type { Holiday } from '@/lib/types';

export default function PlatformHolidays() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const label = useLabel();
  const fy = bsFiscalYear(dateKeyToBs(todayKey(prefs.timezone)));
  const { data, error, reload } = useApi<{ holidays: Holiday[] }>(`/v1/platform/holidays?from=${fy.start}&to=${fy.end}`);
  const [f, setF] = useState({ date: '', name: '', nameNe: '', kind: 'national', province: '', isOptional: false, source: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api.post('/v1/platform/holidays', { date: f.date, name: f.name.trim(), nameNe: f.nameNe.trim() || undefined, kind: f.kind, province: f.kind === 'provincial' ? f.province : undefined, isOptional: f.isOptional, source: f.source.trim(), status: 'draft' });
      setF({ ...f, date: '', name: '', nameNe: '' });
      await reload();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={t('pf.holidays')} subtitle={t('hol.fiscalYear', { label: fy.label })} />
      <Card title={t('pf.holidayAdd')} className="mb-5">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <DateField label={t('c.date')} value={f.date} onChange={(v) => setF({ ...f, date: v })} required />
          <TextField label={t('c.name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={120} />
          <TextField label={t('c.nameNe')} value={f.nameNe} onChange={(e) => setF({ ...f, nameNe: e.target.value })} maxLength={120} />
          <SelectField label={t('c.type')} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="national">{label('hol.kind.', 'national')}</option>
            <option value="provincial">{label('hol.kind.', 'provincial')}</option>
          </SelectField>
          {f.kind === 'provincial' && (
            <SelectField label={t('o.province')} value={f.province} onChange={(e) => setF({ ...f, province: e.target.value })} required>
              <option value="">{t('c.select')}</option>
              {PROVINCES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p[locale]}
                </option>
              ))}
            </SelectField>
          )}
          <TextField label={t('hol.source')} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} required minLength={5} maxLength={300} />
          <Checkbox label={t('hol.optional')} checked={f.isOptional} onChange={(e) => setF({ ...f, isOptional: e.target.checked })} />
          <div className="flex items-end">
            <Button type="submit" loading={busy} disabled={!f.date || !f.name.trim() || f.source.trim().length < 5}>
              {t('c.add')}
            </Button>
          </div>
        </form>
        {err ? <ErrorAlert error={err} /> : null}
      </Card>
      {error ? (
        <ErrorAlert error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <tbody>
              {data.holidays.map((h) => (
                <tr key={h.id}>
                  <td className="whitespace-nowrap">
                    {formatDateKey(h.date, { locale, calendar: 'BS' })}
                    <span className="block text-xs text-muted">{formatDateKey(h.date, { locale, calendar: 'AD' })}</span>
                  </td>
                  <td>
                    {h.name}
                    {h.nameNe && <span className="block text-xs text-muted">{h.nameNe}</span>}
                  </td>
                  <td>
                    {label('hol.kind.', h.kind)} {h.province ?? ''}
                  </td>
                  <td className="text-xs text-muted">{h.source}</td>
                  <td>{h.status === 'draft' ? <Badge tone="warning">{t('hol.draft')}</Badge> : <Badge tone="success">{t('hol.published')}</Badge>}</td>
                  <td>
                    {h.status === 'draft' && (
                      <Button
                        size="sm"
                        onClick={async () => {
                          await api.post(`/v1/platform/holidays/${h.id}/publish`).catch((e) => setErr(e));
                          await reload();
                        }}
                      >
                        {t('hol.publish')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
