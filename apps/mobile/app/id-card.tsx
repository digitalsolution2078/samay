import React, { useEffect, useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { create as createQr } from 'qrcode';
import { idCardOrientation, isIdCardTemplate, renderIdCardSvg, DEFAULT_ID_CARD_TEMPLATE } from '@samay/core';
import type { Branding, IdCard } from '../src/api/types';
import { errorText } from '../src/lib/errorText';
import { fmtDateKey } from '../src/lib/format';
import { useApp } from '../src/state/app';
import { Banner, Loading, Screen, Txt, spacing } from '../src/ui/kit';

/**
 * GET /v1/id-cards/me — rendered with the organization's chosen template and brand colour
 * (the same SVG renderer as the website). The QR encodes the public verifyUrl (revocable server-side).
 */
export default function IdCardScreen() {
  const { t, prefs, api, colors } = useApp();
  const { width } = useWindowDimensions();
  const [card, setCard] = useState<IdCard | null | undefined>(undefined);
  const [branding, setBranding] = useState<Branding | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .myIdCard()
      .then((r) => {
        setCard(r.card);
        setBranding(r.branding);
      })
      .catch((e: unknown) => setError(errorText(t, e)));
  }, [api, t]);

  const template = isIdCardTemplate(branding?.idCardTemplate) ? branding.idCardTemplate : DEFAULT_ID_CARD_TEMPLATE;
  const landscape = idCardOrientation(template) === 'landscape';

  const xml = useMemo(() => {
    if (!card) return null;
    const m = createQr(card.verifyUrl, { errorCorrectionLevel: 'M' }).modules;
    return renderIdCardSvg(
      {
        orgName: card.orgName,
        logoUrl: branding ? branding.logoUrl : card.logoUrl,
        fullName: card.fullName,
        designation: card.designation,
        department: card.department,
        employeeCode: card.employeeCode ?? '—',
        serial: card.serial,
        validUntil: card.validUntil ? fmtDateKey(card.validUntil.slice(0, 10), prefs) : null,
        photoUrl: card.photoUrl,
        qr: { size: m.size, data: m.data },
        labels: { title: t('nav.idCard'), code: t('x.profile.employeeCode'), validUntil: t('x.id.validLabel'), scan: t('x.id.scanShort') },
      },
      { template, brandColor: branding?.brandColor, uid: 'mine' },
    );
  }, [card, branding, template, prefs, t]);

  const avail = Math.min(width - spacing[4] * 2, 560);
  const cardW = landscape ? avail : Math.min(avail, 340);
  const cardH = landscape ? (cardW * 540) / 856 : (cardW * 856) / 540;

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {error ? <Banner tone="danger" icon="alert" text={error} /> : null}
      {card === undefined && !error ? <Loading /> : null}
      {card === null ? <Banner tone="info" text={t('x.id.none')} /> : null}
      {card && xml ? (
        <View style={{ alignItems: 'center', gap: spacing[3] }}>
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={`${t('nav.idCard')}: ${card.fullName}, ${card.orgName}`}
            style={{ width: cardW, height: cardH, borderRadius: 18, elevation: 4, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, backgroundColor: '#FFFFFF' }}
          >
            <SvgXml xml={xml} width={cardW} height={cardH} />
          </View>
          <Txt variant="small" center>
            {t('x.id.scanToVerify')}
          </Txt>
          <Txt variant="small" center color={colors.textMuted}>
            {t('x.id.serial', { serial: card.serial })}
          </Txt>
        </View>
      ) : null}
    </Screen>
  );
}
