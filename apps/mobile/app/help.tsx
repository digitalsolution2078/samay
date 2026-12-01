import React from 'react';
import { useApp } from '../src/state/app';
import { Card, Screen, Txt } from '../src/ui/kit';

export default function Help() {
  const { t } = useApp();
  const sections = [
    ['x.help.privacyTitle', 'x.help.privacy'],
    ['x.help.offlineTitle', 'x.help.offline'],
    ['x.help.qrTitle', 'x.help.qr'],
    ['x.help.correctionTitle', 'x.help.correction'],
  ] as const;
  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {sections.map(([title, body]) => (
        <Card key={title}>
          <Txt variant="h2">{t(title)}</Txt>
          <Txt>{t(body)}</Txt>
        </Card>
      ))}
      <Card>
        <Txt>{t('x.help.contact')}</Txt>
        <Txt variant="muted">{t('sos.disclaimer')}</Txt>
      </Card>
      <Txt variant="small" center>
        {t('app.name')} — {t('app.tagline')} · {t('app.by')}
      </Txt>
    </Screen>
  );
}
