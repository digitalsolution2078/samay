'use client';

import { useEffect, useState } from 'react';
import { Badge, Button, ConfirmDialog, ErrorAlert, Loading, PageHeader, SelectField, TextField } from '@/components/ui';
import { api, qs, useApi } from '@/lib/api';
import { formatDateTime, formatNumber } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';

interface Org {
  id: string;
  name: string;
  code: string;
  status: string;
  createdAt: string;
  province: string | null;
  planCode: string | null;
  subscriptionStatus: string | null;
  activeEmployees: number;
  lastActivity: string | null;
}

export default function PlatformOrgs() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const [q, setQ] = useState('');
  const [deb, setDeb] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const id = setTimeout(() => setDeb(q), 300);
    return () => clearTimeout(id);
  }, [q]);
  const { data, error, reload } = useApi<{ organizations: Org[] }>(`/v1/platform/orgs${qs({ q: deb, status, page })}`);
  const [target, setTarget] = useState<Org | null>(null);
  return (
    <>
      <PageHeader title={t('pf.orgs')} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <TextField label={t('c.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder={`${t('c.name')} / ${t('c.code')}`} />
        <SelectField label={t('c.status')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">{t('c.all')}</option>
          <option value="active">active</option>
          <option value="suspended">suspended</option>
          <option value="closed">closed</option>
        </SelectField>
      </div>
      {error ? (
        <ErrorAlert error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('c.name')}</th>
                  <th>{t('pf.plan')}</th>
                  <th className="text-right">{t('nav.employees')}</th>
                  <th>{t('pf.lastActivity')}</th>
                  <th>{t('c.status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.organizations.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <span className="font-medium">{o.name}</span>
                      <span className="block font-mono text-xs text-muted">{o.code}</span>
                    </td>
                    <td>
                      {o.planCode ?? '—'}
                      <span className="block text-xs text-muted">{o.subscriptionStatus ?? ''}</span>
                    </td>
                    <td className="text-right tabular-nums">{formatNumber(o.activeEmployees, locale, 0)}</td>
                    <td>{formatDateTime(o.lastActivity, prefs)}</td>
                    <td>
                      <Badge tone={o.status === 'active' ? 'success' : 'danger'}>{o.status}</Badge>
                    </td>
                    <td className="text-right">
                      <Button size="sm" variant={o.status === 'active' ? 'ghost' : 'secondary'} onClick={() => setTarget(o)}>
                        {o.status === 'active' ? t('pf.suspend') : t('pf.reactivate')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex justify-between">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              ← {t('c.previous')}
            </Button>
            <Button size="sm" variant="secondary" disabled={data.organizations.length < 50} onClick={() => setPage(page + 1)}>
              {t('c.nextPage')} →
            </Button>
          </div>
        </>
      )}
      <ConfirmDialog
        open={!!target}
        onClose={() => setTarget(null)}
        title={target ? `${target.status === 'active' ? t('pf.suspend') : t('pf.reactivate')}: ${target.name}` : ''}
        reasonLabel={t('pf.justification')}
        reasonRequired
        confirmLabel={t('c.confirm')}
        tone={target?.status === 'active' ? 'danger' : 'primary'}
        onConfirm={async (reason) => {
          await api.post(`/v1/platform/orgs/${target!.id}/suspend`, { suspend: target!.status === 'active', reason });
          await reload();
        }}
      />
    </>
  );
}
