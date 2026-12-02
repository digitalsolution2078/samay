import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import type { IdCard } from '../src/api/types';
import { errorText } from '../src/lib/errorText';
import { fmtDateKey } from '../src/lib/format';
import { useApp } from '../src/state/app';
import { SamayMark } from '../src/ui/icons';
import { Banner, Card, Loading, Screen, Txt, radius, spacing } from '../src/ui/kit';

/** GET /v1/id-cards/me — the QR encodes the public verifyUrl (revocable server-side). */
export default function IdCardScreen() {
  const { t, prefs, api, colors } = useApp();
  const [card, setCard] = useState<IdCard | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .myIdCard()
      .then((r) => setCard(r.card))
      .catch((e: unknown) => setError(errorText(t, e)));
  }, [api, t]);

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {error ? <Banner tone="danger" icon="alert" text={error} /> : null}
      {card === undefined && !error ? <Loading /> : null}
      {card === null ? <Banner tone="info" text={t('x.id.none')} /> : null}
      {card ? (
        <Card style={{ alignItems: 'center', gap: spacing[3], borderRadius: radius.xl }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2], alignSelf: 'stretch' }}>
            <SamayMark size={32} />
            <Txt variant="h2" style={{ flex: 1 }}>
              {card.orgName}
            </Txt>
          </View>
          <Txt variant="title" center>
            {card.fullName}
          </Txt>
          {card.designation ? <Txt variant="muted">{card.designation}</Txt> : null}
          {card.department ? <Txt variant="muted">{card.department}</Txt> : null}
          {card.employeeCode ? <Txt>{card.employeeCode}</Txt> : null}
          <View style={{ backgroundColor: '#FFFFFF', padding: spacing[3], borderRadius: radius.md }}>
            <QRCode value={card.verifyUrl} size={200} backgroundColor="#FFFFFF" color="#000000" ecl="M" />
          </View>
          <Txt variant="small">{t('x.id.scanToVerify')}</Txt>
          <Txt variant="small">{t('x.id.serial', { serial: card.serial })}</Txt>
          {card.validUntil ? <Txt variant="small">{t('x.id.validUntil', { date: fmtDateKey(card.validUntil.slice(0, 10), prefs) })}</Txt> : null}
          <Txt variant="small" color={colors.textMuted}>
            {t('app.name')} — {t('app.tagline')}
          </Txt>
        </Card>
      ) : null}
    </Screen>
  );
}
