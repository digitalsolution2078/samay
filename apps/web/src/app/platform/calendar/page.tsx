'use client';

import { useState } from 'react';
import { bsMonthName, daysInBsMonth } from '@samay/core';
import { Alert, Button, Card, ErrorAlert, PageHeader, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { usePrefs } from '@/lib/prefs';

function bundled(year: number): string[] {
  return Array.from({ length: 12 }, (_, i) => {
    try {
      return String(daysInBsMonth(year, i + 1));
    } catch {
      return '';
    }
  });
}

/** Publish officially verified BS month lengths (from the published Panchanga). */
export default function PlatformCalendar() {
  const { t, locale } = usePrefs();
  const [year, setYear] = useState('2084');
  const [days, setDays] = useState<string[]>(() => bundled(2084));
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  async function publish(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setOk(false);
    try {
      await api.put(`/v1/platform/calendar-years/${Number(year)}`, { monthDays: days.map(Number), source: source.trim() });
      setOk(true);
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader title={t('pf.calendar')} />
      <Card>
        <form onSubmit={publish} className="space-y-4">
          <Alert tone="warning">{t('pf.calendarHelp')}</Alert>
          <TextField
            label={t('pf.year')}
            type="number"
            min={2000}
            max={2200}
            value={year}
            onChange={(e) => {
              setYear(e.target.value);
              setDays(bundled(Number(e.target.value)));
            }}
            className="max-w-xs"
          />
          <fieldset>
            <legend className="field-label">{t('pf.monthDays')}</legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {days.map((d, i) => (
                <TextField key={i} label={bsMonthName(i + 1, locale)} type="number" min={29} max={32} value={d} required onChange={(e) => setDays((all) => all.map((x, j) => (j === i ? e.target.value : x)))} />
              ))}
            </div>
          </fieldset>
          <TextField label={t('hol.source')} value={source} onChange={(e) => setSource(e.target.value)} required minLength={5} maxLength={300} />
          {err ? <ErrorAlert error={err} /> : null}
          {ok && <Alert tone="success">{t('c.saved')}</Alert>}
          <Button type="submit" loading={busy} disabled={source.trim().length < 5 || days.some((d) => !d)}>
            {t('pf.publishYear')}
          </Button>
        </form>
      </Card>
    </>
  );
}
