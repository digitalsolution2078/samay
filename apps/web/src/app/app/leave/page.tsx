'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { dateKeyToBs, eachDateKey, parseDateKey, weekdayOfAd, WEEKDAYS_SHORT_EN, WEEKDAYS_SHORT_NE } from '@samay/core';
import { DecisionDialog } from '@/components/DecisionDialog';
import { EmployeePicker } from '@/components/EmployeePicker';
import { RequirePerm } from '@/components/Guard';
import { RequestStatusBadge, useLabel } from '@/components/labels';
import { currentMonth, monthRange, MonthNav, type MonthValue } from '@/components/MonthPicker';
import { Alert, Badge, Button, Card, Checkbox, Dialog, EmptyState, ErrorAlert, Loading, PageHeader, SelectField, Tabs, TextAreaField, TextField, cx } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { formatDualDate, formatNumber, todayKey } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import type { LeaveBalance, LeaveRequest, LeaveType } from '@/lib/types';
import { BalanceTable } from '@/components/BalanceTable';

// ------------------------------------------------------------------ requests
function Requests() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const label = useLabel();
  const { can } = useSession();
  const [status, setStatus] = useState('pending');
  const { data, error, reload } = useApi<{ requests: LeaveRequest[] }>(`/v1/leave/requests?status=${status}`);
  const [deciding, setDeciding] = useState<LeaveRequest | null>(null);
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  return (
    <>
      <div className="mb-4 max-w-xs">
        <SelectField label={t('c.status')} value={status} onChange={(e) => setStatus(e.target.value)}>
          {['pending', 'approved', 'rejected', 'cancelled', 'all'].map((s) => (
            <option key={s} value={s}>
              {s === 'all' ? t('c.all') : label('leave.status.', s)}
            </option>
          ))}
        </SelectField>
      </div>
      {!data ? (
        <Loading />
      ) : data.requests.length === 0 ? (
        <EmptyState>{t('lv.empty')}</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('c.employee')}</th>
                <th>{t('leave.type')}</th>
                <th>{t('c.from')}</th>
                <th>{t('c.to')}</th>
                <th className="text-right">{t('lv.days')}</th>
                <th>{t('c.reason')}</th>
                <th>{t('c.status')}</th>
                <th>{t('c.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {data.requests.map((r) => (
                <tr key={r.id}>
                  <td>
                    <span className="font-medium">{r.fullName}</span>
                    <span className="block text-xs text-muted">{r.employeeCode}</span>
                  </td>
                  <td>{locale === 'ne' ? (r.leaveTypeNameNe ?? r.leaveTypeName) : r.leaveTypeName}</td>
                  <td className="whitespace-nowrap">
                    {formatDualDate(r.startDate, prefs)}
                    {r.startHalf && <span className="block text-xs text-muted">{t('leave.halfDay')}</span>}
                  </td>
                  <td className="whitespace-nowrap">
                    {formatDualDate(r.endDate, prefs)}
                    {r.endHalf && <span className="block text-xs text-muted">{t('leave.halfDay')}</span>}
                  </td>
                  <td className="text-right tabular-nums">{formatNumber(r.days, locale)}</td>
                  <td className="max-w-[16rem]">{r.reason}</td>
                  <td>
                    <RequestStatusBadge status={r.status} />
                    {r.status === 'pending' && r.approvalLevels > 1 && <span className="block text-xs text-muted">{t('lv.level', { n: r.currentLevel })} / {formatNumber(r.approvalLevels, locale, 0)}</span>}
                  </td>
                  <td>
                    {r.status === 'pending' && can('leave.approve') && (
                      <Button size="sm" onClick={() => setDeciding(r)}>
                        {t('common.approve')} / {t('common.reject')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <DecisionDialog
        open={!!deciding}
        onClose={() => setDeciding(null)}
        title={deciding ? `${deciding.fullName} — ${formatNumber(deciding.days, locale)} ${t('c.days')}` : ''}
        summary={deciding && <p className="text-sm text-muted">{deciding.reason}</p>}
        onDecide={async (approve, note) => {
          await api.post(`/v1/leave/requests/${deciding!.id}/decide`, { approve, note: note || undefined });
          await reload();
        }}
      />
    </>
  );
}

// ------------------------------------------------------------------ team calendar
function TeamCalendar() {
  const prefs = usePrefs();
  const { t, locale, calendar } = prefs;
  const [month, setMonth] = useState<MonthValue>(() => currentMonth(calendar, todayKey(prefs.timezone)));
  const range = monthRange(month);
  const { data, error, reload } = useApi<{ entries: Array<{ id: string; fullName: string; startDate: string; endDate: string; status: string; leaveTypeName: string; color: string | null }> }>(`/v1/leave/calendar?from=${range.start}&to=${range.end}`);
  const days = eachDateKey(range.start, range.end);
  const lead = weekdayOfAd(parseDateKey(range.start));
  const wd = locale === 'ne' ? WEEKDAYS_SHORT_NE : WEEKDAYS_SHORT_EN;
  const today = todayKey(prefs.timezone);
  const dayNum = (k: string) => (month.cal === 'BS' ? dateKeyToBs(k).day : Number(k.slice(8, 10)));
  const otherNum = (k: string) => (month.cal === 'BS' ? Number(k.slice(8, 10)) : dateKeyToBs(k).day);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <MonthNav value={month} onChange={setMonth} />
        <div className="flex gap-2">
          <Button size="sm" variant={month.cal === 'BS' ? 'primary' : 'secondary'} onClick={() => setMonth(currentMonth('BS', today))}>
            {t('c.bs')}
          </Button>
          <Button size="sm" variant={month.cal === 'AD' ? 'primary' : 'secondary'} onClick={() => setMonth(currentMonth('AD', today))}>
            {t('c.ad')}
          </Button>
        </div>
      </div>
      {error ? (
        <ErrorAlert error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="grid grid-cols-7 gap-1 text-sm" role="grid">
            {wd.map((d) => (
              <div key={d} className="py-1 text-center text-xs font-semibold text-muted" role="columnheader">
                {d}
              </div>
            ))}
            {Array.from({ length: lead }).map((_, i) => (
              <div key={`l${i}`} />
            ))}
            {days.map((k) => {
              const on = data.entries.filter((e) => e.startDate <= k && e.endDate >= k);
              return (
                <div key={k} role="gridcell" className={cx('min-h-[84px] rounded-md border p-1', k === today ? 'border-primary' : 'border-line', 'bg-surface')}>
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold">{formatNumber(dayNum(k), locale, 0)}</span>
                    <span className="text-muted">{formatNumber(otherNum(k), locale, 0)}</span>
                  </div>
                  <ul className="mt-1 space-y-0.5">
                    {on.slice(0, 3).map((e) => (
                      <li key={e.id} className={cx('truncate rounded px-1 text-[11px] leading-5', e.status === 'approved' ? 'bg-info-bg text-info' : 'bg-warning-bg text-warning')} title={`${e.fullName} · ${e.leaveTypeName}`}>
                        {e.fullName}
                      </li>
                    ))}
                    {on.length > 3 && <li className="text-[11px] text-muted">+{formatNumber(on.length - 3, locale, 0)}</li>}
                  </ul>
                </div>
              );
            })}
          </div>
          {data.entries.length === 0 && <p className="mt-3 text-center text-muted">{t('lv.calendarEmpty')}</p>}
          <div className="mt-3 flex gap-3 text-xs">
            <Badge tone="info">{t('leave.status.approved')}</Badge>
            <Badge tone="warning">{t('leave.status.pending')}</Badge>
          </div>
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ leave types
function TypeDialog({ type, open, onClose, onSaved }: { type: LeaveType | null; open: boolean; onClose: () => void; onSaved: () => void }) {
  const { t } = usePrefs();
  const label = useLabel();
  const [f, setF] = useState({
    code: type?.code ?? '',
    name: type?.name ?? '',
    nameNe: type?.nameNe ?? '',
    paid: type?.paid ?? true,
    annualDays: String(type?.annualDays ?? 0),
    accrual: type?.accrual ?? 'upfront',
    carryForwardMax: type?.carryForwardMax === null || type?.carryForwardMax === undefined ? '' : String(type.carryForwardMax),
    allowHalfDay: type?.allowHalfDay ?? true,
    allowNegative: type?.allowNegative ?? false,
    countNonWorkingDays: type?.countNonWorkingDays ?? false,
    documentRequiredAfterDays: type?.documentRequiredAfterDays === null || type?.documentRequiredAfterDays === undefined ? '' : String(type.documentRequiredAfterDays),
    approvalLevels: String(type?.approvalLevels ?? 1),
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  async function save() {
    setBusy(true);
    setErr(null);
    const body = {
      name: f.name.trim(),
      nameNe: f.nameNe.trim() || null,
      paid: f.paid,
      annualDays: Number(f.annualDays) || 0,
      accrual: f.accrual,
      carryForwardMax: f.carryForwardMax === '' ? null : Number(f.carryForwardMax),
      allowHalfDay: f.allowHalfDay,
      allowNegative: f.allowNegative,
      countNonWorkingDays: f.countNonWorkingDays,
      documentRequiredAfterDays: f.documentRequiredAfterDays === '' ? null : Number(f.documentRequiredAfterDays),
      approvalLevels: Number(f.approvalLevels) || 1,
    };
    try {
      if (type) await api.patch(`/v1/leave/types/${type.id}`, body);
      else await api.post('/v1/leave/types', { ...body, code: f.code.trim().toLowerCase() });
      onSaved();
      onClose();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={type ? `${t('c.edit')}: ${type.name}` : t('lv.addType')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} onClick={save} disabled={!f.name.trim() || (!type && !/^[a-z0-9_]{2,30}$/.test(f.code.trim().toLowerCase()))}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!type && <TextField label={t('c.code')} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} pattern="[a-z0-9_]{2,30}" hint="a–z, 0–9, _" required />}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={t('c.name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={80} />
          <TextField label={t('c.nameNe')} value={f.nameNe} onChange={(e) => setF({ ...f, nameNe: e.target.value })} maxLength={80} optional />
          <TextField label={t('lv.annualDays')} type="number" min={0} max={366} step="0.5" value={f.annualDays} onChange={(e) => setF({ ...f, annualDays: e.target.value })} />
          <SelectField label={t('lv.accrual')} value={f.accrual} onChange={(e) => setF({ ...f, accrual: e.target.value as LeaveType['accrual'] })}>
            {(['upfront', 'monthly', 'none'] as const).map((a) => (
              <option key={a} value={a}>
                {label('lv.accrual.', a)}
              </option>
            ))}
          </SelectField>
          <TextField label={t('lv.carry')} type="number" min={0} max={366} value={f.carryForwardMax} onChange={(e) => setF({ ...f, carryForwardMax: e.target.value })} optional />
          <TextField label={t('lv.docAfter')} type="number" min={0} max={366} value={f.documentRequiredAfterDays} onChange={(e) => setF({ ...f, documentRequiredAfterDays: e.target.value })} optional />
          <SelectField label={t('lv.levels')} value={f.approvalLevels} onChange={(e) => setF({ ...f, approvalLevels: e.target.value })}>
            {['1', '2', '3'].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="grid sm:grid-cols-2">
          <Checkbox label={t('lv.paid')} checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} />
          <Checkbox label={t('lv.halfDayAllowed')} checked={f.allowHalfDay} onChange={(e) => setF({ ...f, allowHalfDay: e.target.checked })} />
          <Checkbox label={t('lv.negative')} checked={f.allowNegative} onChange={(e) => setF({ ...f, allowNegative: e.target.checked })} />
          <Checkbox label={t('lv.countNonWorking')} checked={f.countNonWorkingDays} onChange={(e) => setF({ ...f, countNonWorkingDays: e.target.checked })} />
        </div>
        {err ? <ErrorAlert error={err} /> : null}
      </div>
    </Dialog>
  );
}

function Types() {
  const { t, locale } = usePrefs();
  const label = useLabel();
  const { data, error, reload } = useApi<{ types: LeaveType[] }>('/v1/leave/types');
  const [edit, setEdit] = useState<LeaveType | 'new' | null>(null);
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <div className="mb-4">
        <Alert tone="warning">{t('lv.entitlementNotice')}</Alert>
      </div>
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setEdit('new')}>{t('lv.addType')}</Button>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{t('c.name')}</th>
              <th className="text-right">{t('lv.annualDays')}</th>
              <th>{t('lv.accrual')}</th>
              <th>{t('lv.paid')}</th>
              <th>{t('lv.levels')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.types.map((ty) => (
              <tr key={ty.id}>
                <td>
                  <span className="font-medium">{locale === 'ne' ? (ty.nameNe ?? ty.name) : ty.name}</span>
                  <span className="block font-mono text-xs text-muted">{ty.code}</span>
                </td>
                <td className={cx('text-right tabular-nums', ty.annualDays === 0 && ty.accrual !== 'none' && 'font-semibold text-warning')}>{formatNumber(ty.annualDays, locale)}</td>
                <td>{label('lv.accrual.', ty.accrual)}</td>
                <td>{ty.paid ? t('c.yes') : t('c.no')}</td>
                <td>{formatNumber(ty.approvalLevels, locale, 0)}</td>
                <td className="text-right">
                  <Button size="sm" variant="secondary" onClick={() => setEdit(ty)}>
                    {t('c.edit')}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <TypeDialog key={edit === 'new' ? 'new' : edit.id} type={edit === 'new' ? null : edit} open onClose={() => setEdit(null)} onSaved={() => void reload()} />}
    </>
  );
}

// ------------------------------------------------------------------ balances
function Balances() {
  const { t } = usePrefs();
  const { can } = useSession();
  const [employeeId, setEmployeeId] = useState('');
  const { data, error, reload } = useApi<{ period: { label: string }; balances: LeaveBalance[] }>(employeeId ? `/v1/leave/balances?employeeId=${employeeId}` : null);
  const [adj, setAdj] = useState<LeaveBalance | null>(null);
  const [entitled, setEntitled] = useState('');
  const [carried, setCarried] = useState('');
  const [adjustment, setAdjustment] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  async function save() {
    setBusy(true);
    setErr(null);
    try {
      await api.post('/v1/leave/balances/adjust', {
        employeeId,
        leaveTypeId: adj!.leaveTypeId,
        entitled: entitled === '' ? undefined : Number(entitled),
        carriedForward: carried === '' ? undefined : Number(carried),
        adjustment: adjustment === '' ? undefined : Number(adjustment),
        reason: reason.trim(),
      });
      setAdj(null);
      await reload();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="mb-4 max-w-md">
        <EmployeePicker label={t('c.employee')} value={employeeId} onChange={(id) => setEmployeeId(id)} />
      </div>
      {employeeId &&
        (error ? (
          <ErrorAlert error={error} onRetry={reload} />
        ) : !data ? (
          <Loading />
        ) : (
          <>
            <p className="mb-2 text-sm text-muted">{t('lv.period', { label: data.period.label })}</p>
            <BalanceTable
              balances={data.balances}
              onAdjust={
                can('leave.manage')
                  ? (b) => {
                      setAdj(b);
                      setEntitled(String(b.annualDays));
                      setCarried(String(b.carriedForward));
                      setAdjustment(String(b.adjustment));
                      setReason('');
                      setErr(null);
                    }
                  : undefined
              }
            />
          </>
        ))}
      <Dialog
        open={!!adj}
        onClose={() => setAdj(null)}
        title={`${t('lv.adjust')}: ${adj?.name ?? ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdj(null)}>
              {t('common.cancel')}
            </Button>
            <Button loading={busy} onClick={save} disabled={reason.trim().length < 3}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <TextField label={t('lv.entitled')} type="number" min={0} max={366} step="0.5" value={entitled} onChange={(e) => setEntitled(e.target.value)} />
          <TextField label={t('lv.carried')} type="number" min={0} max={366} step="0.5" value={carried} onChange={(e) => setCarried(e.target.value)} />
          <TextField label={t('lv.adjustment')} type="number" min={-366} max={366} step="0.5" value={adjustment} onChange={(e) => setAdjustment(e.target.value)} />
          <TextAreaField label={t('c.reason')} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={300} rows={2} />
          {err ? <ErrorAlert error={err} /> : null}
        </div>
      </Dialog>
    </>
  );
}

type LeaveTab = 'requests' | 'calendar' | 'types' | 'balances';

function LeaveAdmin() {
  const { t } = usePrefs();
  const { can } = useSession();
  const initial = useSearchParams().get('tab') as LeaveTab | null;
  const tabs = [
    ...(can('leave.read') ? [{ value: 'requests' as const, label: t('lv.requests') }, { value: 'calendar' as const, label: t('lv.calendar') }] : []),
    ...(can('leave.manage') ? [{ value: 'types' as const, label: t('lv.types') }] : []),
    ...(can(['leave.read', 'leave.manage']) ? [{ value: 'balances' as const, label: t('lv.balances') }] : []),
  ];
  const [tab, setTab] = useState<LeaveTab>(initial && tabs.some((x) => x.value === initial) ? initial : (tabs[0]?.value ?? 'requests'));
  return (
    <>
      <PageHeader title={t('lv.title')} />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'requests' && <Requests />}
      {tab === 'calendar' && <TeamCalendar />}
      {tab === 'types' && <Types />}
      {tab === 'balances' && <Balances />}
    </>
  );
}

export default function LeavePage() {
  return (
    <RequirePerm perm={['leave.read', 'leave.approve', 'leave.manage']}>
      <Suspense>
        <LeaveAdmin />
      </Suspense>
    </RequirePerm>
  );
}
