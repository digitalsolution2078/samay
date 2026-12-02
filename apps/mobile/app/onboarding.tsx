import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { localDateKey, DEFAULT_TIMEZONE } from '@samay/core';
import { useApp } from '../src/state/app';
import { fmtDateKey, fmtTime, otherCalendar } from '../src/lib/format';
import { SamayMark } from '../src/ui/icons';
import { Banner, Button, Card, Screen, Segmented, Txt, spacing } from '../src/ui/kit';

/** Language, calendar and time format first — before sign-in — so every later screen is already in the right language. */
export default function Onboarding() {
  const { t, prefs, setPrefs, completeOnboarding, session } = useApp();
  const router = useRouter();
  const now = new Date();
  const today = localDateKey(now, DEFAULT_TIMEZONE);

  const done = async () => {
    await completeOnboarding();
    router.replace(session ? '/' : '/sign-in');
  };

  return (
    <Screen edges={['top', 'bottom', 'left', 'right']}>
      <View style={{ alignItems: 'center', gap: spacing[2], marginTop: spacing[6] }}>
        <SamayMark size={72} />
        <Txt variant="title" center>
          {t('onboarding.welcome')}
        </Txt>
        <Txt variant="muted" center>
          {t('app.name')} — {t('app.tagline')}
        </Txt>
        <Txt variant="small" center>
          {t('x.onboarding.subtitle')}
        </Txt>
      </View>

      <Card>
        <Segmented
          label={t('onboarding.language')}
          value={prefs.locale}
          onChange={(v) => void setPrefs({ locale: v })}
          options={[
            { value: 'en', label: t('x.onboarding.language.en') },
            { value: 'ne', label: t('x.onboarding.language.ne') },
          ]}
        />
        <Segmented
          label={t('onboarding.calendar')}
          value={prefs.calendar}
          onChange={(v) => void setPrefs({ calendar: v })}
          options={[
            { value: 'BS', label: t('onboarding.calendar.bs') },
            { value: 'AD', label: t('onboarding.calendar.ad') },
          ]}
        />
        <Segmented
          label={t('onboarding.timeFormat')}
          value={prefs.timeFormat}
          onChange={(v) => void setPrefs({ timeFormat: v })}
          options={[
            { value: '12h', label: t('onboarding.timeFormat.12') },
            { value: '24h', label: t('onboarding.timeFormat.24') },
          ]}
        />
        <Txt variant="muted">
          {t('x.onboarding.preview', { date: fmtDateKey(today, prefs) })} · {fmtDateKey(today, prefs, otherCalendar(prefs.calendar))} ·{' '}
          {fmtTime(now, DEFAULT_TIMEZONE, prefs)}
        </Txt>
      </Card>

      <Banner tone="info" icon="help" text={t('x.onboarding.createOrgHint')} />
      <Button label={t('x.common.continue')} size="lg" onPress={() => void done()} />
      <Txt variant="small" center>
        {t('app.by')}
      </Txt>
    </Screen>
  );
}
