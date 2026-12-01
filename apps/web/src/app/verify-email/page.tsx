'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AuthLayout } from '@/components/AuthLayout';
import { Alert, ErrorAlert, LinkButton, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useT } from '@/lib/prefs';

function VerifyInner() {
  const t = useT();
  const token = useSearchParams().get('token') ?? '';
  const [state, setState] = useState<'working' | 'ok' | 'error'>(token.length >= 20 ? 'working' : 'error');
  const [error, setError] = useState<unknown>(null);
  const started = useRef(false);

  useEffect(() => {
    if (token.length < 20 || started.current) return;
    started.current = true;
    api
      .post('/v1/auth/email/verify', { token }, { allowAnonymous: true })
      .then(() => setState('ok'))
      .catch((e) => {
        setError(e);
        setState('error');
      });
  }, [token]);

  return (
    <AuthLayout title={t('a.verifyEmailTitle')}>
      {state === 'working' && <Spinner label={t('a.verifying')} />}
      {state === 'ok' && (
        <div className="space-y-4">
          <Alert tone="success">{t('a.verified')}</Alert>
          <LinkButton href="/app" className="w-full">
            {t('a.continue')}
          </LinkButton>
        </div>
      )}
      {state === 'error' && (error ? <ErrorAlert error={error} /> : <Alert tone="danger">{t('a.missingToken')}</Alert>)}
    </AuthLayout>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <VerifyInner />
    </Suspense>
  );
}
