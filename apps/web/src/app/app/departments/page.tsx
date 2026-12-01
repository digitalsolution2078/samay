'use client';

import { useState } from 'react';
import { RequirePerm } from '@/components/Guard';
import { Button, Card, ConfirmDialog, EmptyState, ErrorAlert, Loading, PageHeader, SelectField, TextField } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import type { Department } from '@/lib/types';

function Departments() {
  const { t, locale } = usePrefs();
  const { data, error, reload } = useApi<{ departments: Department[] }>('/v1/departments');
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [del, setDel] = useState<Department | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api.post('/v1/departments', { name: name.trim(), parentId: parentId || null });
      setName('');
      setParentId('');
      await reload();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }
  async function rename(id: string) {
    setErr(null);
    try {
      await api.patch(`/v1/departments/${id}`, { name: editName.trim() });
      setEditId(null);
      await reload();
    } catch (x) {
      setErr(x);
    }
  }

  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const byId = new Map(data.departments.map((d) => [d.id, d]));
  return (
    <>
      <PageHeader title={t('dep.title')} />
      <Card title={t('dep.add')} className="mb-5">
        <form onSubmit={add} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <TextField label={t('c.name')} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
          <SelectField label={t('dep.parent')} value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">{t('c.none')}</option>
            {data.departments.map((d) => (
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
      {data.departments.length === 0 ? (
        <EmptyState>{t('c.empty')}</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('c.name')}</th>
                <th>{t('dep.parent')}</th>
                <th className="text-right">{t('nav.employees')}</th>
                <th className="text-right">{t('c.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {data.departments.map((d) => (
                <tr key={d.id}>
                  <td>
                    {editId === d.id ? (
                      <form
                        className="flex gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void rename(d.id);
                        }}
                      >
                        <input className="input" aria-label={t('c.name')} value={editName} onChange={(e) => setEditName(e.target.value)} required maxLength={120} autoFocus />
                        <Button size="sm" type="submit">
                          {t('common.save')}
                        </Button>
                      </form>
                    ) : (
                      <span className="font-medium">{d.name}</span>
                    )}
                  </td>
                  <td>{d.parentId ? (byId.get(d.parentId)?.name ?? '—') : '—'}</td>
                  <td className="text-right tabular-nums">{formatNumber(d.employeeCount, locale, 0)}</td>
                  <td className="text-right whitespace-nowrap">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditId(editId === d.id ? null : d.id);
                        setEditName(d.name);
                      }}
                    >
                      {editId === d.id ? t('common.cancel') : t('c.edit')}
                    </Button>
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
        body={del?.name}
        confirmLabel={t('c.yesDelete')}
        tone="danger"
        onConfirm={async () => {
          await api.del(`/v1/departments/${del!.id}`);
          await reload();
        }}
      />
    </>
  );
}

export default function DepartmentsPage() {
  return (
    <RequirePerm perm="departments.manage">
      <Departments />
    </RequirePerm>
  );
}
