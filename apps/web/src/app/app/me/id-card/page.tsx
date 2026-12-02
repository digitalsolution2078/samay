'use client';

import { RequireEmployee } from '@/components/Guard';
import { Button, EmptyState, ErrorAlert, Loading, PageHeader, QrCode } from '@/components/ui';
import { useApi } from '@/lib/api';
import { formatDateKey } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';

interface Card {
  serial: string;
  fullName: string;
  employeeCode: string;
  designation: string | null;
  department: string | null;
  photoUrl: string | null;
  orgName: string;
  logoUrl: string | null;
  issuedAt: string;
  validUntil: string | null;
  verifyUrl: string;
}

function IdCard() {
  const prefs = usePrefs();
  const { t } = prefs;
  const { data, error, reload } = useApi<{ card: Card | null }>('/v1/id-cards/me');
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const c = data.card;
  return (
    <>
      <PageHeader title={t('shell.myIdCard')} actions={c ? <Button variant="secondary" onClick={() => window.print()}>{t('c.print')}</Button> : undefined} />
      {!c ? (
        <EmptyState>{t('id.noCard')}</EmptyState>
      ) : (
        <article className="mx-auto w-full max-w-sm overflow-hidden rounded-2xl border border-line bg-surface shadow-sm print:shadow-none" aria-label={t('nav.idCard')}>
          <header className="bg-primary px-5 py-4 text-on-primary">
            <p className="text-lg font-bold">{c.orgName}</p>
            <p className="text-sm opacity-90">{t('nav.idCard')}</p>
          </header>
          <div className="space-y-4 p-5">
            <div className="flex items-center gap-4">
              {c.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.photoUrl} alt="" className="h-20 w-20 rounded-lg object-cover" />
              ) : (
                <div aria-hidden="true" className="flex h-20 w-20 items-center justify-center rounded-lg bg-brand-50 text-2xl font-bold text-brand-700">
                  {c.fullName.slice(0, 1)}
                </div>
              )}
              <div>
                <p className="text-xl font-bold">{c.fullName}</p>
                <p className="text-muted">{c.designation ?? ''}</p>
                {c.department && <p className="text-sm text-muted">{c.department}</p>}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <dt className="text-muted">{t('emp.code')}</dt>
                <dd className="font-mono font-semibold">{c.employeeCode}</dd>
              </div>
              <div>
                <dt className="text-muted">{t('id.serial')}</dt>
                <dd className="font-mono text-xs">{c.serial}</dd>
              </div>
              <div>
                <dt className="text-muted">{t('v.issuedOn')}</dt>
                <dd>{formatDateKey(c.issuedAt.slice(0, 10), prefs)}</dd>
              </div>
              <div>
                <dt className="text-muted">{t('v.validUntil')}</dt>
                <dd>{c.validUntil ? formatDateKey(c.validUntil, prefs) : '—'}</dd>
              </div>
            </dl>
            <div className="flex flex-col items-center gap-1">
              <QrCode value={c.verifyUrl} size={150} label={t('id.scan')} />
              <p className="text-xs text-muted">{t('id.scan')}</p>
            </div>
          </div>
        </article>
      )}
    </>
  );
}

export default function MyIdCardPage() {
  return (
    <RequireEmployee>
      <IdCard />
    </RequireEmployee>
  );
}
