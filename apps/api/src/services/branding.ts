import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DEFAULT_BRAND_COLOR, DEFAULT_ID_CARD_TEMPLATE, isIdCardTemplate, type IdCardTemplateId } from '@samay/core';
import { entitlements } from './orgs';

export const MAX_LOGO_BYTES = 256 * 1024;
export type LogoType = 'image/png' | 'image/jpeg' | 'image/webp';

export interface EffectiveBranding {
  /** True when the organization's plan includes custom branding. */
  enabled: boolean;
  brandColor: string;
  idCardTemplate: IdCardTemplateId;
  logoUrl: string | null;
}

/**
 * The branding a card or screen should actually use. When a paid plan lapses the saved choices are kept
 * (so they return on renewal) but cards fall back to the SAMAY defaults.
 */
export async function effectiveBranding(c: PoolClient, orgId: string, row?: { brand_color: string | null; id_card_template: string; logo_url: string | null }): Promise<EffectiveBranding> {
  const o = row ?? (await c.query('SELECT brand_color, id_card_template, logo_url FROM organizations WHERE id = $1', [orgId])).rows[0];
  const enabled = (await entitlements(c, orgId)).features.has('branding');
  if (!enabled || !o) return { enabled, brandColor: DEFAULT_BRAND_COLOR, idCardTemplate: DEFAULT_ID_CARD_TEMPLATE, logoUrl: null };
  return {
    enabled,
    brandColor: o.brand_color ?? DEFAULT_BRAND_COLOR,
    idCardTemplate: isIdCardTemplate(o.id_card_template) ? o.id_card_template : DEFAULT_ID_CARD_TEMPLATE,
    logoUrl: o.logo_url ?? null,
  };
}

/** Identify the image from its bytes; the declared content type is never trusted. */
export function sniffLogo(buf: Buffer): LogoType | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

export function logoHash(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

export function publicLogoUrl(apiBase: string, orgId: string, sha256: string): string {
  return `${apiBase.replace(/\/+$/, '')}/v1/public/orgs/${orgId}/logo?v=${sha256.slice(0, 12)}`;
}
