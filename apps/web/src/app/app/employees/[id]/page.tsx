'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { DateField } from '@/components/DateField';
import { EmployeeForm } from '@/components/EmployeeForm';
import { RequirePerm } from '@/components/Guard';
import { InviteDialog } from '@/components/InviteDialog';
import { useLabel } from '@/components/labels';
import { Badge, Button, Card, Dialog, ErrorAlert, Loading, PageHeader, SelectField, TextAreaField } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { formatDateKey, formatDateTime, formatDualDate } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import type { Employee } from '@/lib/types';

interface Detail {
  employee: Employee;
  history: Array<{ kind: string; fromValue: Record<string, unknown> | null; toValue: Record<string, unknown> | null; effectiveDate: string | null; createdAt: string }>;
}

function StatusDialog({ employee, open, onClose, onDone }: { employee: Employee; open: boolean; onClose: () => void; onDone: () => void }) {
  const prefs = usePrefs();
  const { t } = prefs;
  const label = useLabel();
  const [status, setStatus] = useState<'active' | 'inactive' | 'terminated'>(employee.status === 'active' ? 'inactive' : 'active');
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/v1/employees/${employee.id}/status`, { status, effectiveDate: date || undefined, reason: reason.trim() || undefined });
      onDone();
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
      title={t('emp.statusChange')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant={status === 'active' ? 'primary' : 'danger'} loading={busy} onClick={save}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <SelectField label={t('c.status')} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          {(['active', 'inactive', 'terminated'] as const)
            .filter((s) => s !== employee.status)
            .map((s) => (
              <option key={s} value={s}>
                {label('emp.status.', s)}
              </option>
            ))}
        </SelectField>
        {status !== 'active' && <p className="text-sm text-muted">{t('emp.offboardNote')}</p>}
        <DateField label={t('emp.effectiveDate')} value={date} onChange={setDate} optional />
        <TextAreaField label={t('c.reason')} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} optional />
        {error ? <ErrorAlert error={error} /> : null}
      </div>
    </Dialog>
  );
}

function EmployeeDetail({ id }: { id: string }) {
  const prefs = usePrefs();
  const { t } = prefs;
  const label = useLabel();
  const { can, reloadOrg } = useSession();
  const { data, error, reload, setData } = useApi<Detail>(`/v1/employees/${id}`);
  const [editing, setEditing] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);

  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const e = data.employee;
  const manage = can('employees.manage');
  const rows: Array<[string, React.ReactNode]> = [
    [t('emp.code'), <span className="font-mono">{e.employeeCode}</span>],
    [t('emp.designation'), e.designation ?? '—'],
    [t('auth.phone'), e.phone ?? '—'],
    [t('auth.email'), e.email ?? '—'],
    [t('emp.employmentType'), label('emp.type.', e.employmentType)],
    [t('emp.workingMode'), label('attendance.mode.', e.workingMode)],
    [t('emp.joiningDate').replace(/\s*\(.*\)$/, ''), e.joiningDate ? formatDualDate(e.joiningDate, prefs) : '—'],
  ];
  if (e.emergencyContact) rows.push([t('emp.emergency'), `${e.emergencyContact.name}${e.emergencyContact.relation ? ` (${e.emergencyContact.relation})` : ''} · ${e.emergencyContact.phone}`]);

  return (
    <>
      <PageHeader
        title={e.fullName}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={e.status === 'active' ? 'success' : 'neutral'}>{label('emp.status.', e.status)}</Badge>
            {e.userId ? <Badge tone="info">{t('emp.linked')}</Badge> : <span className="text-sm">{t('emp.notLinked')}</span>}
          </span>
        }
        actions={
          manage && !editing ? (
            <>
              {can('members.invite') && !e.userId && e.status === 'active' && (
                <Button variant="secondary" onClick={() => setInviteOpen(true)}>
                  {t('emp.invite')}
                </Button>
              )}
              <Button variant="secondary" onClick={() => setStatusOpen(true)}>
                {e.status === 'active' ? t('emp.offboard') : t('emp.reactivate')}
              </Button>
              <Button onClick={() => setEditing(true)}>{t('c.edit')}</Button>
            </>
          ) : undefined
        }
      />
      <p className="mb-4 text-sm">
        <Link href="/app/employees" className="link">
          ← {t('emp.title')}
        </Link>
      </p>
      {editing ? (
        <Card title={t('emp.edit')}>
          <EmployeeForm
            employee={e}
            onCancel={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              void reload();
            }}
          />
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1.3fr_0.7fr]">
          <Card title={t('emp.profile')}>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {rows.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-sm text-muted">{k}</dt>
                  <dd className="font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card title={t('emp.history')}>
            {data.history.length === 0 ? (
              <p className="text-sm text-muted">{t('c.empty')}</p>
            ) : (
              <ol className="space-y-3 text-sm">
                {data.history.map((h, i) => (
                  <li key={i}>
                    <p className="font-medium">{label('emp.hist.', h.kind)}</p>
                    <p className="text-muted">
                      {h.effectiveDate ? formatDateKey(h.effectiveDate, prefs) : formatDateTime(h.createdAt, prefs)}
                      {h.toValue && typeof h.toValue.status === 'string' ? ` · ${label('emp.status.', h.toValue.status)}` : ''}
                      {h.toValue && typeof h.toValue.reason === 'string' ? ` · ${h.toValue.reason}` : ''}
                      {h.toValue && typeof h.toValue.designation === 'string' ? ` · ${h.toValue.designation}` : ''}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      )}
      {manage && (
        <StatusDialog
          key={e.status}
          employee={e}
          open={statusOpen}
          onClose={() => setStatusOpen(false)}
          onDone={() => {
            void reloadOrg();
            setData({ ...data, employee: { ...e } });
            void reload();
          }}
        />
      )}
      <InviteDialog open={inviteOpen} onClose={() => setInviteOpen(false)} employee={e} />
    </>
  );
}

export default function EmployeeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <RequirePerm perm="employees.read">
      <EmployeeDetail id={id} />
    </RequirePerm>
  );
}
