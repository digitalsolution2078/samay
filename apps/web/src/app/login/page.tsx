'use client';

import Link from 'next/link';
import { Suspense, useCallback, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthLayout, safeNext } from '@/components/AuthLayout';
import { OAuthButtons, oauthConfigured } from '@/components/OAuthButtons';
import { Button, ErrorAlert, Tabs, TextField } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useT } from '@/lib/prefs';

function LoginInner() {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const [tab, setTab] = useState<'email' | 'phone'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [phone, setPhone] = useState('+977 ');
  const [otpSent, setOtpSent] = useState(false);

  const done = useCallback((isNew: boolean) => router.replace(isNew ? '/onboarding' : next), [router, next]);

  async function emailLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api.auth('login', { email: String(f.get('email')), password: String(f.get('password')) });
      done(false);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? new ApiError(401, 'invalid', t('auth.invalidCredentials')) : err);
      setBusy(false);
    }
  }

  async function requestOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/v1/auth/otp/request', { phone }, { allowAnonymous: true });
      setOtpSent(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const fullName = String(f.get('fullName') ?? '').trim();
      const res = await api.auth<{ user: { isNew: boolean } }>('otp/verify', { phone, code: String(f.get('code')).trim(), fullName: fullName || undefined });
      done(res.user.isNew);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title={t('a.welcomeBack')}
      subtitle={t('a.signInSub')}
      footer={
        <>
          {t('a.noAccount')}{' '}
          <Link href={`/register${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`} className="link font-semibold">
            {t('a.createAccount')}
          </Link>
        </>
      }
    >
      <Tabs
        value={tab}
        onChange={(v) => {
          setTab(v);
          setError(null);
        }}
        tabs={[
          { value: 'email', label: t('a.tabEmail') },
          { value: 'phone', label: t('a.tabPhone') },
        ]}
      />
      {tab === 'email' ? (
        <form onSubmit={emailLogin} className="space-y-4">
          <TextField label={t('auth.email')} name="email" type="email" autoComplete="email" required />
          <TextField label={t('auth.password')} name="password" type="password" autoComplete="current-password" required />
          <div className="text-right">
            <Link href="/forgot-password" className="link text-sm">
              {t('auth.forgotPassword')}
            </Link>
          </div>
          {error ? <ErrorAlert error={error} /> : null}
          <Button type="submit" loading={busy} className="w-full">
            {t('auth.signIn')}
          </Button>
        </form>
      ) : !otpSent ? (
        <form onSubmit={requestOtp} className="space-y-4">
          <TextField label={t('auth.phone')} name="phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required minLength={6} />
          {error ? <ErrorAlert error={error} /> : null}
          <Button type="submit" loading={busy} className="w-full">
            {t('auth.sendOtp')}
          </Button>
        </form>
      ) : (
        <form onSubmit={verifyOtp} className="space-y-4">
          <p className="text-sm text-muted">{t('a.codeSent', { phone })}</p>
          <TextField label={t('auth.otp')} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required />
          <TextField label={t('a.nameForNew')} name="fullName" autoComplete="name" optional />
          {error ? <ErrorAlert error={error} /> : null}
          <Button type="submit" loading={busy} className="w-full">
            {t('a.verifyCode')}
          </Button>
          <Button type="button" variant="ghost" className="w-full" onClick={() => setOtpSent(false)}>
            {t('a.changeNumber')}
          </Button>
        </form>
      )}
      {oauthConfigured && (
        <>
          <div className="my-5 flex items-center gap-3 text-sm text-muted">
            <span className="h-px flex-1 bg-line" />
            {t('a.or')}
            <span className="h-px flex-1 bg-line" />
          </div>
          <OAuthButtons onSignedIn={done} />
        </>
      )}
    </AuthLayout>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginInner />
    </Suspense>
  );
}
