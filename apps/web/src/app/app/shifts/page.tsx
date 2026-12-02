'use client';

import { useState } from 'react';
import { WEEKDAYS_SHORT_EN, WEEKDAYS_SHORT_NE } from '@samay/core';
import { RequirePerm } from '@/components/Guard';
import { useLabel } from '@/components/labels';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, Dialog, ErrorAlert, Loading, PageHeader, SelectField, Tabs, TextField, cx } from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';
import { SHIFT_KINDS } from '@/lib/constants';
import { formatDateTime, formatHmLocal, formatMinutes, formatNumber, hmToMinutes } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import type { Policy, Shift } from '@/lib/types';

// ------------------------------------------------------------------ shifts
function ShiftDialog({ shift, open, onClose, onSaved }: { shift: Shift | null; open: boolean; onClose: () => void; onSaved: () => void }) {
  const { t, locale } = usePrefs();
  const label = useLabel();
  const [name, setName] = useState(shift?.name ?? '');
  const [kind, setKind] = useState<Shift['kind']>(shift?.kind ?? 'fixed');
  const [segments, setSegments] = useState(shift?.segments.length ? shift.segments : [{ start: '10:00', end: '17:00' }]);
  const [workdays, setWorkdays] = useState<number[]>(shift?.workdays ?? [0, 1, 2, 3, 4, 5]);
  const [required, setRequired] = useState(String(shift?.requiredMinutes ?? 480));
  const [earliest, setEarliest] = useState(shift?.flexWindow?.earliest ?? '');
  const [latest, setLatest] = useState(shift?.flexWindow?.latest ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const days = locale === 'ne' ? WEEKDAYS_SHORT_NE : WEEKDAYS_SHORT_EN;

  async function save() {
    setBusy(true);
    setError(null);
    const body = {
      name: name.trim(),
      kind,
      segments: kind === 'flexible' ? [] : segments,
      workdays: [...workdays].sort(),
      requiredMinutes: kind === 'flexible' || kind === 'part_time' ? Number(required) || null : null,
      flexWindow: kind === 'flexible' && earliest && latest ? { earliest, latest } : null,
    };
    try {
      if (shift) await api.put(`/v1/shifts/${shift.id}`, body);
      else await api.post('/v1/shifts', body);
      onSaved();
      onClose();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={shift ? `${t('c.edit')}: ${shift.name}` : t('sh.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} onClick={save} disabled={!name.trim() || !workdays.length}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <TextField label={t('c.name')} value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
        <SelectField label={t('sh.kind')} value={kind} onChange={(e) => setKind(e.target.value as Shift['kind'])}>
          {SHIFT_KINDS.map((k) => (
            <option key={k} value={k}>
              {label('sh.kind.', k)}
            </option>
          ))}
        </SelectField>
        {kind !== 'flexible' && (
          <fieldset>
            <legend className="field-label">{t('sh.segments')}</legend>
            <div className="space-y-2">
              {segments.map((s, i) => {
                const a = hmToMinutes(s.start);
                const b = hmToMinutes(s.end);
                return (
                  <div key={i} className="flex flex-wrap items-end gap-2">
                    <TextField label={t('sh.start')} type="time" value={s.start} onChange={(e) => setSegments((all) => all.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
                    <TextField label={t('sh.end')} type="time" value={s.end} onChange={(e) => setSegments((all) => all.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} />
                    {a !== null && b !== null && b <= a && <span className="pb-3 text-sm text-info">{t('sh.overnight')}</span>}
                    {segments.length > 1 && (
                      <Button type="button" size="sm" variant="ghost" className="mb-1 text-danger" onClick={() => setSegments((all) => all.filter((_, j) => j !== i))}>
                        {t('c.remove')}
                      </Button>
                    )}
                  </div>
                );
              })}
              {segments.length < 4 && (
                <Button type="button" size="sm" variant="secondary" onClick={() => setSegments((all) => [...all, { start: '14:00', end: '18:00' }])}>
                  + {t('sh.addSegment')}
                </Button>
              )}
            </div>
          </fieldset>
        )}
        {(kind === 'flexible' || kind === 'part_time') && <TextField label={t('sh.required')} type="number" min={30} max={1440} value={required} onChange={(e) => setRequired(e.target.value)} hint={formatMinutes(Number(required) || 0, locale)} />}
        {kind === 'flexible' && (
          <div className="grid grid-cols-2 gap-3">
            <TextField label={t('sh.flexEarliest')} type="time" value={earliest} onChange={(e) => setEarliest(e.target.value)} optional />
            <TextField label={t('sh.flexLatest')} type="time" value={latest} onChange={(e) => setLatest(e.target.value)} optional />
          </div>
        )}
        <fieldset>
          <legend className="field-label">{t('sh.workdays')}</legend>
          <div className="flex flex-wrap gap-2">
            {days.map((d, i) => {
              const on = workdays.includes(i);
              return (
                <label key={i} className={cx('flex min-h-[44px] min-w-[52px] cursor-pointer items-center justify-center gap-1 rounded-md border px-2', on ? 'border-primary bg-brand-50 font-semibold text-brand-700' : 'border-line')}>
                  <input type="checkbox" className="sr-only" checked={on} onChange={() => setWorkdays((w) => (on ? w.filter((x) => x !== i) : [...w, i]))} />
                  {d}
                </label>
              );
            })}
          </div>
        </fieldset>
        {error ? <ErrorAlert error={error} /> : null}
      </div>
    </Dialog>
  );
}

function ShiftsTab() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const label = useLabel();
  const { data, error, reload } = useApi<{ shifts: Shift[] }>('/v1/shifts');
  const [edit, setEdit] = useState<Shift | 'new' | null>(null);
  const [del, setDel] = useState<Shift | null>(null);
  const days = locale === 'ne' ? WEEKDAYS_SHORT_NE : WEEKDAYS_SHORT_EN;
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setEdit('new')}>{t('sh.add')}</Button>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {data.shifts.map((s) => (
          <Card
            key={s.id}
            title={s.name}
            actions={
              <>
                <Button size="sm" variant="secondary" onClick={() => setEdit(s)}>
                  {t('c.edit')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDel(s)}>
                  {t('c.archive')}
                </Button>
              </>
            }
          >
            <Badge tone="brand">{label('sh.kind.', s.kind)}</Badge>
            <p className="mt-2 font-medium">
              {s.kind === 'flexible' ? formatMinutes(s.requiredMinutes ?? 0, locale) : s.segments.map((g) => `${formatHmLocal(g.start, prefs)} – ${formatHmLocal(g.end, prefs)}`).join(', ')}
            </p>
            <p className="mt-1 text-sm text-muted">{s.workdays.map((d) => days[d]).join(' · ')}</p>
            <p className="mt-1 text-sm text-muted">{t('br.employees', { count: formatNumber(s.employeeCount ?? 0, locale, 0) })}</p>
          </Card>
        ))}
      </div>
      {edit && <ShiftDialog key={edit === 'new' ? 'new' : edit.id} shift={edit === 'new' ? null : edit} open onClose={() => setEdit(null)} onSaved={() => void reload()} />}
      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        title={t('c.archive')}
        body={t('sh.deleteConfirm')}
        confirmLabel={t('c.archive')}
        tone="danger"
        onConfirm={async () => {
          await api.del(`/v1/shifts/${del!.id}`);
          await reload();
        }}
      />
    </>
  );
}

// ------------------------------------------------------------------ policies
const NUM_RULES = [
  ['graceMinutes', 'pol.grace'],
  ['earlyLeaveGraceMinutes', 'pol.earlyGrace'],
  ['halfDayMinMinutes', 'pol.halfDay'],
  ['fullDayMinMinutes', 'pol.fullDay'],
  ['paidBreakMinutes', 'pol.paidBreak'],
  ['autoBreakDeductMinutes', 'pol.autoBreak'],
  ['overtimeThresholdMinutes', 'pol.overtimeThreshold'],
] as const;
const NUM_VERIFY = [
  ['maxAccuracyM', 'pol.maxAccuracy'],
  ['maxLocationAgeS', 'pol.maxAge'],
  ['geofenceToleranceM', 'pol.tolerance'],
  ['offlineMaxAgeHours', 'pol.offlineHours'],
  ['reviewRiskThreshold', 'pol.riskThreshold'],
] as const;
const BOOL_VERIFY = [
  ['requireGeofence', 'pol.requireGeofence'],
  ['requireQr', 'pol.requireQr'],
  ['webAttendance', 'pol.web'],
  ['webRequireLocation', 'pol.webLocation'],
  ['offlineAllowed', 'pol.offline'],
  ['deviceRestriction', 'pol.deviceRestriction'],
] as const;
const METHODS = ['gps', 'geofence', 'qr', 'gps_qr', 'web', 'manual', 'biometric'];

function PolicyEditor({ policy, onSaved }: { policy: Policy; onSaved: () => void }) {
  const prefs = usePrefs();
  const { t } = prefs;
  const [rules, setRules] = useState({ ...policy.config.rules });
  const [ver, setVer] = useState({ ...policy.config.verification });
  const [retention, setRetention] = useState(String(policy.config.locationRetentionDays));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const versions = useApi<{ versions: Array<{ version: number; createdAt: string; createdByName: string | null }> }>(showHistory ? `/v1/policies/${policy.id}/versions` : null);

  const num = (v: string) => (v === '' ? 0 : Number(v));
  async function save() {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      if (Number(rules.halfDayMinMinutes) > Number(rules.fullDayMinMinutes)) throw new ApiError(400, 'invalid_policy', t('errors.validation'));
      const r = await api.patch<{ version: number }>(`/v1/policies/${policy.id}`, {
        rules,
        verification: ver,
        locationRetentionDays: Math.max(7, num(retention)),
      });
      setSaved(r.version);
      onSaved();
      if (showHistory) void versions.reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const methods = (ver.allowedMethods as string[]) ?? [];
  return (
    <div className="space-y-5">
      <Alert tone="info">{t('pol.versionsNote')}</Alert>
      <Card title={t('pol.rules')}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {NUM_RULES.map(([k, l]) => (
            <TextField key={k} label={t(l)} type="number" min={0} max={1440} value={String(rules[k] ?? 0)} onChange={(e) => setRules((r) => ({ ...r, [k]: num(e.target.value) }))} />
          ))}
        </div>
        <div className="mt-3 grid gap-1 sm:grid-cols-2">
          <Checkbox label={t('pol.overtime')} checked={!!rules.overtimeEnabled} onChange={(e) => setRules((r) => ({ ...r, overtimeEnabled: e.target.checked }))} />
          <Checkbox label={t('pol.verifiedOnly')} checked={!!rules.verifiedOnly} onChange={(e) => setRules((r) => ({ ...r, verifiedOnly: e.target.checked }))} />
        </div>
      </Card>
      <Card title={t('pol.verification')}>
        <fieldset>
          <legend className="field-label">{t('pol.methods')}</legend>
          <div className="grid gap-1 sm:grid-cols-3">
            {METHODS.map((m) => (
              <Checkbox
                key={m}
                label={m}
                checked={methods.includes(m)}
                onChange={(e) => setVer((v) => ({ ...v, allowedMethods: e.target.checked ? [...methods, m] : methods.filter((x) => x !== m) }))}
              />
            ))}
          </div>
        </fieldset>
        <div className="mt-3 grid gap-1 sm:grid-cols-2">
          {BOOL_VERIFY.map(([k, l]) => (
            <Checkbox key={k} label={t(l)} checked={!!ver[k]} onChange={(e) => setVer((v) => ({ ...v, [k]: e.target.checked }))} />
          ))}
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {NUM_VERIFY.map(([k, l]) => (
            <TextField key={k} label={t(l)} type="number" min={0} value={String(ver[k] ?? 0)} onChange={(e) => setVer((v) => ({ ...v, [k]: num(e.target.value) }))} />
          ))}
          <SelectField label={t('pol.uncertain')} value={String(ver.uncertainAction)} onChange={(e) => setVer((v) => ({ ...v, uncertainAction: e.target.value }))}>
            {(['review', 'reject', 'accept'] as const).map((a) => (
              <option key={a} value={a}>
                {t(`pol.action.${a}`)}
              </option>
            ))}
          </SelectField>
          <SelectField label={t('pol.outside')} value={String(ver.outsideAction)} onChange={(e) => setVer((v) => ({ ...v, outsideAction: e.target.value }))}>
            {(['reject', 'review'] as const).map((a) => (
              <option key={a} value={a}>
                {t(`pol.action.${a}`)}
              </option>
            ))}
          </SelectField>
          <TextField label={t('pol.retention')} type="number" min={7} max={3650} value={retention} onChange={(e) => setRetention(e.target.value)} />
        </div>
      </Card>
      {error ? <ErrorAlert error={error} /> : null}
      {saved !== null && <Alert tone="success">{t('pol.savedVersion', { v: saved })}</Alert>}
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="secondary" onClick={() => setShowHistory((s) => !s)} aria-expanded={showHistory}>
          {t('pol.history')}
        </Button>
        <Button loading={busy} onClick={save}>
          {t('common.save')}
        </Button>
      </div>
      {showHistory && (
        <Card title={t('pol.history')}>
          {!versions.data ? (
            <Loading />
          ) : (
            <ol className="space-y-2 text-sm">
              {versions.data.versions.map((v) => (
                <li key={v.version} className="flex flex-wrap justify-between gap-2">
                  <span className="font-semibold">{t('pol.version', { v: v.version })}</span>
                  <span className="text-muted">
                    {formatDateTime(v.createdAt, prefs)}
                    {v.createdByName ? ` · ${t('pol.changedBy', { name: v.createdByName })}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      )}
    </div>
  );
}

function PoliciesTab() {
  const { t } = usePrefs();
  const { data, error, reload } = useApi<{ policies: Policy[] }>('/v1/policies');
  const [selected, setSelected] = useState<string>('');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const current = data.policies.find((p) => p.id === selected) ?? data.policies[0];

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<{ id: string }>('/v1/policies', { name: newName.trim() });
      setNewName('');
      await reload();
      setSelected(r.id);
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="mb-5 grid gap-3 sm:grid-cols-2">
        <SelectField label={t('pol.title')} value={current?.id ?? ''} onChange={(e) => setSelected(e.target.value)}>
          {data.policies.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.isDefault ? ` (${t('pol.default')})` : ''} — {t('pol.version', { v: p.currentVersion })}
            </option>
          ))}
        </SelectField>
        <form onSubmit={create} className="flex items-end gap-2">
          <TextField label={`${t('c.create')}: ${t('c.name')}`} value={newName} onChange={(e) => setNewName(e.target.value)} required maxLength={80} className="flex-1" />
          <Button type="submit" variant="secondary" loading={busy}>
            {t('c.add')}
          </Button>
        </form>
      </div>
      {err ? <ErrorAlert error={err} /> : null}
      {current && <PolicyEditor key={current.id} policy={current} onSaved={() => void reload()} />}
    </>
  );
}

function ShiftsPolicies() {
  const { t } = usePrefs();
  const [tab, setTab] = useState<'shifts' | 'policies'>('shifts');
  return (
    <>
      <PageHeader title={t('sh.title')} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'shifts', label: t('sh.shifts') },
          { value: 'policies', label: t('pol.title') },
        ]}
      />
      {tab === 'shifts' ? <ShiftsTab /> : <PoliciesTab />}
    </>
  );
}

export default function ShiftsPage() {
  return (
    <RequirePerm perm="shifts.manage">
      <ShiftsPolicies />
    </RequirePerm>
  );
}
