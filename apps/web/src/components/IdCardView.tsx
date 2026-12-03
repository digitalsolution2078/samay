'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { idCardOrientation, isIdCardTemplate, renderIdCardSvg, DEFAULT_ID_CARD_TEMPLATE, type IdCardData, type IdCardQr } from '@samay/core';
import { cx } from './ui';

/** QR modules for the card renderer (the `qrcode` package is loaded lazily, as on the rest of the site). */
export function useQrModules(value: string | null | undefined): IdCardQr | null {
  const [qr, setQr] = useState<IdCardQr | null>(null);
  useEffect(() => {
    if (!value) return setQr(null);
    let alive = true;
    void import('qrcode').then((QR) => {
      const m = QR.create(value, { errorCorrectionLevel: 'M' }).modules;
      if (alive) setQr({ size: m.size, data: m.data });
    });
    return () => {
      alive = false;
    };
  }, [value]);
  return qr;
}

/**
 * Renders a branded ID card. The SVG comes from @samay/core, which escapes all text and only accepts
 * http(s)/data-image URLs, so injecting it is safe.
 * `print` sizes the card at the real CR80 size (85.6 × 54 mm) when printed.
 */
export function IdCardView({ data, template, brandColor, label, className, print }: { data: IdCardData; template?: string | null; brandColor?: string | null; label: string; className?: string; print?: boolean }) {
  const uid = 'c' + useId().replace(/[^A-Za-z0-9]/g, '');
  const tpl = isIdCardTemplate(template) ? template : DEFAULT_ID_CARD_TEMPLATE;
  const svg = useMemo(() => renderIdCardSvg(data, { template: tpl, brandColor, uid }), [data, tpl, brandColor, uid]);
  const landscape = idCardOrientation(tpl) === 'landscape';
  return (
    <div
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      className={cx(
        'w-full [&>svg]:block [&>svg]:h-auto [&>svg]:w-full [&>svg]:drop-shadow-md print:[&>svg]:drop-shadow-none',
        print && (landscape ? 'print:!w-[85.6mm]' : 'print:!w-[54mm]'),
        className,
      )}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function isLandscapeTemplate(template: string | null | undefined): boolean {
  return idCardOrientation(isIdCardTemplate(template) ? template : DEFAULT_ID_CARD_TEMPLATE) === 'landscape';
}
