import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { useApp } from '../src/state/app';
import { ApiError } from '../src/api/client';
import { errorText } from '../src/lib/errorText';
import { Banner, Button, Card, Field, Screen, Txt } from '../src/ui/kit';

/** In-app account deletion (required by Google Play for apps with account creation). Calls DELETE /v1/me. */
export default function DeleteAccount() {
  const { t, api, signOut, colors } = useApp();
  const router = useRouter();
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.deleteAccount();
      await signOut({ remote: false });
      router.replace('/sign-in');
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'owner_cannot_delete' ? t('x.delete.ownerBlocked') : errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Banner tone="warning" icon="alert" text={t('x.delete.body')} />
      <Card>
        <Txt variant="muted">{t('x.delete.owner')}</Txt>
        <Field label={t('x.delete.type')} value={confirm} onChangeText={setConfirm} autoCapitalize="characters" autoCorrect={false} />
        <Button label={t('x.delete.button')} variant="danger" size="lg" loading={busy} disabled={confirm.trim() !== 'DELETE'} onPress={() => void remove()} />
        {error ? (
          <Txt color={colors.danger} accessibilityRole="alert">
            {error}
          </Txt>
        ) : null}
      </Card>
    </Screen>
  );
}
