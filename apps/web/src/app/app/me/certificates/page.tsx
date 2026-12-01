'use client';

import { RequireEmployee } from '@/components/Guard';
import { Badge, EmptyState, ErrorAlert, Loading, PageHeader } from '@/components/ui';
import { useApi } from '@/lib/api';
import { formatDateKey, formatPercent } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';

interface CertificateRow {
  id: string;
  number: string;
  fullName: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  issuedAt: string;
  data: { attendancePercent: number | null; presentDays: number; scheduledDays: number };
  verifyUrl: string;
}

function MyCertificates() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const { data, error, reload } = useApi<{ certificates: CertificateRow[] }>('/v1/certificates?mine=true');
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title={t('shell.myCertificates')} />
      {data.certificates.length === 0 ? (
        <EmptyState>{t('cert.none')}</EmptyState>
      ) : (
        <ul className="space-y-3">
          {data.certificates.map((c) => (
            <li key={c.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-semibold">{c.number}</p>
                <p className="text-sm text-muted">
                  {formatDateKey(c.periodStart, prefs)} – {formatDateKey(c.periodEnd, prefs)} · {formatPercent(c.data?.attendancePercent ?? null, locale)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={c.status === 'issued' ? 'success' : 'danger'}>{c.status === 'issued' ? t('v.valid') : t('id.revoked')}</Badge>
                <a href={c.verifyUrl} className="btn btn-secondary btn-sm" target="_blank" rel="noopener">
                  {t('c.view')}
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function MyCertificatesPage() {
  return (
    <RequireEmployee>
      <MyCertificates />
    </RequireEmployee>
  );
}
