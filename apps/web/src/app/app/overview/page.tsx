'use client';

import Link from 'next/link';
import { RequirePerm } from '@/components/Guard';
import { DayStatusBadge } from '@/components/labels';
import { Card, EmptyState, ErrorAlert, LinkButton, Loading, PageHeader, StatCard } from '@/components/ui';
import { useApi } from '@/lib/api';
import { formatClock, formatDualDate, formatMinutes, formatNumber, formatPercent } from '@/lib/format';
import { presentRate, type LiveResponse } from '@/lib/live';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import type { Branch } from '@/lib/types';

function Overview() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const { can, org } = useSession();
  const { data, error, reload } = useApi<LiveResponse>('/v1/attendance/live', { pollMs: 60_000 });
  const branches = useApi<{ branches: Branch[] }>(can(['branches.read', 'branches.manage']) ? '/v1/branches' : null);

  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const s = data.summary;
  const n = (x: number) => formatNumber(x, locale, 0);
  const late = data.employees.filter((e) => e.lateMinutes > 0);
  const missingFence = branches.data?.branches.filter((b) => b.locations.length === 0) ?? [];

  return (
    <>
      <PageHeader
        title={t('ov.title')}
        subtitle={`${formatDualDate(data.date, prefs)} · ${t('ov.updated', { time: formatClock(data.serverTime, prefs) })}`}
        actions={
          <LinkButton href="/app/live" variant="secondary">
            {t('ov.viewLive')}
          </LinkButton>
        }
      />

      {s.total === 0 ? (
        <EmptyState
          action={
            can('employees.manage') ? (
              <LinkButton href="/app/employees/new">{t('ov.addEmployees')}</LinkButton>
            ) : undefined
          }
        >
          {t('ov.noEmployees')}
        </EmptyState>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <StatCard label={t('ov.present')} value={n(s.present)} tone="success" href="/app/live?f=present" sub={`/ ${n(s.total)}`} />
          <StatCard label={t('ov.absent')} value={n(s.absent)} href="/app/live?f=absent" />
          <StatCard label={t('ov.late')} value={n(s.late)} tone={s.late ? 'warning' : 'neutral'} href="/app/live?f=late" />
          <StatCard label={t('ov.onLeave')} value={n(s.onLeave)} tone="info" href="/app/live?f=on_leave" />
          <StatCard label={t('ov.notCheckedOut')} value={n(s.notCheckedOut)} href="/app/live?f=working" />
          <StatCard label={t('ov.dayOff')} value={n(s.holiday)} />
        </div>
      )}

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <Card title={t('ov.pending')}>
          <ul className="divide-y divide-line">
            {(
              [
                ['ov.reviews', data.pendingApprovals.reviews, '/app/attendance', 'attendance.review'],
                ['ov.corrections', data.pendingApprovals.corrections, '/app/corrections', 'corrections.approve'],
                ['ov.leaves', data.pendingApprovals.leaves, '/app/leave', 'leave.approve'],
              ] as const
            ).map(([k, count, href, perm]) => (
              <li key={k} className="flex min-h-[48px] items-center justify-between gap-3">
                {can(perm) ? (
                  <Link href={href} className="font-medium hover:underline">
                    {t(k)}
                  </Link>
                ) : (
                  <span className="font-medium">{t(k)}</span>
                )}
                <span className={`rounded-full px-3 py-0.5 font-bold tabular-nums ${count ? 'bg-warning-bg text-warning' : 'bg-surface-alt text-muted'}`}>{n(count)}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card title={t('ov.needsAttention')}>
          {late.length === 0 && s.notCheckedOut === 0 ? (
            <p className="text-muted">{t('ov.allGood')}</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {late.slice(0, 8).map((e) => (
                <li key={e.employeeId} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{e.fullName}</span>
                  <span className="text-muted">
                    {t('ov.checkedInAt', { time: formatClock(e.firstIn, prefs) })} · {t('ov.lateBy', { time: formatMinutes(e.lateMinutes, locale) })}
                  </span>
                </li>
              ))}
              {late.length > 8 && (
                <li>
                  <Link href="/app/live?f=late" className="link">
                    +{n(late.length - 8)}
                  </Link>
                </li>
              )}
            </ul>
          )}
        </Card>
      </div>

      {data.branches.length > 0 && (
        <Card title={t('ov.branches')} className="mt-5">
          <div className="table-wrap border-0">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('c.branch')}</th>
                  <th className="text-right">{t('c.total')}</th>
                  <th className="text-right">{t('ov.present')}</th>
                  <th className="text-right">{t('ov.late')}</th>
                  <th className="text-right">{t('ov.onLeave')}</th>
                  <th className="min-w-[10rem]">{t('ov.attendanceRate')}</th>
                </tr>
              </thead>
              <tbody>
                {data.branches.map((b) => {
                  const rate = presentRate(b);
                  return (
                    <tr key={b.branchId ?? 'none'}>
                      <td className="font-medium">{b.branchName ?? '—'}</td>
                      <td className="text-right tabular-nums">{n(b.total)}</td>
                      <td className="text-right tabular-nums">{n(b.present)}</td>
                      <td className="text-right tabular-nums">{n(b.late)}</td>
                      <td className="text-right tabular-nums">{n(b.onLeave)}</td>
                      <td>
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-alt" aria-hidden="true">
                            <div className="h-full rounded-full bg-primary" style={{ width: `${rate ?? 0}%` }} />
                          </div>
                          <span className="w-14 text-right text-sm tabular-nums">{formatPercent(rate, locale)}</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {(missingFence.length > 0 || org.counts.employees <= 1) && (
        <Card title={t('ov.setup')} className="mt-5">
          <ul className="space-y-2">
            {missingFence.length > 0 && can('branches.manage') && (
              <li>
                <Link href="/app/branches" className="link">
                  {t('ov.setupGeofence')}
                </Link>{' '}
                <span className="text-sm text-muted">({missingFence.map((b) => b.name).join(', ')})</span>
              </li>
            )}
            {can('employees.manage') && org.counts.employees <= 1 && (
              <li>
                <Link href="/app/employees/new" className="link">
                  {t('ov.addEmployees')}
                </Link>
              </li>
            )}
            {can('leave.manage') && (
              <li>
                <Link href="/app/leave?tab=types" className="link">
                  {t('ov.setupLeave')}
                </Link>
              </li>
            )}
            {can('holidays.manage') && (
              <li>
                <Link href="/app/holidays" className="link">
                  {t('ov.setupHolidays')}
                </Link>
              </li>
            )}
          </ul>
        </Card>
      )}

      {data.employees.length > 0 && data.employees.length <= 12 && (
        <Card title={t('live.status')} className="mt-5">
          <ul className="grid gap-2 sm:grid-cols-2">
            {data.employees.map((e) => (
              <li key={e.employeeId} className="flex items-center justify-between gap-2 rounded-md bg-surface-alt px-3 py-2">
                <span className="truncate font-medium">{e.fullName}</span>
                {e.status === 'absent' ? <span className="text-sm text-muted">{t('ov.absent')}</span> : <DayStatusBadge status={e.status} />}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

export default function OverviewPage() {
  return (
    <RequirePerm perm="attendance.read">
      <Overview />
    </RequirePerm>
  );
}
