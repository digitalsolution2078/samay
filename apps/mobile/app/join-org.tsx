import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { useApp } from '../src/state/app';
import { errorText } from '../src/lib/errorText';
import { Banner, Button, Card, Field, Screen, Txt } from '../src/ui/kit';

/** Join by organization code (always needs admin approval). Creating organizations happens on the web. */
export default function JoinOrg() {
  const { t, api, me, refreshMe, signOut, colors } = useApp();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const valid = /^[A-Z0-9]{6,12}$/.test(code.trim().toUpperCase());
  const pending = me?.pendingJoinRequests ?? 0;

  const send = async () => {
    // An invitation link pasted here (https://…/join?invite=… or samay://join?invite=…) is handled as an invite.
    const link = /invite=([A-Za-z0-9_-]{20,100})/.exec(code);
    if (link) {
      router.push({ pathname: '/join', params: { invite: link[1]! } });
      return;
    }
    if (!valid) {
      setError(t('x.join.invalidCode'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api.joinByCode(code.trim().toUpperCase());
      setSentTo(r.organization.name);
      await refreshMe();
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  const check = async () => {
    setBusy(true);
    const m = await refreshMe();
    setBusy(false);
    if (m && m.organizations.length > 0) router.replace('/(tabs)');
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Txt variant="title">{t('x.join.title')}</Txt>
      <Txt variant="muted">{t('x.join.codeHelp')}</Txt>
      {sentTo || pending > 0 ? (
        <Card>
          <Txt variant="h2">{t('x.join.pendingTitle')}</Txt>
          <Txt>{sentTo ? t('onboarding.joinPending') : t('x.join.pendingCount', { count: pending })}</Txt>
          {sentTo ? <Txt variant="muted">{sentTo}</Txt> : null}
          <Button label={t('x.join.checkAgain')} variant="secondary" icon="sync" loading={busy} onPress={() => void check()} />
        </Card>
      ) : null}
      <Card>
        <Field
          label={t('onboarding.joinCode')}
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder={t('x.join.codePlaceholder')}
          maxLength={300}
        />
        <Button label={t('x.join.send')} size="lg" loading={busy} disabled={!code} onPress={() => void send()} />
        {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      </Card>
      <Banner tone="info" icon="help" text={t('x.onboarding.createOrgHint')} />
      <Button label={t('auth.signOut')} variant="ghost" icon="logout" onPress={() => void signOut().then(() => router.replace('/sign-in'))} />
    </Screen>
  );
}
