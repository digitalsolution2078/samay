'use client';

import { useState } from 'react';
import { adMonthName, bsMonthName, dateKeyToBs, type AttendanceSummary } from '@samay/core';
import { DateField } from '@/components/DateField';
import { RequirePerm } from '@/components/Guard';
import { Button, Card, Checkbox, EmptyState, ErrorAlert, LinkButton, Loading, PageHeader, SelectField, TextField } from '@/components/ui';
import { qs, useApi } from '@/lib/api';
import { formatDateKey, formatDateTime, formatNumber, formatPercent, todayKey } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import type { Branch, Department } from '@/lib/types';

interface ReportRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  designation: string | null;
  branch: string | null;
  department: string | null;
  summary: AttendanceSummary;
}
interface ReportResponse {
  range: { start: string; end: string; label: string };
  calculationMethod: string;
  totals: AttendanceSummary;
  employees: ReportRow[];
}

type Period = 'bs_month' | 'ad_month' | 'range';

function Reports() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const { org } = useSession();
  const today = todayKey(prefs.timezone);
  const bsToday = dateKeyToBs(today);
  const [period, setPeriod] = useState<Period>('bs_month');
  const [year, setYear] = useState(String(bsToday.year));
  const [month, setMonth] = useState(String(bsToday.month));
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const [branchId, setBranchId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [paidLeave, setPaidLeave] = useState(false);
  const [applied, setApplied] = useState<string>(() => qs({ period: 'bs_month', year: bsToday.year, month: bsToday.month }));
  const branches = useApi<{ branches: Branch[] }>('/v1/branches');
  const departments = useApi<{ departments: Department[] }>('/v1/departments');

  const params = () =>
    qs({
      period,
      year: period !== 'range' ? year : undefined,
      month: period !== 'range' ? month : undefined,
      from: period === 'range' ? from : undefined,
      to: period === 'range' ? to : undefined,
      branchId,
      departmentId,
      countPaidLeaveAsPresent: paidLeave || undefined,
    });
  const query = applied;
  const { data, error, reload, loading } = useApi<ReportResponse>(`/v1/reports/attendance${query}`);

  const changePeriod = (p: Period) => {
    setPeriod(p);
    if (p === 'bs_month') {
      setYear(String(bsToday.year));
      setMonth(String(bsToday.month));
    } else if (p === 'ad_month') {
      setYear(today.slice(0, 4));
      setMonth(String(Number(today.slice(5, 7))));
    }
  };

  const n = (x: number) => formatNumber(x, locale);
  const hours = (m: number) => formatNumber(Math.round(m / 6) / 10, locale);
  const csvHref = `/api/proxy/v1/reports/attendance${query}${query ? '&' : '?'}format=csv`;
  const rangeText = data ? `${formatDateKey(data.range.start, prefs)} – ${formatDateKey(data.range.end, prefs)}` : '';

  return (
    <>
      <PageHeader
        title={t('rep.title')}
        actions={
          data ? (
            <>
              <LinkButton href={csvHref} variant="secondary" download>
                {t('c.downloadCsv')}
              </LinkButton>
              <Button variant="secondary" onClick={() => window.print()} title={t('rep.printHint')}>
                {t('c.print')} / PDF
              </Button>
            </>
          ) : undefined
        }
      />
      <Card className="no-print mb-5">
        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(params());
          }}
        >
          <SelectField label={t('rep.period')} value={period} onChange={(e) => changePeriod(e.target.value as Period)}>
            <option value="bs_month">{t('rep.bsMonth')}</option>
            <option value="ad_month">{t('rep.adMonth')}</option>
            <option value="range">{t('rep.range')}</option>
          </SelectField>
          {period !== 'range' ? (
            <>
              <TextField label={`${t('c.year')} (${period === 'bs_month' ? t('c.bs') : t('c.ad')})`} type="number" value={year} onChange={(e) => setYear(e.target.value)} min={period === 'bs_month' ? 2000 : 1944} max={period === 'bs_month' ? 2090 : 2033} />
              <SelectField label={t('c.month')} value={month} onChange={(e) => setMonth(e.target.value)}>
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    {period === 'bs_month' ? bsMonthName(m, locale) : adMonthName(m, locale)}
                  </option>
                ))}
              </SelectField>
            </>
          ) : (
            <>
              <DateField label={t('c.from')} value={from} onChange={setFrom} required />
              <DateField label={t('c.to')} value={to} onChange={setTo} required />
            </>
          )}
          <SelectField label={t('c.branch')} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="">{t('c.all')}</option>
            {branches.data?.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectField>
          <SelectField label={t('c.department')} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            <option value="">{t('c.all')}</option>
            {departments.data?.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </SelectField>
          <div className="flex items-end">
            <Checkbox label={t('rep.paidLeave')} checked={paidLeave} onChange={(e) => setPaidLeave(e.target.checked)} />
          </div>
          <div className="flex items-end">
            <Button type="submit" loading={loading && !!data} className="w-full">
              {t('rep.generate')}
            </Button>
          </div>
        </form>
      </Card>

      {error ? (
        <ErrorAlert error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="mb-3">
            <h2 className="text-lg font-semibold">
              <span className="hidden print:inline">{org.name} — {t('rep.printTitle')}: </span>
              {rangeText}
            </h2>
            <p className="hidden text-xs print:block">{t('rep.generatedOn', { date: formatDateTime(new Date(), prefs) })}</p>
          </div>
          {data.employees.length === 0 ? (
            <EmptyState>{t('rep.empty')}</EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('c.employee')}</th>
                    <th className="text-right">{t('rep.scheduled')}</th>
                    <th className="text-right">{t('rep.presentDays')}</th>
                    <th className="text-right">{t('rep.lateDays')}</th>
                    <th className="text-right">{t('rep.halfDays')}</th>
                    <th className="text-right">{t('rep.absentDays')}</th>
                    <th className="text-right">{t('rep.leaveDays')}</th>
                    <th className="text-right">{t('rep.holidays')}</th>
                    <th className="text-right">{t('rep.incomplete')}</th>
                    <th className="text-right">{t('rep.worked')}</th>
                    <th className="text-right">{t('rep.overtime')}</th>
                    <th className="text-right">{t('rep.lateMin')}</th>
                    <th className="text-right">{t('rep.percent')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.employees.map((r) => {
                    const s = r.summary;
                    return (
                      <tr key={r.employeeId}>
                        <td>
                          <span className="font-medium">{r.fullName}</span>
                          <span className="block text-xs text-muted">
                            {r.employeeCode}
                            {r.branch ? ` · ${r.branch}` : ''}
                          </span>
                        </td>
                        <td className="text-right tabular-nums">{n(s.scheduledDays)}</td>
                        <td className="text-right tabular-nums">{n(s.presentDays)}</td>
                        <td className="text-right tabular-nums">{n(s.lateDays)}</td>
                        <td className="text-right tabular-nums">{n(s.halfDays)}</td>
                        <td className="text-right tabular-nums">{n(s.absentDays)}</td>
                        <td className="text-right tabular-nums">{n(s.leaveDays)}</td>
                        <td className="text-right tabular-nums">{n(s.holidays + s.weeklyOffs)}</td>
                        <td className="text-right tabular-nums">{n(s.incompleteDays)}</td>
                        <td className="text-right tabular-nums">{hours(s.workedMinutes)}</td>
                        <td className="text-right tabular-nums">{hours(s.overtimeMinutes)}</td>
                        <td className="text-right tabular-nums">{n(s.lateMinutes)}</td>
                        <td className="text-right font-semibold tabular-nums">{formatPercent(s.attendancePercent, locale)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="font-semibold">
                    <td className="border-t border-line px-3 py-2">{t('c.total')}</td>
                    {[data.totals.scheduledDays, data.totals.presentDays, data.totals.lateDays, data.totals.halfDays, data.totals.absentDays, data.totals.leaveDays, data.totals.holidays + data.totals.weeklyOffs, data.totals.incompleteDays].map((v, i) => (
                      <td key={i} className="border-t border-line px-3 py-2 text-right tabular-nums">
                        {n(v)}
                      </td>
                    ))}
                    <td className="border-t border-line px-3 py-2 text-right tabular-nums">{hours(data.totals.workedMinutes)}</td>
                    <td className="border-t border-line px-3 py-2 text-right tabular-nums">{hours(data.totals.overtimeMinutes)}</td>
                    <td className="border-t border-line px-3 py-2 text-right tabular-nums">{n(data.totals.lateMinutes)}</td>
                    <td className="border-t border-line px-3 py-2 text-right tabular-nums">{formatPercent(data.totals.attendancePercent, locale)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          <div className="mt-4 rounded-lg border border-line bg-surface p-4 text-sm">
            <p className="font-semibold">{t('rep.method')}</p>
            <p className="mt-1 text-muted">{data.calculationMethod}</p>
          </div>
        </>
      )}
    </>
  );
}

export default function ReportsPage() {
  return (
    <RequirePerm perm="reports.read">
      <Reports />
    </RequirePerm>
  );
}
