'use client';

import { useState } from 'react';
import { RequirePerm } from '@/components/Guard';
import { Button, Card, ConfirmDialog, EmptyState, ErrorAlert, Loading, PageHeader, SelectField, TextField } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import type { Branch, Department, Team } from '@/lib/types';

function Teams() {
  const { t, locale } = usePrefs();
  const { data, error, reload } = useApi<{ teams: Team[] }>('/v1/teams');
  const deps = useApi<{ departments: Department[] }>('/v1/departments');
  const branches = useApi<{ branches: Branch[] }>('/v1/branches');
  const [name, setName] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [del, setDel] = useState<Team | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api.post('/v1/teams', { name: name.trim(), departmentId: departmentId || null, branchId: branchId || null });
      setName('');
      await reload();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const depName = (id: string | null) => (id ? (deps.data?.departments.find((d) => d.id === id)?.name ?? '—') : '—');
  const brName = (id: string | null) => (id ? (branches.data?.branches.find((d) => d.id === id)?.name ?? '—') : '—');
  return (
    <>
      <PageHeader title={t('team.title')} />
      <Card title={t('team.add')} className="mb-5">
        <form onSubmit={add} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto]">
          <TextField label={t('c.name')} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
          <SelectField label={t('c.department')} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            <option value="">{t('c.none')}</option>
            {deps.data?.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </SelectField>
          <SelectField label={t('c.branch')} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="">{t('c.none')}</option>
            {branches.data?.branches.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </SelectField>
          <Button type="submit" loading={busy}>
            {t('c.add')}
          </Button>
        </form>
      </Card>
      {err ? (
        <div className="mb-4">
          <ErrorAlert error={err} />
        </div>
      ) : null}
      {data.teams.length === 0 ? (
        <EmptyState>{t('c.empty')}</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('c.name')}</th>
                <th>{t('c.department')}</th>
                <th>{t('c.branch')}</th>
                <th className="text-right">{t('nav.employees')}</th>
                <th className="text-right">{t('c.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {data.teams.map((d) => (
                <tr key={d.id}>
                  <td className="font-medium">{d.name}</td>
                  <td>{depName(d.departmentId)}</td>
                  <td>{brName(d.branchId)}</td>
                  <td className="text-right tabular-nums">{formatNumber(d.employeeCount, locale, 0)}</td>
                  <td className="text-right">
                    <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDel(d)}>
                      {t('common.delete')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        title={t('common.delete')}
        body={t('team.deleteConfirm')}
        confirmLabel={t('c.yesDelete')}
        tone="danger"
        onConfirm={async () => {
          await api.del(`/v1/teams/${del!.id}`);
          await reload();
        }}
      />
    </>
  );
}

export default function TeamsPage() {
  return (
    <RequirePerm perm="departments.manage">
      <Teams />
    </RequirePerm>
  );
}
