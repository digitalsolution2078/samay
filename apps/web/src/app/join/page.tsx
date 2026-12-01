'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AuthLayout } from '@/components/AuthLayout';
import { Alert, Button, ErrorAlert, LinkButton, Loading } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useT } from '@/lib/prefs';
import { ORG_COOKIE } from '@/lib/session';

interface Preview {
  organization: { name: string; logoUrl: string | null };
  role: string;
}

function JoinInner() {
  const t = useT();
  const token = useSearchParams().get('invite') ?? '';
  const [preview, setPreview] = useState<Preview | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (token.length < 20) {
      setInvalid(true);
      return;
    }
    api
      .get<Preview>(`/v1/invitations/${encodeURIComponent(token)}`, { allowAnonymous: true })
      .then(setPreview)
      .catch(() => setInvalid(true));
    api
      .get('/v1/me', { allowAnonymous: true })
      .then(() => setSignedIn(true))
      .catch(() => setSignedIn(false));
  }, [token]);

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ orgId: string }>('/v1/invitations/accept', { token });
      document.cookie = `${ORG_COOKIE}=${r.orgId}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
      await api.patch('/v1/me/preferences', { lastOrgId: r.orgId, onboardingCompleted: true }).catch(() => undefined);
      window.location.href = '/app';
    } catch (e) {
      setError(e instanceof ApiError && e.status === 404 ? new ApiError(404, 'invalid', t('o.inviteInvalid')) : e);
      setBusy(false);
    }
  }

  if (invalid) {
    return (
      <AuthLayout title={t('o.inviteTitle')}>
        <Alert tone="danger">{t('o.inviteInvalid')}</Alert>
      </AuthLayout>
    );
  }
  if (!preview || signedIn === null) return <Loading />;
  const next = `/join?invite=${encodeURIComponent(token)}`;
  return (
    <AuthLayout title={t('o.inviteTitle')} subtitle={t('o.inviteBody', { org: preview.organization.name, role: preview.role })}>
      {signedIn ? (
        <div className="space-y-4">
          {error ? <ErrorAlert error={error} /> : null}
          <Button className="w-full" loading={busy} onClick={accept}>
            {t('o.acceptInvite')}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-muted">{t('o.signInToAccept')}</p>
          <LinkButton href={`/register?next=${encodeURIComponent(next)}`} className="w-full">
            {t('auth.signUp')}
          </LinkButton>
          <LinkButton href={`/login?next=${encodeURIComponent(next)}`} variant="secondary" className="w-full">
            {t('auth.signIn')}
          </LinkButton>
        </div>
      )}
    </AuthLayout>
  );
}

export default function JoinPage() {
  return (
    <Suspense>
      <JoinInner />
    </Suspense>
  );
}
