/**
 * Translator used by every screen: core catalogs (`t` from @samay/core) + mobile extras.
 * Pure — no React here; the React hook lives in src/state/app.tsx.
 */
import { type Locale, type MessageKey, t as coreT, toDevanagariDigits } from '@samay/core';
import { type ExtraKey, extraEn, extraNe } from './extra';

export type TKey = MessageKey | ExtraKey;
export type Vars = Record<string, string | number>;
export type Translate = (key: TKey, vars?: Vars) => string;

const isExtra = (k: string): k is ExtraKey => k in extraEn;

/** Same interpolation rules as core `t`: in Nepali, numeric vars are rendered with Devanagari digits. */
export function translate(locale: Locale, key: TKey, vars?: Vars): string {
  if (!isExtra(key)) return coreT(locale, key, vars);
  const template = (locale === 'ne' ? extraNe[key] : undefined) ?? extraEn[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const v = vars[name];
    if (v === undefined) return `{${name}}`;
    return locale === 'ne' && typeof v === 'number' ? toDevanagariDigits(v) : String(v);
  });
}

export function createT(locale: Locale): Translate {
  return (key, vars) => translate(locale, key, vars);
}
