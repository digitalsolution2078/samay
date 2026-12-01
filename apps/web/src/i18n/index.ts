import { catalogs, t as coreT, toDevanagariDigits, type Locale, type MessageKey } from '@samay/core';
import { W, type WebKey } from './web';

export type TKey = MessageKey | WebKey;
export type Vars = Record<string, string | number>;
export type Translate = (key: TKey, vars?: Vars) => string;

/**
 * Translate a key from the shared @samay/core catalog (employee workflows) or the web-only
 * catalog (admin, landing). Numbers interpolated in Nepali use Devanagari digits.
 */
export function translate(locale: Locale, key: TKey, vars?: Vars): string {
  const entry = (W as Record<string, readonly [string, string]>)[key];
  if (!entry) return coreT(locale, key as MessageKey, vars);
  const template = locale === 'ne' ? entry[1] : entry[0];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const v = vars[name];
    if (v === undefined) return `{${name}}`;
    return locale === 'ne' && typeof v === 'number' ? toDevanagariDigits(v) : String(v);
  });
}

export function hasKey(key: string): key is TKey {
  return key in W || key in catalogs.en;
}
