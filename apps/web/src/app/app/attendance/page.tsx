'use client';

import { useState } from 'react';
import { DateField } from '@/components/DateField';
import { EmployeePicker } from '@/components/EmployeePicker';
import { RequirePerm } from '@/components/Guard';
import { useLabel, VerificationBadge } from '@/components/labels';
import { Alert, Badge, Button, Checkbox, ConfirmDialog, EmptyState, ErrorAlert, Loading, PageHeader, SelectField, Tabs, TextAreaField } from '@/components/ui';
import { api, qs, useApi } from '@/lib/api';
import { VERIFICATION_STATUSES } from '@/lib/constants';
import { formatDateTime, formatDistance, formatNumber, todayKey } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import type { AttendanceEvent, Branch } from '@/lib/types';
import { addDaysToKey } from '@samay/core';

function EventRow({ e, actions }: { e: AttendanceEvent; actions?: React.ReactNode }) {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const label = useLabel();
  return (
    <tr>
      <td>
        <span className="font-medium">{e.fullName}</span>
        <span className="block text-xs text-muted">{e.employeeCode}</span>
      </td>
      <td className="whitespace-nowrap">{formatDateTime(e.occurredAt, prefs)}</td>
      <td>
        {label('att.type.', e.type)}
        <span className="block text-xs text-muted">
          {e.method}
          {e.isOffline ? ` · ${t('att.offline')}` : ''}
        </span>
      </td>
      <td>
        {e.geofenceResult ? label('att.geo.', e.geofenceResult) : '—'}
        {e.distanceM !== undefined && e.distanceM !== null && <span className="block text-xs text-muted">{formatDistance(e.distanceM, locale)}</span>}
      </td>
      <td>
        {/* Coordinates are only present when the viewer may see precise location. */}
        {e.lat !== undefined && e.lat !== null && e.lng !== undefined && e.lng !== null ? (
          <a className="link font-mono text-xs" href={`https://www.openstreetmap.org/?mlat=${e.lat}&mlon=${e.lng}#map=18/${e.lat}/${e.lng}`} target="_blank" rel="noopener noreferrer">
            {Number(e.lat).toFixed(5)}, {Number(e.lng).toFixed(5)}
          </a>
        ) : (
          '—'
        )}
        {e.accuracyM !== undefined && e.accuracyM !== null && <span className="block text-xs text-muted">{t('att.accuracy', { m: formatNumber(Math.round(e.accuracyM), locale, 0) })}</span>}
      </td>
      <td>
        {(e.riskFlags ?? []).length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {(e.riskFlags ?? []).map((f) => (
              <Badge key={f} tone="warning">
                {label('risk.', f)}
              </Badge>
            ))}
          </div>
        ) : (
          '—'
        )}
        {e.riskScore ? <span className="block text-xs text-muted">{t('att.risk')}: {formatNumber(e.riskScore, locale, 0)}</span> : null}
      </td>
      <td>
        <VerificationBadge status={e.verificationStatus} />
        {e.note && <span className="block max-w-[14rem] text-xs text-muted">{e.note}</span>}
        {e.reviewNote && <span className="block max-w-[14rem] text-xs text-muted">{e.reviewNote}</span>}
      </td>
      {actions !== undefined && <td className="whitespace-nowrap">{actions}</td>}
    </tr>
  );
}

function Head({ withActions }: { withActions?: boolean }) {
  const { t } = usePrefs();
  return (
    <thead>
      <tr>
        <th>{t('c.employee')}</th>
        <th>{t('att.recordedAt')}</th>
        <th>{t('att.event')}</th>
        <th>{t('att.geofence')}</th>
        <th>{t('att.location')}</th>
        <th>{t('att.flags')}</th>
        <th>{t('att.verification')}</th>
        {withActions && <th>{t('c.actions')}</th>}
      </tr>
    </thead>
  );
}

function ReviewQueue() {
  const { t } = usePrefs();
  const { data, error, reload } = useApi<{ events: AttendanceEvent[] }>('/v1/attendance/review-queue');
  const [reject, setReject] = useState<AttendanceEvent | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  async function approve(e: AttendanceEvent) {
    setBusy(e.id);
    setErr(null);
    try {
      await api.post(`/v1/attendance/events/${e.id}/review`, { decision: 'approve' });
      await reload();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(null);
    }
  }
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (data.events.length === 0) return <EmptyState>{t('att.reviewEmpty')}</EmptyState>;
  return (
    <>
      {err ? (
        <div className="mb-3">
          <ErrorAlert error={err} />
        </div>
      ) : null}
      <div className="table-wrap">
        <table className="table">
          <Head withActions />
          <tbody>
            {data.events.map((e) => (
              <EventRow
                key={e.id}
                e={e}
                actions={
                  <div className="flex gap-2">
                    <Button size="sm" variant="success" loading={busy === e.id} onClick={() => approve(e)}>
                      {t('att.approve')}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setReject(e)}>
                      {t('att.reject')}
                    </Button>
                  </div>
                }
              />
            ))}
          </tbody>
        </table>
      </div>
      <ConfirmDialog
        open={!!reject}
        onClose={() => setReject(null)}
        title={t('att.reject')}
        body={reject ? `${reject.fullName}` : undefined}
        reasonLabel={t('att.rejectReason')}
        reasonRequired
        confirmLabel={t('att.reject')}
        tone="danger"
        onConfirm={async (note) => {
          await api.post(`/v1/attendance/events/${reject!.id}/review`, { decision: 'reject', note });
          await reload();
        }}
      />
    </>
  );
}

function Events() {
  const prefs = usePrefs();
  const { t } = prefs;
  const label = useLabel();
  const today = todayKey(prefs.timezone);
  const [from, setFrom] = useState(addDaysToKey(today, -6));
  const [to, setTo] = useState(today);
  const [branchId, setBranchId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [status, setStatus] = useState('');
  const [flagged, setFlagged] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 50;
  const valid = from && to && from <= to;
  const { data, error, reload } = useApi<{ events: AttendanceEvent[] }>(valid ? `/v1/attendance/events${qs({ from, to, branchId, employeeId, status, flagged: flagged || undefined, page, pageSize })}` : null);
  const branches = useApi<{ branches: Branch[] }>('/v1/branches');
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <DateField label={t('c.from')} value={from} onChange={(v) => { setFrom(v); setPage(1); }} required />
        <DateField label={t('c.to')} value={to} onChange={(v) => { setTo(v); setPage(1); }} required />
        <SelectField label={t('c.branch')} value={branchId} onChange={(e) => { setBranchId(e.target.value); setPage(1); }}>
          <option value="">{t('c.all')}</option>
          {branches.data?.branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </SelectField>
        <EmployeePicker label={t('c.employee')} value={employeeId} onChange={(id) => { setEmployeeId(id); setPage(1); }} allowAll />
        <SelectField label={t('att.verification')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">{t('c.all')}</option>
          {VERIFICATION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {label('verification.', s)}
            </option>
          ))}
        </SelectField>
        <div className="flex items-end">
          <Checkbox label={t('att.flaggedOnly')} checked={flagged} onChange={(e) => { setFlagged(e.target.checked); setPage(1); }} />
        </div>
      </div>
      {error ? (
        <ErrorAlert error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : data.events.length === 0 ? (
        <EmptyState>{t('att.noEvents')}</EmptyState>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <Head />
              <tbody>
                {data.events.map((e) => (
                  <EventRow key={e.id} e={e} />
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex justify-between">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              ← {t('c.previous')}
            </Button>
            <Button variant="secondary" size="sm" disabled={data.events.length < pageSize} onClick={() => setPage(page + 1)}>
              {t('c.nextPage')} →
            </Button>
          </div>
        </>
      )}
    </>
  );
}

function Manual() {
  const { t } = usePrefs();
  const label = useLabel();
  const [employeeId, setEmployeeId] = useState('');
  const [type, setType] = useState('check_in');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setOk(false);
    try {
      await api.post('/v1/attendance/manual', { employeeId, clientEventId: crypto.randomUUID(), type, note: note.trim() });
      setOk(true);
      setNote('');
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="card max-w-xl space-y-4 p-5">
      <Alert tone="info">{t('att.manualHelp')}</Alert>
      <EmployeePicker label={t('c.employee')} value={employeeId} onChange={(id) => setEmployeeId(id)} required />
      <SelectField label={t('att.event')} value={type} onChange={(e) => setType(e.target.value)}>
        {['check_in', 'check_out', 'break_start', 'break_end'].map((x) => (
          <option key={x} value={x}>
            {label('att.type.', x)}
          </option>
        ))}
      </SelectField>
      <TextAreaField label={t('c.reason')} value={note} onChange={(e) => setNote(e.target.value)} required minLength={3} maxLength={500} rows={3} />
      {err ? <ErrorAlert error={err} /> : null}
      {ok && <Alert tone="success">{t('att.manualSaved')}</Alert>}
      <Button type="submit" loading={busy} disabled={!employeeId || note.trim().length < 3}>
        {t('common.submit')}
      </Button>
    </form>
  );
}

function AttendanceAdmin() {
  const { t } = usePrefs();
  const { can } = useSession();
  const tabs = [
    ...(can('attendance.review') ? [{ value: 'review' as const, label: t('att.review') }] : []),
    ...(can('attendance.read') ? [{ value: 'events' as const, label: t('att.events') }] : []),
    ...(can('attendance.manual') ? [{ value: 'manual' as const, label: t('att.manual') }] : []),
  ];
  const [tab, setTab] = useState(tabs[0]?.value ?? 'events');
  return (
    <>
      <PageHeader title={t('att.title')} />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'review' && <ReviewQueue />}
      {tab === 'events' && <Events />}
      {tab === 'manual' && <Manual />}
    </>
  );
}

export default function AttendancePage() {
  return (
    <RequirePerm perm={['attendance.read', 'attendance.review', 'attendance.manual']}>
      <AttendanceAdmin />
    </RequirePerm>
  );
}
