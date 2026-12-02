import type { Metadata } from 'next';
import { pageLocale, publicGet, tr, VerifyShell } from '@/components/VerifyShell';
import { formatDateKey, formatDateTime } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'ID card verification', robots: { index: false, follow: false } };

interface IdResult {
  valid: boolean;
  reason: 'revoked' | 'expired' | 'employee_inactive' | 'organization_inactive' | null;
  card: { serial: string; fullName: string; designation: string | null; photoUrl: string | null; organization: string; logoUrl: string | null; issuedAt: string; validUntil: string | null };
}

export default async function VerifyIdPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const locale = await pageLocale();
  const t = tr(locale);
  const prefs = { locale, calendar: 'BS' as const, timeFormat: '12h' as const, timezone: 'Asia/Kathmandu' };
  const res = /^[A-Za-z0-9_-]{16,64}$/.test(token) ? await publicGet<IdResult>(`/v1/public/id-cards/${token}`) : ({ ok: false, status: 404 } as const);
  return (
    <VerifyShell locale={locale} title={t('v.idTitle')}>
      {!res.ok ? (
        <p role="alert" className="font-medium text-danger">
          {res.status === 404 ? t('v.notFound') : t('common.error')}
        </p>
      ) : (
        <div className="space-y-4">
          <p className={`rounded-lg px-4 py-3 text-lg font-bold ${res.data.valid ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`} role="status">
            {res.data.valid ? `✓ ${t('v.valid')}` : `✕ ${t('v.invalid')}`}
          </p>
          {res.data.reason && <p className="text-danger">{t(`v.reason.${res.data.reason}`)}</p>}
          <div className="flex items-center gap-4">
            {res.data.card.photoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={res.data.card.photoUrl} alt="" className="h-20 w-20 rounded-lg object-cover" />
            )}
            <div>
              <p className="text-xl font-bold">{res.data.card.fullName}</p>
              {res.data.card.designation && <p className="text-muted">{res.data.card.designation}</p>}
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div className="col-span-2">
              <dt className="text-muted">{t('v.issuedBy')}</dt>
              <dd className="font-semibold">{res.data.card.organization}</dd>
            </div>
            <div>
              <dt className="text-muted">{t('id.serial')}</dt>
              <dd className="font-mono text-xs">{res.data.card.serial}</dd>
            </div>
            <div>
              <dt className="text-muted">{t('v.issuedOn')}</dt>
              <dd>{formatDateTime(res.data.card.issuedAt, prefs)}</dd>
            </div>
            {res.data.card.validUntil && (
              <div>
                <dt className="text-muted">{t('v.validUntil')}</dt>
                <dd>{formatDateKey(res.data.card.validUntil, prefs)}</dd>
              </div>
            )}
          </dl>
          <p className="text-xs text-muted">{t('v.checkedBy', { time: formatDateTime(new Date(), prefs) })}</p>
        </div>
      )}
    </VerifyShell>
  );
}
