import React, { useEffect, useState } from 'react';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import type { InvitationPreview } from '../src/api/types';
import { useApp } from '../src/state/app';
import { errorText } from '../src/lib/errorText';
import { Banner, Button, Card, Loading, Screen, Txt } from '../src/ui/kit';

/**
 * Deep link target: samay://join?invite=<token>.
 * The token is remembered (SecureStore) across sign-in, previewed (GET /v1/invitations/:token) and accepted
 * (POST /v1/invitations/accept) only after the user confirms.
 */
export default function Join() {
  const params = useLocalSearchParams<{ invite?: string }>();
  const { t, api, session, onboarded, pendingInvite, setPendingInvite, refreshMe, selectOrg, colors } = useApp();
  const router = useRouter();
  const token = (typeof params.invite === 'string' ? params.invite : null) ?? pendingInvite;
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState<string | null>(null);

  useEffect(() => {
    if (token && token !== pendingInvite) void setPendingInvite(token);
  }, [token, pendingInvite, setPendingInvite]);

  useEffect(() => {
    if (!token || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return;
    api
      .invitation(token)
      .then(setPreview)
      .catch(() => setError(t('x.join.invite.invalid')));
  }, [api, token, t]);

  if (!token || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <Banner tone="danger" text={t('x.join.invite.invalid')} />
        <Button label={t('common.back')} variant="secondary" onPress={() => router.replace('/')} />
      </Screen>
    );
  }
  if (!onboarded) return <Redirect href="/onboarding" />;
  if (!session) return <Redirect href="/sign-in" />;

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.acceptInvitation(token);
      await setPendingInvite(null);
      await refreshMe();
      await selectOrg(r.orgId);
      setJoined(preview?.organization.name ?? '');
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  const dismiss = async () => {
    await setPendingInvite(null);
    router.replace('/');
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {joined !== null ? (
        <Card>
          <Txt variant="h2">{t('x.join.joined', { org: joined })}</Txt>
          <Button label={t('x.common.continue')} size="lg" onPress={() => router.replace('/(tabs)')} />
        </Card>
      ) : preview ? (
        <Card>
          <Txt variant="title">{t('x.join.invite.title')}</Txt>
          <Txt>{t('x.join.invite.body', { org: preview.organization.name, role: preview.role })}</Txt>
          <Button label={t('x.join.invite.accept')} size="lg" loading={busy} onPress={() => void accept()} />
          <Button label={t('common.cancel')} variant="ghost" onPress={() => void dismiss()} />
          {error ? <Txt color={colors.danger}>{error}</Txt> : null}
        </Card>
      ) : error ? (
        <>
          <Banner tone="danger" text={error} />
          <Button label={t('common.back')} variant="secondary" onPress={() => void dismiss()} />
        </>
      ) : (
        <Loading />
      )}
    </Screen>
  );
}
