import type { Metadata } from 'next';
import { pageLocale, publicGet, tr, VerifyShell } from '@/components/VerifyShell';
import { formatDateKey, formatDateTime, formatNumber, formatPercent } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Certificate verification', robots: { index: false, follow: false } };

interface CertResult {
  valid: boolean;
  notice: string;
  certificate: {
    number: string;
    fullName: string;
    designation: string | null;
    organization: string;
    periodStart: string;
    periodEnd: string;
    summary: { scheduledDays?: number; presentDays?: number; halfDays?: number; leaveDays?: number; workedHours?: number; attendancePercent?: number | null; basis?: string } | null;
    signatory: { name: string; title: string } | null;
    issuedAt: string;
    revokedAt: string | null;
  };
}

export default async function VerifyCertificatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const locale = await pageLocale();
  const t = tr(locale);
  const prefs = { locale, calendar: 'BS' as const, timeFormat: '12h' as const, timezone: 'Asia/Kathmandu' };
  const res = /^[A-Za-z0-9_-]{16,64}$/.test(token) ? await publicGet<CertResult>(`/v1/public/certificates/${token}`) : ({ ok: false, status: 404 } as const);
  const n = (x: number | undefined) => formatNumber(x ?? null, locale);
  return (
    <VerifyShell locale={locale} title={t('v.certTitle')}>
      {!res.ok ? (
        <p role="alert" className="font-medium text-danger">
          {res.status === 404 ? t('v.notFound') : t('common.error')}
        </p>
      ) : (
        <div className="space-y-4">
          <p className={`rounded-lg px-4 py-3 text-lg font-bold ${res.data.valid ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`} role="status">
            {res.data.valid ? `✓ ${t('v.valid')}` : `✕ ${t('v.invalid')}`}
          </p>
          <div>
            <p className="text-xl font-bold">{res.data.certificate.fullName}</p>
            {res.data.certificate.designation && <p className="text-muted">{res.data.certificate.designation}</p>}
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div className="col-span-2">
              <dt className="text-muted">{t('v.issuedBy')}</dt>
              <dd className="font-semibold">{res.data.certificate.organization}</dd>
            </div>
            <div>
              <dt className="text-muted">{t('cert.number')}</dt>
              <dd className="font-mono text-xs">{res.data.certificate.number}</dd>
            </div>
            <div>
              <dt className="text-muted">{t('v.issuedOn')}</dt>
              <dd>{formatDateTime(res.data.certificate.issuedAt, prefs)}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-muted">{t('cert.period')}</dt>
              <dd>
                {formatDateKey(res.data.certificate.periodStart, prefs)} – {formatDateKey(res.data.certificate.periodEnd, prefs)}
              </dd>
            </div>
            {res.data.certificate.summary && (
              <>
                <div>
                  <dt className="text-muted">{t('rep.presentDays')}</dt>
                  <dd>
                    {n(res.data.certificate.summary.presentDays)} / {n(res.data.certificate.summary.scheduledDays)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">{t('rep.percent')}</dt>
                  <dd className="font-semibold">{formatPercent(res.data.certificate.summary.attendancePercent ?? null, locale)}</dd>
                </div>
              </>
            )}
            {res.data.certificate.signatory && (
              <div className="col-span-2">
                <dt className="text-muted">{t('cert.signatory')}</dt>
                <dd>
                  {res.data.certificate.signatory.name}, {res.data.certificate.signatory.title}
                </dd>
              </div>
            )}
          </dl>
          <p className="text-xs text-muted">{res.data.notice}</p>
          <p className="text-xs text-muted">{t('v.checkedBy', { time: formatDateTime(new Date(), prefs) })}</p>
        </div>
      )}
    </VerifyShell>
  );
}
