import React, { useState } from 'react';
import type { Prefs } from '../src/lib/format';
import { useApp } from '../src/state/app';
import { Banner, Card, Screen, Segmented, ToggleRow } from '../src/ui/kit';

/** Language, calendar, time format, numerals, theme → saved on the phone and PATCH /v1/me/preferences. */
export default function Settings() {
  const { t, prefs, setPrefs } = useApp();
  const [status, setStatus] = useState<'saved' | 'local' | null>(null);
  const update = async (patch: Partial<Prefs>) => {
    const ok = await setPrefs(patch);
    setStatus(ok ? 'saved' : 'local');
  };
  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Card>
        <Segmented
          label={t('onboarding.language')}
          value={prefs.locale}
          onChange={(v) => void update({ locale: v })}
          options={[
            { value: 'en', label: t('x.onboarding.language.en') },
            { value: 'ne', label: t('x.onboarding.language.ne') },
          ]}
        />
        <Segmented
          label={t('onboarding.calendar')}
          value={prefs.calendar}
          onChange={(v) => void update({ calendar: v })}
          options={[
            { value: 'BS', label: t('onboarding.calendar.bs') },
            { value: 'AD', label: t('onboarding.calendar.ad') },
          ]}
        />
        <ToggleRow label={t('x.settings.secondaryCalendar')} value={prefs.showSecondaryCalendar} onChange={(v) => void update({ showSecondaryCalendar: v })} />
        <Segmented
          label={t('onboarding.timeFormat')}
          value={prefs.timeFormat}
          onChange={(v) => void update({ timeFormat: v })}
          options={[
            { value: '12h', label: t('onboarding.timeFormat.12') },
            { value: '24h', label: t('onboarding.timeFormat.24') },
          ]}
        />
        <Segmented
          label={t('x.settings.numerals')}
          value={prefs.numerals}
          onChange={(v) => void update({ numerals: v })}
          options={[
            { value: 'auto', label: t('x.settings.numerals.auto') },
            { value: 'latin', label: t('x.settings.numerals.latin') },
            { value: 'devanagari', label: t('x.settings.numerals.devanagari') },
          ]}
        />
        <Segmented
          label={t('x.settings.theme')}
          value={prefs.theme}
          onChange={(v) => void update({ theme: v })}
          options={[
            { value: 'system', label: t('x.settings.theme.system') },
            { value: 'light', label: t('x.settings.theme.light') },
            { value: 'dark', label: t('x.settings.theme.dark') },
          ]}
        />
      </Card>
      {status === 'saved' ? <Banner tone="success" icon="check" text={t('x.settings.saved')} /> : null}
      {status === 'local' ? <Banner tone="warning" icon="cloudOff" text={t('x.settings.savedLocally')} /> : null}
    </Screen>
  );
}
