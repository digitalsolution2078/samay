'use client';

import { EmptyState, ErrorAlert, Loading, PageHeader } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';

interface Inquiry {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  company: string;
  employeeCount: number | null;
  message: string | null;
  status: string;
  createdAt: string;
}

export default function PlatformInquiries() {
  const prefs = usePrefs();
  const { t } = prefs;
  const { data, error, reload } = useApi<{ inquiries: Inquiry[] }>('/v1/platform/inquiries');
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title={t('pf.inquiries')} />
      {data.inquiries.length === 0 ? (
        <EmptyState>{t('c.empty')}</EmptyState>
      ) : (
        <ul className="space-y-3">
          {data.inquiries.map((i) => (
            <li key={i.id} className="card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">
                    {i.company} {i.employeeCount ? `· ${i.employeeCount}` : ''}
                  </p>
                  <p className="text-sm">
                    {i.name} · <a className="link" href={`mailto:${i.email}`}>{i.email}</a>
                    {i.phone ? ` · ${i.phone}` : ''}
                  </p>
                  <p className="text-xs text-muted">{formatDateTime(i.createdAt, prefs)}</p>
                </div>
                <select
                  className="input w-auto"
                  aria-label={t('c.status')}
                  value={i.status}
                  onChange={async (e) => {
                    await api.patch(`/v1/platform/inquiries/${i.id}`, { status: e.target.value }).catch(() => undefined);
                    await reload();
                  }}
                >
                  {['new', 'contacted', 'won', 'lost'].map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              {i.message && <p className="mt-2 text-sm whitespace-pre-wrap text-muted">{i.message}</p>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
