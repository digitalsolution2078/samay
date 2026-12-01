'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthLayout, safeNext } from '@/components/AuthLayout';
import { OAuthButtons, oauthConfigured } from '@/components/OAuthButtons';
import { Button, ErrorAlert, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { useT } from '@/lib/prefs';

function RegisterInner() {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api.auth('register', { fullName: String(f.get('fullName')).trim(), email: String(f.get('email')).trim(), password: String(f.get('password')) });
      // An invitation link brings people here with ?next=/join?invite=…; otherwise set up an organization.
      router.replace(next ? safeNext(next, '/onboarding') : '/onboarding');
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title={t('a.createAccount')}
      subtitle={t('a.createSub')}
      footer={
        <>
          {t('a.haveAccount')}{' '}
          <Link href={`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="link font-semibold">
            {t('auth.signIn')}
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <TextField label={t('a.fullName')} name="fullName" autoComplete="name" required maxLength={120} />
        <TextField label={t('auth.email')} name="email" type="email" autoComplete="email" required maxLength={254} />
        <TextField label={t('auth.password')} name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={200} hint={t('a.passwordHint')} />
        {error ? <ErrorAlert error={error} /> : null}
        <Button type="submit" loading={busy} className="w-full">
          {t('auth.signUp')}
        </Button>
      </form>
      {oauthConfigured && (
        <>
          <div className="my-5 flex items-center gap-3 text-sm text-muted">
            <span className="h-px flex-1 bg-line" />
            {t('a.or')}
            <span className="h-px flex-1 bg-line" />
          </div>
          <OAuthButtons onSignedIn={(isNew) => router.replace(isNew ? '/onboarding' : safeNext(next))} />
        </>
      )}
      <p className="mt-5 text-center text-sm text-muted">
        {t('a.tabPhone')}:{' '}
        <Link href="/login" className="link">
          {t('auth.signIn')}
        </Link>
      </p>
    </AuthLayout>
  );
}

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterInner />
    </Suspense>
  );
}
