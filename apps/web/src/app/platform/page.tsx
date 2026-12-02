'use client';

import { formatNpr } from '@samay/core';
import type { TKey } from '@/i18n';
import { ErrorAlert, Loading, PageHeader, StatCard } from '@/components/ui';
import { useApi } from '@/lib/api';
import { formatNumber, formatPercent } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';

interface Metrics {
  totalOrgs: number;
  activeOrgs: number;
  activeEmployees: number;
  dailyActiveEmployees: number;
  monthlyActiveEmployees: number;
  events24h: number;
  freeOrgs: number;
  paidOrgs: number;
  openInquiries: number;
  mrrPaisa: number;
  failedPayments30d: number;
  deadJobs: number;
  failedWebhooks: number;
  freeToPaidConversion: number | null;
}

export default function PlatformMetrics() {
  const { t, locale } = usePrefs();
  const { data, error, reload } = useApi<Metrics>('/v1/platform/metrics');
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const n = (x: number) => formatNumber(x, locale, 0);
  const cards: Array<[TKey, string]> = [
    ['pf.totalOrgs', n(data.totalOrgs)],
    ['pf.activeOrgs', n(data.activeOrgs)],
    ['pf.activeEmployees', n(data.activeEmployees)],
    ['pf.dae', n(data.dailyActiveEmployees)],
    ['pf.mae', n(data.monthlyActiveEmployees)],
    ['pf.events24h', n(data.events24h)],
    ['pf.freeOrgs', n(data.freeOrgs)],
    ['pf.paidOrgs', n(data.paidOrgs)],
    ['pf.mrr', formatNpr(Number(data.mrrPaisa), locale)],
    ['pf.conversion', formatPercent(data.freeToPaidConversion, locale)],
    ['pf.openInquiries', n(data.openInquiries)],
    ['pf.failedPayments', n(data.failedPayments30d)],
    ['pf.deadJobs', n(data.deadJobs)],
    ['pf.failedWebhooks', n(data.failedWebhooks)],
  ];
  return (
    <>
      <PageHeader title={t('pf.metrics')} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {cards.map(([k, v]) => (
          <StatCard key={k} label={t(k)} value={v} />
        ))}
      </div>
    </>
  );
}
