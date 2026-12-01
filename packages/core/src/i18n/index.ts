import { en, type MessageKey } from './en';
import { ne } from './ne';
import { toDevanagariDigits } from '../calendar/format';
import type { Locale } from '../calendar/format';

export type { MessageKey };
export const catalogs: Record<Locale, Record<MessageKey, string>> = { en, ne };

/** Translate with {placeholder} interpolation. Nepali output converts interpolated numbers to Devanagari digits. */
export function t(locale: Locale, key: MessageKey, vars?: Record<string, string | number>): string {
  const template = catalogs[locale]?.[key] ?? en[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const v = vars[name];
    if (v === undefined) return `{${name}}`;
    return locale === 'ne' && typeof v === 'number' ? toDevanagariDigits(v) : String(v);
  });
}

export function createTranslator(locale: Locale) {
  return (key: MessageKey, vars?: Record<string, string | number>) => t(locale, key, vars);
}
