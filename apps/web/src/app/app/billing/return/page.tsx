'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { RequirePerm } from '@/components/Guard';
import { Alert, Button, Card, ErrorAlert, LinkButton, PageHeader, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';

/** Gateway return page. Payment status is confirmed server-side with the gateway — never trusted from the URL. */
function Return() {
  const { t } = usePrefs();
  const { reloadOrg } = useSession();
  const params = useSearchParams();
  const paymentId = params.get('payment') ?? '';
  const [state, setState] = useState<{ status: string; invoiceNumber?: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const verify = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ status: string; invoiceNumber?: string }>('/v1/org/billing/verify', { paymentId });
      setState(r);
      if (r.status === 'completed') void reloadOrg();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }, [paymentId, reloadOrg]);

  useEffect(() => {
    if (started.current || !/^[0-9a-f-]{36}$/i.test(paymentId)) return;
    started.current = true;
    void verify();
  }, [paymentId, verify]);

  return (
    <>
      <PageHeader title={t('bill.title')} />
      <Card className="max-w-xl">
        <div className="space-y-4">
          {!/^[0-9a-f-]{36}$/i.test(paymentId) ? (
            <Alert tone="danger">{t('errors.not_found')}</Alert>
          ) : busy && !state ? (
            <Spinner label={t('bill.verifying')} />
          ) : error ? (
            <ErrorAlert error={error} onRetry={verify} />
          ) : state?.status === 'completed' ? (
            <Alert tone="success">{state.invoiceNumber ? t('bill.paid', { number: state.invoiceNumber }) : t('bill.paidNoInvoice')}</Alert>
          ) : state?.status === 'failed' ? (
            <Alert tone="danger">{t('bill.failed')}</Alert>
          ) : state ? (
            <Alert tone="warning" action={<Button size="sm" variant="secondary" loading={busy} onClick={verify}>{t('o.checkAgain')}</Button>}>
              {t('bill.pending')}
            </Alert>
          ) : null}
          <LinkButton href="/app/billing" variant="secondary">
            {t('bill.back')}
          </LinkButton>
        </div>
      </Card>
    </>
  );
}

export default function BillingReturnPage() {
  return (
    <RequirePerm perm="billing.read">
      <Suspense>
        <Return />
      </Suspense>
    </RequirePerm>
  );
}
