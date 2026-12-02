'use client';

import { useState } from 'react';
import { addDaysToKey } from '@samay/core';
import { DateField } from '@/components/DateField';
import { EmployeePicker } from '@/components/EmployeePicker';
import { RequirePerm } from '@/components/Guard';
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorAlert, Loading, PageHeader, TextField } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { formatDateKey, formatPercent, todayKey } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';

interface CertRow {
  id: string;
  number: string;
  fullName: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  data: { attendancePercent: number | null };
  verifyUrl: string;
}

function Certificates() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const yesterday = addDaysToKey(todayKey(prefs.timezone), -1);
  const { data, error, reload } = useApi<{ certificates: CertRow[] }>('/v1/certificates');
  const [employeeId, setEmployeeId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(yesterday);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [revoke, setRevoke] = useState<CertRow | null>(null);

  async function issue(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      const r = await api.post<{ verifyUrl: string }>('/v1/certificates', { employeeId, periodStart: from, periodEnd: to, signatory: { name: name.trim(), title: title.trim() } });
      setOk(r.verifyUrl);
      await reload();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={t('cert.title')} />
      <div className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
        <Card title={t('cert.issue')}>
          <form onSubmit={issue} className="space-y-4">
            <p className="text-sm text-muted">{t('cert.basis')}</p>
            <EmployeePicker label={t('c.employee')} value={employeeId} onChange={(id) => setEmployeeId(id)} required />
            <div className="grid gap-3 sm:grid-cols-2">
              <DateField label={t('c.from')} value={from} onChange={setFrom} required />
              <DateField label={t('c.to')} value={to} onChange={setTo} required />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label={t('cert.signatory')} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} />
              <TextField label={t('cert.signatoryTitle')} value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} maxLength={120} />
            </div>
            {err ? <ErrorAlert error={err} /> : null}
            {ok && (
              <Alert tone="success">
                {t('cert.issuedMsg')}{' '}
                <a className="link" href={ok} target="_blank" rel="noopener">
                  {t('c.view')}
                </a>
              </Alert>
            )}
            <Button type="submit" loading={busy} disabled={!employeeId || !from || !to || from > to}>
              {t('cert.issue')}
            </Button>
          </form>
        </Card>
        <Card title={t('cert.title')}>
          {error ? (
            <ErrorAlert error={error} onRetry={reload} />
          ) : !data ? (
            <Loading />
          ) : data.certificates.length === 0 ? (
            <EmptyState>{t('cert.none')}</EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {data.certificates.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <p className="font-medium">
                      {c.fullName} · <span className="font-mono text-sm">{c.number}</span>
                    </p>
                    <p className="text-sm text-muted">
                      {formatDateKey(c.periodStart, prefs)} – {formatDateKey(c.periodEnd, prefs)} · {formatPercent(c.data?.attendancePercent ?? null, locale)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={c.status === 'issued' ? 'success' : 'danger'}>{c.status === 'issued' ? t('v.valid') : t('id.revoked')}</Badge>
                    <a className="btn btn-secondary btn-sm" href={c.verifyUrl} target="_blank" rel="noopener">
                      {t('c.view')}
                    </a>
                    {c.status === 'issued' && (
                      <Button size="sm" variant="ghost" className="text-danger" onClick={() => setRevoke(c)}>
                        {t('c.revoke')}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <ConfirmDialog
        open={!!revoke}
        onClose={() => setRevoke(null)}
        title={t('c.revoke')}
        body={revoke?.number}
        reasonLabel={t('cert.revokeReason')}
        reasonRequired
        confirmLabel={t('c.revoke')}
        tone="danger"
        onConfirm={async (reason) => {
          await api.post(`/v1/certificates/${revoke!.id}/revoke`, { reason });
          await reload();
        }}
      />
    </>
  );
}

export default function CertificatesPage() {
  return (
    <RequirePerm perm="certificates.manage">
      <Certificates />
    </RequirePerm>
  );
}
