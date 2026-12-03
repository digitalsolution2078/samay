'use client';

import { useState } from 'react';
import { DateField } from '@/components/DateField';
import { EmployeePicker } from '@/components/EmployeePicker';
import { RequirePerm } from '@/components/Guard';
import { Alert, Badge, Button, Card, ConfirmDialog, CopyButton, EmptyState, ErrorAlert, LinkButton, Loading, PageHeader, QrCode } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { formatDateKey, formatDateTime } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';

interface CardRow {
  id: string;
  serial: string;
  validUntil: string | null;
  revokedAt: string | null;
  issuedAt: string;
  fullName: string;
  employeeCode: string;
}

function IdCards() {
  const prefs = usePrefs();
  const { t } = prefs;
  const { can } = useSession();
  const { data, error, reload } = useApi<{ cards: CardRow[] }>('/v1/id-cards');
  const [employeeId, setEmployeeId] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [issued, setIssued] = useState<{ verifyUrl: string; serial: string } | null>(null);
  const [revoke, setRevoke] = useState<CardRow | null>(null);

  async function issue(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setIssued(null);
    try {
      const r = await api.post<{ verifyUrl: string; serial: string }>('/v1/id-cards', { employeeId, validUntil: validUntil || null });
      setIssued(r);
      await reload();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={t('id.title')} actions={can('org.manage') ? <LinkButton href="/app/branding" variant="secondary">{t('brand.customize')}</LinkButton> : undefined} />
      <div className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
        <Card title={t('id.issue')}>
          <form onSubmit={issue} className="space-y-4">
            <EmployeePicker label={t('c.employee')} value={employeeId} onChange={(id) => setEmployeeId(id)} required />
            <DateField label={t('id.validUntil').replace(/\s*\(.*\)$/, '')} value={validUntil} onChange={setValidUntil} optional />
            {err ? <ErrorAlert error={err} /> : null}
            <Button type="submit" loading={busy} disabled={!employeeId}>
              {t('id.issue')}
            </Button>
          </form>
          {issued && (
            <div className="mt-5 space-y-3">
              <Alert tone="success">{t('id.issuedMsg')}</Alert>
              <div className="flex justify-center">
                <QrCode value={issued.verifyUrl} size={160} label={t('id.scan')} />
              </div>
              <div className="flex items-center gap-2">
                <input readOnly className="input font-mono text-xs" value={issued.verifyUrl} aria-label={t('id.scan')} />
                <CopyButton text={issued.verifyUrl} />
              </div>
            </div>
          )}
        </Card>
        <Card title={t('id.title')}>
          {error ? (
            <ErrorAlert error={error} onRetry={reload} />
          ) : !data ? (
            <Loading />
          ) : data.cards.length === 0 ? (
            <EmptyState>{t('c.empty')}</EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('c.employee')}</th>
                    <th>{t('id.serial')}</th>
                    <th>{t('id.issued')}</th>
                    <th>{t('c.status')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.cards.map((c) => {
                    const expired = !!c.validUntil && c.validUntil < new Date().toISOString().slice(0, 10);
                    return (
                      <tr key={c.id}>
                        <td>
                          <span className="font-medium">{c.fullName}</span>
                          <span className="block text-xs text-muted">{c.employeeCode}</span>
                        </td>
                        <td className="font-mono text-xs">{c.serial}</td>
                        <td>
                          {formatDateTime(c.issuedAt, prefs)}
                          {c.validUntil && <span className="block text-xs text-muted">→ {formatDateKey(c.validUntil, prefs)}</span>}
                        </td>
                        <td>{c.revokedAt ? <Badge tone="danger">{t('id.revoked')}</Badge> : expired ? <Badge tone="warning">{t('v.reason.expired')}</Badge> : <Badge tone="success">{t('id.active')}</Badge>}</td>
                        <td className="text-right">
                          {!c.revokedAt && (
                            <Button size="sm" variant="ghost" className="text-danger" onClick={() => setRevoke(c)}>
                              {t('c.revoke')}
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
      </div>
      <ConfirmDialog
        open={!!revoke}
        onClose={() => setRevoke(null)}
        title={t('c.revoke')}
        body={revoke ? `${revoke.fullName} · ${revoke.serial}` : undefined}
        confirmLabel={t('c.revoke')}
        tone="danger"
        onConfirm={async () => {
          await api.post(`/v1/id-cards/${revoke!.id}/revoke`);
          await reload();
        }}
      />
    </>
  );
}

export default function IdCardsPage() {
  return (
    <RequirePerm perm="idcards.manage">
      <IdCards />
    </RequirePerm>
  );
}
