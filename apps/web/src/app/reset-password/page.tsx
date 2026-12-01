'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AuthLayout } from '@/components/AuthLayout';
import { Alert, Button, ErrorAlert, LinkButton, TextField } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useT } from '@/lib/prefs';

function ResetInner() {
  const t = useT();
  const token = useSearchParams().get('token') ?? '';
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get('password'));
    if (password !== String(f.get('confirm'))) {
      setError(new ApiError(400, 'mismatch', t('a.passwordMismatch')));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post('/v1/auth/password/reset', { token, password }, { allowAnonymous: true });
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout title={t('a.resetTitle')}>
      {token.length < 20 ? (
        <div className="space-y-4">
          <Alert tone="danger">{t('a.missingToken')}</Alert>
          <Link href="/forgot-password" className="link">
            {t('a.forgotTitle')}
          </Link>
        </div>
      ) : done ? (
        <div className="space-y-4">
          <Alert tone="success">{t('a.resetDone')}</Alert>
          <LinkButton href="/login" className="w-full">
            {t('auth.signIn')}
          </LinkButton>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <TextField label={t('a.newPassword')} name="password" type="password" autoComplete="new-password" required minLength={8} hint={t('a.passwordHint')} />
          <TextField label={t('a.confirmPassword')} name="confirm" type="password" autoComplete="new-password" required minLength={8} />
          {error ? <ErrorAlert error={error} /> : null}
          <Button type="submit" loading={busy} className="w-full">
            {t('common.save')}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetInner />
    </Suspense>
  );
}
