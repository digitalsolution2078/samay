'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AuthLayout } from '@/components/AuthLayout';
import { Alert, Button, ErrorAlert, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { useT } from '@/lib/prefs';

export default function ForgotPasswordPage() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/v1/auth/password/forgot', { email: String(new FormData(e.currentTarget).get('email')).trim() }, { allowAnonymous: true });
      setSent(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title={t('a.forgotTitle')}
      subtitle={sent ? undefined : t('a.forgotSub')}
      footer={
        <Link href="/login" className="link">
          {t('auth.signIn')}
        </Link>
      }
    >
      {sent ? (
        <Alert tone="success">{t('a.forgotSent')}</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <TextField label={t('auth.email')} name="email" type="email" autoComplete="email" required />
          {error ? <ErrorAlert error={error} /> : null}
          <Button type="submit" loading={busy} className="w-full">
            {t('a.forgotSend')}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
