'use client';

import Link from 'next/link';
import { useState } from 'react';
import { summarize } from '@samay/core';
import { RequireEmployee } from '@/components/Guard';
import { DayStatusBadge, useLabel } from '@/components/labels';
import { currentMonth, monthRange, MonthNav, type MonthValue } from '@/components/MonthPicker';
import { ErrorAlert, Loading, PageHeader, StatCard } from '@/components/ui';
import { useApi } from '@/lib/api';
import { formatClock, formatDateKey, formatMinutes, formatNumber, formatPercent, todayKey, weekdayOf } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import type { DayResult } from '@/lib/types';

function History() {
  const prefs = usePrefs();
  const { t, locale, calendar } = prefs;
  const label = useLabel();
  const today = todayKey(prefs.timezone);
  const [month, setMonth] = useState<MonthValue>(() => currentMonth(calendar, today));
  const m = month.cal === calendar ? month : currentMonth(calendar, today);
  const r = monthRange(m);
  const to = r.end > today ? today : r.end;
  const future = r.start > today;
  const { data, error, reload } = useApi<{ days: DayResult[] }>(future ? null : `/v1/attendance/me/history?from=${r.start}&to=${to}`);
  const days = data ? [...data.days].reverse() : [];
  const s = data ? summarize(data.days as never) : null;
  const n = (x: number) => formatNumber(x, locale);

  return (
    <>
      <PageHeader title={t('me.historyTitle')} actions={<MonthNav value={m} onChange={setMonth} />} />
      {future ? (
        <p className="text-muted">{t('c.empty')}</p>
      ) : error ? (
        <ErrorAlert error={error} onRetry={reload} />
      ) : !data || !s ? (
        <Loading />
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
            <StatCard label={t('rep.presentDays')} value={n(s.presentDays)} tone="success" />
            <StatCard label={t('rep.lateDays')} value={n(s.lateDays)} />
            <StatCard label={t('rep.leaveDays')} value={n(s.leaveDays)} />
            <StatCard label={t('live.worked')} value={formatMinutes(s.workedMinutes, locale)} />
            <StatCard label={t('rep.percent')} value={formatPercent(s.attendancePercent, locale)} />
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('c.date')}</th>
                  <th>{t('c.status')}</th>
                  <th>{t('live.firstIn')}</th>
                  <th>{t('live.lastOut')}</th>
                  <th>{t('live.worked')}</th>
                  <th className="no-print" />
                </tr>
              </thead>
              <tbody>
                {days.map((d) => (
                  <tr key={d.date}>
                    <td className="whitespace-nowrap">
                      <span className="font-medium">{formatDateKey(d.date, { locale, calendar })}</span>
                      <span className="block text-xs text-muted">
                        {weekdayOf(d.date, locale)} · {formatDateKey(d.date, { locale, calendar: calendar === 'BS' ? 'AD' : 'BS' }, 'numeric')}
                      </span>
                    </td>
                    <td>
                      <DayStatusBadge status={d.status} />
                      {d.lateMinutes > 0 && <span className="block text-xs text-warning">{t('ov.lateBy', { time: formatMinutes(d.lateMinutes, locale) })}</span>}
                      {d.flags.filter((f) => f !== 'in_progress').map((f) => (
                        <span key={f} className="block text-xs text-muted">
                          {label('flag.', f)}
                        </span>
                      ))}
                    </td>
                    <td className="tabular-nums">{formatClock(d.firstIn, prefs)}</td>
                    <td className="tabular-nums">{formatClock(d.lastOut, prefs)}</td>
                    <td className="tabular-nums">{d.workedMinutes ? formatMinutes(d.workedMinutes, locale) : '—'}</td>
                    <td className="no-print text-right">
                      {d.date <= today && d.status !== 'holiday' && d.status !== 'weekly_off' && (
                        <Link href={`/app/me/corrections?date=${d.date}`} className="link text-sm whitespace-nowrap">
                          {t('me.requestCorrection')}
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

export default function HistoryPage() {
  return (
    <RequireEmployee>
      <History />
    </RequireEmployee>
  );
}
