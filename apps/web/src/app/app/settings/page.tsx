'use client';

import { useState } from 'react';
import { WEEKDAYS_EN, WEEKDAYS_NE } from '@samay/core';
import { useLabel } from '@/components/labels';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, CopyButton, Dialog, EmptyState, ErrorAlert, Loading, PageHeader, QrCode, SelectField, Tabs, TextField, cx } from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';
import { PROVINCES, ROLE_KEYS } from '@/lib/constants';
import { formatDateTime } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import type { Employee } from '@/lib/types';

// ------------------------------------------------------------------ general
function General() {
  const { t, locale } = usePrefs();
  const label = useLabel();
  const { org, reloadOrg, can } = useSession();
  const [f, setF] = useState({
    name: org.name,
    province: org.province ?? '',
    address: org.address ?? '',
    phone: org.phone ?? '',
    email: org.email ?? '',
    panVat: org.panVat ?? '',
    defaultCalendar: org.defaultCalendar,
    weeklyOff: org.weeklyOff,
    leaveYear: (org.settings.leaveYear as string) ?? 'fiscal_bs',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  const days = locale === 'ne' ? WEEKDAYS_NE : WEEKDAYS_EN;
  const editable = can('org.manage');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setOk(false);
    try {
      await api.patch('/v1/org', {
        name: f.name.trim(),
        province: f.province || null,
        address: f.address.trim() || null,
        phone: f.phone.trim() || null,
        email: f.email.trim() || null,
        panVat: f.panVat.trim() || null,
        defaultCalendar: f.defaultCalendar,
        weeklyOff: f.weeklyOff,
        settings: { ...org.settings, leaveYear: f.leaveYear },
      });
      setOk(true);
      await reloadOrg();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="card max-w-3xl space-y-4 p-5">
      <fieldset disabled={!editable} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t('o.orgName')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={2} maxLength={120} />
          <SelectField label={t('o.province')} value={f.province} onChange={(e) => setF({ ...f, province: e.target.value })}>
            <option value="">{t('c.none')}</option>
            {PROVINCES.map((p) => (
              <option key={p.value} value={p.value}>
                {p[locale]}
              </option>
            ))}
          </SelectField>
          <TextField label={t('set.address')} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} maxLength={300} optional />
          <TextField label={t('c.phone')} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={20} optional />
          <TextField label={t('c.email')} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} optional />
          <TextField label={t('set.panVat')} value={f.panVat} onChange={(e) => setF({ ...f, panVat: e.target.value })} maxLength={20} optional />
          <SelectField label={t('set.defaultCalendar')} value={f.defaultCalendar} onChange={(e) => setF({ ...f, defaultCalendar: e.target.value as 'BS' | 'AD' })}>
            <option value="BS">{t('onboarding.calendar.bs')}</option>
            <option value="AD">{t('onboarding.calendar.ad')}</option>
          </SelectField>
          <SelectField label={t('set.leaveYear')} value={f.leaveYear} onChange={(e) => setF({ ...f, leaveYear: e.target.value })}>
            {['fiscal_bs', 'calendar_bs', 'calendar_ad'].map((m) => (
              <option key={m} value={m}>
                {label('set.leaveYear.', m)}
              </option>
            ))}
          </SelectField>
        </div>
        <fieldset>
          <legend className="field-label">{t('o.weeklyOff')}</legend>
          <div className="flex flex-wrap gap-2">
            {days.map((d, i) => {
              const on = f.weeklyOff.includes(i);
              return (
                <label key={i} className={cx('flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border px-3', on ? 'border-primary bg-brand-50 text-brand-700' : 'border-line')}>
                  <input type="checkbox" className="h-4 w-4" checked={on} onChange={() => setF({ ...f, weeklyOff: on ? f.weeklyOff.filter((x) => x !== i) : [...f.weeklyOff, i].slice(-3) })} />
                  {d}
                </label>
              );
            })}
          </div>
          <p className="mt-1 text-sm text-muted">{t('set.weeklyOffHelp')}</p>
        </fieldset>
      </fieldset>
      {err ? <ErrorAlert error={err} /> : null}
      {ok && <Alert tone="success">{t('c.saved')}</Alert>}
      {editable && (
        <Button type="submit" loading={busy}>
          {t('common.save')}
        </Button>
      )}
    </form>
  );
}

// ------------------------------------------------------------------ members
interface JoinRequest {
  id: string;
  message: string | null;
  createdAt: string;
  fullName: string;
  email: string | null;
  phone: string | null;
}
interface Member {
  id: string;
  userId: string;
  status: string;
  employeeId: string | null;
  roleKey: string;
  roleName: string;
  fullName: string;
  email: string | null;
  phone: string | null;
}
interface Invitation {
  id: string;
  email: string | null;
  phone: string | null;
  roleKey: string;
  employeeId: string | null;
  expiresAt: string;
  maxUses: number;
  useCount: number;
  revokedAt: string | null;
  createdAt: string;
}

function ApproveDialog({ req, onClose, onDone }: { req: JoinRequest; onClose: () => void; onDone: () => void }) {
  const { t } = usePrefs();
  const label = useLabel();
  const { can } = useSession();
  const [roleKey, setRoleKey] = useState('employee');
  const [mode, setMode] = useState<'create' | 'link' | 'none'>('create');
  const [code, setCode] = useState('');
  const [designation, setDesignation] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const unlinked = useApi<{ employees: Employee[] }>('/v1/employees?status=active&pageSize=200');
  const [busy, setBusy] = useState<'a' | 'r' | null>(null);
  const [err, setErr] = useState<unknown>(null);
  async function decide(approve: boolean) {
    setBusy(approve ? 'a' : 'r');
    setErr(null);
    try {
      await api.post(`/v1/org/join-requests/${req.id}/decide`, approve ? { approve, roleKey, ...(mode === 'create' ? { createEmployee: { employeeCode: code.trim(), designation: designation.trim() || undefined } } : mode === 'link' ? { employeeId } : {}) } : { approve: false });
      onDone();
      onClose();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(null);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={req.fullName || req.email || req.phone || ''}
      footer={
        <>
          <Button variant="secondary" loading={busy === 'r'} onClick={() => decide(false)}>
            {t('common.reject')}
          </Button>
          <Button variant="success" loading={busy === 'a'} onClick={() => decide(true)} disabled={(mode === 'create' && !code.trim()) || (mode === 'link' && !employeeId)}>
            {t('common.approve')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">{[req.email, req.phone].filter(Boolean).join(' · ')}</p>
        {req.message && <p className="rounded-md bg-surface-alt p-3 text-sm">{req.message}</p>}
        <SelectField label={t('set.approveAs')} value={roleKey} onChange={(e) => setRoleKey(e.target.value)}>
          {ROLE_KEYS.filter((k) => k === 'employee' || can('roles.manage')).map((k) => (
            <option key={k} value={k}>
              {label('set.role.', k)}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('emp.profile')} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
          <option value="create">{t('set.createEmployee')}</option>
          <option value="link">{t('set.linkEmployee')}</option>
          <option value="none">{t('set.noEmployeeProfile')}</option>
        </SelectField>
        {mode === 'create' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label={t('emp.code')} value={code} onChange={(e) => setCode(e.target.value)} required maxLength={30} />
            <TextField label={t('emp.designation')} value={designation} onChange={(e) => setDesignation(e.target.value)} maxLength={100} optional />
          </div>
        )}
        {mode === 'link' && (
          <SelectField label={t('c.employee')} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} required>
            <option value="">{t('c.select')}</option>
            {unlinked.data?.employees
              .filter((e) => !e.hasAccount)
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.fullName} ({e.employeeCode})
                </option>
              ))}
          </SelectField>
        )}
        {err ? <ErrorAlert error={err} /> : null}
      </div>
    </Dialog>
  );
}

function NewInviteDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const prefs = usePrefs();
  const { t } = prefs;
  const label = useLabel();
  const { can } = useSession();
  const [roleKey, setRoleKey] = useState('employee');
  const [email, setEmail] = useState('');
  const [maxUses, setMaxUses] = useState('1');
  const [days, setDays] = useState('7');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [link, setLink] = useState<{ link: string; expiresAt: string } | null>(null);
  async function create() {
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<{ link: string; expiresAt: string }>('/v1/org/invitations', { roleKey, email: email.trim() || undefined, maxUses: Number(maxUses) || 1, expiresInDays: Number(days) || 7, send: !!email.trim() });
      setLink(r);
      onDone();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onClose={onClose} title={t('set.newInvite')}>
      {link ? (
        <div className="space-y-4">
          <p className="text-sm text-muted">{formatDateTime(link.expiresAt, prefs)}</p>
          <div className="flex justify-center">
            <QrCode value={link.link} label={link.link} />
          </div>
          <div className="flex gap-2">
            <input readOnly className="input font-mono text-xs" value={link.link} aria-label={t('o.inviteLink')} />
            <CopyButton text={link.link} />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <SelectField label={t('set.role')} value={roleKey} onChange={(e) => setRoleKey(e.target.value)}>
            {ROLE_KEYS.filter((k) => k === 'employee' || can('roles.manage')).map((k) => (
              <option key={k} value={k}>
                {label('set.role.', k)}
              </option>
            ))}
          </SelectField>
          <TextField label={t('c.email')} type="email" value={email} onChange={(e) => setEmail(e.target.value)} optional />
          <div className="grid grid-cols-2 gap-3">
            <TextField label={t('set.maxUses')} type="number" min={1} max={500} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
            <TextField label={t('set.expiresIn')} type="number" min={1} max={30} value={days} onChange={(e) => setDays(e.target.value)} />
          </div>
          {err ? <ErrorAlert error={err} /> : null}
          <Button className="w-full" loading={busy} onClick={create}>
            {t('c.create')}
          </Button>
        </div>
      )}
    </Dialog>
  );
}

function Members() {
  const prefs = usePrefs();
  const { t } = prefs;
  const label = useLabel();
  const { org, can, me, reloadOrg } = useSession();
  const reqs = useApi<{ requests: JoinRequest[] }>('/v1/org/join-requests');
  const invites = useApi<{ invitations: Invitation[] }>('/v1/org/invitations');
  const members = useApi<{ members: Member[] }>('/v1/org/members');
  const [approve, setApprove] = useState<JoinRequest | null>(null);
  const [newInvite, setNewInvite] = useState(false);
  const [revoke, setRevoke] = useState<Invitation | null>(null);
  const [rotate, setRotate] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  async function updateMember(m: Member, body: Record<string, unknown>) {
    setErr(null);
    try {
      await api.patch(`/v1/org/members/${m.id}`, body);
      await members.reload();
    } catch (e) {
      setErr(e);
    }
  }
  async function toggleJoin(enabled: boolean) {
    setErr(null);
    try {
      await api.patch('/v1/org', { joinByCodeEnabled: enabled });
      await reloadOrg();
    } catch (e) {
      setErr(e);
    }
  }

  return (
    <div className="space-y-5">
      {err ? <ErrorAlert error={err} /> : null}
      <Card title={t('set.joinCode')}>
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-md bg-surface-alt px-4 py-2 font-mono text-2xl font-bold tracking-widest">{org.code ?? '—'}</span>
          {org.code && <CopyButton text={org.code} />}
          <Button size="sm" variant="ghost" onClick={() => setRotate(true)}>
            {t('set.rotateCode')}
          </Button>
        </div>
        <p className="mt-2 text-sm text-muted">{t('set.joinCodeHelp')}</p>
        {can('org.manage') && <Checkbox label={t('set.joinEnabled')} checked={org.joinByCodeEnabled} onChange={(e) => toggleJoin(e.target.checked)} />}
      </Card>

      <Card title={t('set.joinRequests')}>
        {!reqs.data ? (
          <Loading />
        ) : reqs.data.requests.length === 0 ? (
          <p className="text-sm text-muted">{t('set.noJoinRequests')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {reqs.data.requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <p className="font-medium">{r.fullName || r.email || r.phone}</p>
                  <p className="text-sm text-muted">
                    {[r.email, r.phone].filter(Boolean).join(' · ')} · {formatDateTime(r.createdAt, prefs)}
                  </p>
                </div>
                <Button size="sm" onClick={() => setApprove(r)}>
                  {t('common.approve')} / {t('common.reject')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t('set.invitations')} actions={<Button size="sm" onClick={() => setNewInvite(true)}>{t('set.newInvite')}</Button>}>
        {!invites.data ? (
          <Loading />
        ) : invites.data.invitations.length === 0 ? (
          <p className="text-sm text-muted">{t('c.empty')}</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {invites.data.invitations.map((i) => {
              const expired = new Date(i.expiresAt) < new Date() || i.useCount >= i.maxUses;
              return (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    {label('set.role.', i.roleKey)} {i.email ? `· ${i.email}` : ''} · {t('set.uses', { used: i.useCount, max: i.maxUses })}
                    <span className="block text-xs text-muted">{formatDateTime(i.expiresAt, prefs)}</span>
                  </span>
                  {i.revokedAt ? (
                    <Badge tone="danger">{t('id.revoked')}</Badge>
                  ) : expired ? (
                    <Badge>{t('v.reason.expired')}</Badge>
                  ) : (
                    <Button size="sm" variant="ghost" className="text-danger" onClick={() => setRevoke(i)}>
                      {t('c.revoke')}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title={t('set.membersList')}>
        {!members.data ? (
          <Loading />
        ) : members.data.members.length === 0 ? (
          <EmptyState>{t('c.empty')}</EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('c.name')}</th>
                  <th>{t('set.role')}</th>
                  <th>{t('c.status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {members.data.members.map((m) => {
                  const locked = m.roleKey === 'owner' || m.userId === me.user.id || !can('roles.manage');
                  return (
                    <tr key={m.id}>
                      <td>
                        <span className="font-medium">{m.fullName}</span>
                        <span className="block text-xs text-muted">{m.email ?? m.phone}</span>
                      </td>
                      <td>
                        {locked ? (
                          label('set.role.', m.roleKey)
                        ) : (
                          <select className="input" aria-label={t('set.changeRole')} value={m.roleKey} onChange={(e) => updateMember(m, { roleKey: e.target.value })}>
                            {ROLE_KEYS.map((k) => (
                              <option key={k} value={k}>
                                {label('set.role.', k)}
                              </option>
                            ))}
                            {!(ROLE_KEYS as readonly string[]).includes(m.roleKey) && <option value={m.roleKey}>{m.roleName}</option>}
                          </select>
                        )}
                      </td>
                      <td>
                        <Badge tone={m.status === 'active' ? 'success' : 'warning'}>{label('emp.status.', m.status === 'suspended' ? 'inactive' : m.status)}</Badge>
                      </td>
                      <td className="text-right">
                        {!locked && (
                          <Button size="sm" variant="ghost" onClick={() => updateMember(m, { status: m.status === 'active' ? 'suspended' : 'active' })}>
                            {m.status === 'active' ? t('set.suspend') : t('set.restore')}
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {approve && (
        <ApproveDialog
          req={approve}
          onClose={() => setApprove(null)}
          onDone={() => {
            void reqs.reload();
            void members.reload();
            void reloadOrg();
          }}
        />
      )}
      {newInvite && <NewInviteDialog onClose={() => setNewInvite(false)} onDone={() => void invites.reload()} />}
      <ConfirmDialog
        open={!!revoke}
        onClose={() => setRevoke(null)}
        title={t('c.revoke')}
        confirmLabel={t('c.revoke')}
        tone="danger"
        onConfirm={async () => {
          await api.del(`/v1/org/invitations/${revoke!.id}`);
          await invites.reload();
        }}
      />
      <ConfirmDialog
        open={rotate}
        onClose={() => setRotate(false)}
        title={t('set.rotateCode')}
        confirmLabel={t('c.confirm')}
        onConfirm={async () => {
          await api.post('/v1/org/code/rotate');
          await reloadOrg();
        }}
      />
    </div>
  );
}

// ------------------------------------------------------------------ account
function Account() {
  const prefs = usePrefs();
  const { t, timeFormat, setTimeFormat } = prefs;
  const sessions = useApi<{ sessions: Array<{ id: string; deviceName: string | null; platform: string | null; createdAt: string; lastSeenAt: string; current: boolean }> }>('/v1/auth/sessions');
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  async function change(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setOk(false);
    try {
      if (next.length < 8) throw new ApiError(400, 'validation', t('a.passwordHint'));
      await api.post('/v1/auth/password/change', { currentPassword: cur || undefined, newPassword: next });
      setOk(true);
      setCur('');
      setNext('');
      await sessions.reload();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title={t('onboarding.timeFormat')}>
        <SelectField label={t('onboarding.timeFormat')} value={timeFormat} onChange={(e) => setTimeFormat(e.target.value as '12h' | '24h')}>
          <option value="12h">{t('onboarding.timeFormat.12')}</option>
          <option value="24h">{t('onboarding.timeFormat.24')}</option>
        </SelectField>
      </Card>
      <Card title={t('set.changePassword')}>
        <form onSubmit={change} className="space-y-3">
          <TextField label={t('set.currentPassword')} type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
          <TextField label={t('a.newPassword')} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} minLength={8} required hint={t('a.passwordHint')} />
          {err ? <ErrorAlert error={err} /> : null}
          {ok && <Alert tone="success">{t('set.passwordChanged')}</Alert>}
          <Button type="submit" loading={busy}>
            {t('common.save')}
          </Button>
        </form>
      </Card>
      <Card title={t('set.sessions')} className="lg:col-span-2">
        {!sessions.data ? (
          <Loading />
        ) : (
          <ul className="divide-y divide-line text-sm">
            {sessions.data.sessions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-medium">{s.deviceName ?? s.platform ?? '—'}</span>
                  <span className="block text-xs text-muted">{formatDateTime(s.lastSeenAt, prefs)}</span>
                </span>
                {s.current ? (
                  <Badge tone="info">{t('set.thisDevice')}</Badge>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await api.del(`/v1/auth/sessions/${s.id}`).catch(() => undefined);
                      await sessions.reload();
                    }}
                  >
                    {t('set.signOutDevice')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ audit
function Audit() {
  const prefs = usePrefs();
  const { data, error, reload } = useApi<{ logs: Array<{ id: number; actorName: string | null; actorKind: string; action: string; targetType: string | null; createdAt: string }> }>('/v1/org/audit-logs?limit=200');
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <div className="table-wrap">
      <table className="table">
        <tbody>
          {data.logs.map((l) => (
            <tr key={l.id}>
              <td className="whitespace-nowrap">{formatDateTime(l.createdAt, prefs)}</td>
              <td>{l.actorName ?? l.actorKind}</td>
              <td className="font-mono text-xs">{l.action}</td>
              <td className="text-muted">{l.targetType ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Tab = 'general' | 'members' | 'account' | 'audit';

export default function SettingsPage() {
  const { t } = usePrefs();
  const { can } = useSession();
  const tabs: Array<{ value: Tab; label: string }> = [
    ...(can('org.read') ? [{ value: 'general' as const, label: t('set.general') }] : []),
    ...(can('members.invite') ? [{ value: 'members' as const, label: t('set.members') }] : []),
    { value: 'account', label: t('set.account') },
    ...(can('audit.read') ? [{ value: 'audit' as const, label: t('set.audit') }] : []),
  ];
  const [tab, setTab] = useState<Tab>(tabs[0]!.value);
  return (
    <>
      <PageHeader title={t('set.title')} />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'general' && <General />}
      {tab === 'members' && <Members />}
      {tab === 'account' && <Account />}
      {tab === 'audit' && <Audit />}
    </>
  );
}
