'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { RequirePerm } from '@/components/Guard';
import { DayStatusBadge, useLabel, VerificationBadge } from '@/components/labels';
import { ErrorAlert, Loading, PageHeader, SelectField, TextField, Button } from '@/components/ui';
import { qs, useApi } from '@/lib/api';
import { formatClock, formatDualDate, formatMinutes, todayKey } from '@/lib/format';
import { filterLive, type LiveFilter, type LiveResponse } from '@/lib/live';
import { usePrefs } from '@/lib/prefs';
import type { Branch } from '@/lib/types';

const FILTERS: LiveFilter[] = ['all', 'present', 'absent', 'late', 'on_leave', 'working', 'pending_review'];

function Live() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const label = useLabel();
  const params = useSearchParams();
  const [filter, setFilter] = useState<LiveFilter>((FILTERS as string[]).includes(params.get('f') ?? '') ? (params.get('f') as LiveFilter) : 'all');
  const [branchId, setBranchId] = useState('');
  const [date, setDate] = useState('');
  const [q, setQ] = useState('');
  const { data, error, reload, loading } = useApi<LiveResponse>(`/v1/attendance/live${qs({ branchId, date })}`, { pollMs: 30_000 });
  const branches = useApi<{ branches: Branch[] }>('/v1/branches');

  const filterLabel: Record<LiveFilter, string> = {
    all: t('c.all'),
    present: t('ov.present'),
    absent: t('ov.absent'),
    late: t('ov.late'),
    on_leave: t('ov.onLeave'),
    working: t('live.working'),
    pending_review: t('live.pendingReview'),
  };

  const rows = data ? filterLive(data.employees, filter, q) : [];
  return (
    <>
      <PageHeader
        title={t('live.title')}
        subtitle={data ? `${formatDualDate(data.date, prefs)} · ${t('live.autoRefresh')}` : undefined}
        actions={
          <Button variant="secondary" onClick={() => void reload()} loading={loading && !!data}>
            {t('c.refresh')}
          </Button>
        }
      />
      <div className="no-print mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField label={t('live.showOnly')} value={filter} onChange={(e) => setFilter(e.target.value as LiveFilter)}>
          {FILTERS.map((f) => (
            <option key={f} value={f}>
              {filterLabel[f]}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('c.branch')} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
          <option value="">{t('c.all')}</option>
          {branches.data?.branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </SelectField>
        <TextField label={`${t('c.date')} (${t('c.ad')})`} type="date" value={date || (data?.date ?? todayKey(prefs.timezone))} onChange={(e) => setDate(e.target.value)} hint={date ? formatDualDate(date, prefs) : undefined} />
        <TextField label={t('c.search')} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('emp.searchPlaceholder')} />
      </div>
      {error ? (
        <ErrorAlert error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('c.employee')}</th>
                <th>{t('c.branch')}</th>
                <th>{t('live.status')}</th>
                <th>{t('live.firstIn')}</th>
                <th>{t('live.lastOut')}</th>
                <th>{t('live.worked')}</th>
                <th>{t('att.verification')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-muted">
                    {t('emp.notFound')}
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.employeeId}>
                    <td>
                      <span className="font-medium">{r.fullName}</span>
                      <span className="block text-xs text-muted">
                        {r.employeeCode}
                        {r.designation ? ` · ${r.designation}` : ''}
                      </span>
                    </td>
                    <td>{r.branchName ?? '—'}</td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {r.status === 'absent' ? <span className="text-sm text-muted">{t('ov.absent')}</span> : <DayStatusBadge status={r.status} />}
                        {r.notCheckedOut && <span className="text-xs text-success">● {t('live.working')}</span>}
                      </div>
                      {r.lateMinutes > 0 && <span className="block text-xs text-warning">{t('ov.lateBy', { time: formatMinutes(r.lateMinutes, locale) })}</span>}
                    </td>
                    <td className="tabular-nums">{formatClock(r.firstIn, prefs)}</td>
                    <td className="tabular-nums">{formatClock(r.lastOut, prefs)}</td>
                    <td className="tabular-nums">{r.workedMinutes ? formatMinutes(r.workedMinutes, locale) : '—'}</td>
                    <td>{r.lastEvent ? <span title={label('att.type.', r.lastEvent.type)}><VerificationBadge status={r.lastEvent.verificationStatus} /></span> : '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function LivePage() {
  return (
    <RequirePerm perm="attendance.read">
      <Suspense>
        <Live />
      </Suspense>
    </RequirePerm>
  );
}
