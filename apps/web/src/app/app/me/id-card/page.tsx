'use client';

import { RequireEmployee } from '@/components/Guard';
import { IdCardView, isLandscapeTemplate, useQrModules } from '@/components/IdCardView';
import { Button, EmptyState, ErrorAlert, Loading, PageHeader } from '@/components/ui';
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

interface Branding {
  enabled: boolean;
  brandColor: string;
  idCardTemplate: string;
  logoUrl: string | null;
}

function IdCard() {
  const prefs = usePrefs();
  const { t } = prefs;
  const { data, error, reload } = useApi<{ card: Card | null; branding?: Branding }>('/v1/id-cards/me');
  const c = data?.card ?? null;
  const qr = useQrModules(c?.verifyUrl);
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const b = data.branding;
  const landscape = isLandscapeTemplate(b?.idCardTemplate);
  return (
    <>
      <PageHeader title={t('shell.myIdCard')} actions={c ? <Button variant="secondary" onClick={() => window.print()}>{t('c.print')}</Button> : undefined} />
      {!c ? (
        <EmptyState>{t('id.noCard')}</EmptyState>
      ) : (
        <div className={landscape ? 'mx-auto w-full max-w-lg' : 'mx-auto w-full max-w-xs'}>
          <IdCardView
            print
            label={`${t('nav.idCard')}: ${c.fullName}, ${c.orgName}`}
            template={b?.idCardTemplate}
            brandColor={b?.brandColor}
            data={{
              orgName: c.orgName,
              logoUrl: b ? b.logoUrl : c.logoUrl,
              fullName: c.fullName,
              designation: c.designation,
              department: c.department,
              employeeCode: c.employeeCode,
              serial: c.serial,
              validUntil: c.validUntil ? formatDateKey(c.validUntil, prefs) : null,
              photoUrl: c.photoUrl,
              qr,
              labels: { title: t('nav.idCard'), code: t('emp.code'), validUntil: t('v.validUntil'), scan: t('id.scan') },
            }}
          />
          <dl className="no-print mt-4 grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="text-muted">{t('v.issuedOn')}</dt>
              <dd>{formatDateKey(c.issuedAt.slice(0, 10), prefs)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t('id.serial')}</dt>
              <dd className="font-mono text-xs break-all">{c.serial}</dd>
            </div>
          </dl>
        </div>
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
