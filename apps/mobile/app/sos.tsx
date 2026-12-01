import React, { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import type { SosResponse } from '../src/api/types';
import { errorText } from '../src/lib/errorText';
import { getLocationPermission, readFix, requestLocationPermission } from '../src/platform/location';
import { useApp } from '../src/state/app';
import { Banner, Button, Card, Field, Screen, ToggleRow, Txt, radius, spacing } from '../src/ui/kit';

const HOLD_MS = 3000;

/**
 * SOS: press and hold for 3 seconds. Location is OFF by default and requested only if the employee turns on
 * "share my location" for this alert. SAMAY is not an emergency service — the disclaimer is always visible.
 */
export default function Sos() {
  const { t, api, colors } = useApp();
  const [share, setShare] = useState(false);
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState(0);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ res: SosResponse; location: 'shared' | 'not_shared' | 'failed'; accuracy?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const started = useRef(0);

  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );

  const send = async () => {
    setSending(true);
    setError(null);
    let location: { lat: number; lng: number; accuracyM: number } | undefined;
    let locState: 'shared' | 'not_shared' | 'failed' = 'not_shared';
    if (share) {
      try {
        let perm = await getLocationPermission();
        if (perm === 'undetermined') perm = await requestLocationPermission();
        if (perm === 'granted' || perm === 'approximate') {
          const f = await readFix(10_000);
          location = { lat: f.lat, lng: f.lng, accuracyM: Math.round(f.accuracyM ?? 9999) };
          locState = 'shared';
        } else locState = 'failed';
      } catch {
        locState = 'failed';
      }
    }
    try {
      const res = await api.sendSos({ message: message.trim() || undefined, shareLocation: share && !!location, location });
      setResult({ res, location: locState, accuracy: location?.accuracyM });
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setSending(false);
    }
  };

  const onPressIn = () => {
    if (sending) return;
    started.current = Date.now();
    setProgress(0);
    timer.current = setInterval(() => {
      const p = Math.min(1, (Date.now() - started.current) / HOLD_MS);
      setProgress(p);
      if (p >= 1) {
        if (timer.current) clearInterval(timer.current);
        timer.current = null;
        void send();
      }
    }, 50);
  };
  const onPressOut = () => {
    if (timer.current) {
      clearInterval(timer.current);
      timer.current = null;
      setProgress(0);
    }
  };

  const secondsLeft = Math.ceil((1 - progress) * (HOLD_MS / 1000));

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Banner tone="warning" icon="alert" text={t('sos.disclaimer')} />
      {result ? (
        <Card>
          {result.res.deliveredTo > 0 ? (
            <Banner tone="success" icon="check" text={t('sos.sent', { count: result.res.deliveredTo })} />
          ) : (
            <Banner tone="danger" icon="alert" text={t('x.sos.noReceivers')} />
          )}
          <Txt>
            {result.location === 'shared'
              ? t('x.sos.locationShared', { meters: result.accuracy ?? 0 })
              : result.location === 'failed'
                ? t('x.sos.locationFailed')
                : t('x.sos.locationNotShared')}
          </Txt>
          {result.res.emergencyContact ? <Txt>{t('x.sos.emergencyContact', { contact: result.res.emergencyContact })}</Txt> : null}
          <Button label={t('x.sos.again')} variant="ghost" onPress={() => setResult(null)} />
        </Card>
      ) : (
        <>
          <Card>
            <ToggleRow label={t('sos.shareLocation')} hint={t('x.sos.locationOffHint')} value={share} onChange={setShare} />
            <Field label={t('x.sos.message')} value={message} onChangeText={setMessage} maxLength={500} multiline />
          </Card>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('sos.hold')}
            accessibilityHint={t('sos.disclaimer')}
            onPressIn={onPressIn}
            onPressOut={onPressOut}
            disabled={sending}
            style={{ height: 160, borderRadius: radius.xl, backgroundColor: colors.danger, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
          >
            <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${progress * 100}%`, backgroundColor: 'rgba(0,0,0,0.25)' }} />
            <Text style={{ color: '#FFFFFF', fontSize: 36, fontWeight: '800' }}>{t('x.sos.label')}</Text>
            <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '600', textAlign: 'center', paddingHorizontal: spacing[4] }}>
              {sending ? t('x.sos.sending') : progress > 0 ? t('x.sos.holding', { seconds: secondsLeft }) : t('sos.hold')}
            </Text>
          </Pressable>
          {error ? <Banner tone="danger" icon="alert" text={`${error} ${t('sos.notSent')}`} /> : null}
        </>
      )}
      <Card>
        <Button label={t('x.sos.police')} variant="secondary" onPress={() => void Linking.openURL('tel:100')} />
        <Button label={t('x.sos.ambulance')} variant="secondary" onPress={() => void Linking.openURL('tel:102')} />
        <Button label={t('x.sos.fire')} variant="secondary" onPress={() => void Linking.openURL('tel:101')} />
      </Card>
    </Screen>
  );
}
