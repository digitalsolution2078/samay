/**
 * Turn any thrown error into a localized sentence. Pure (takes the translator).
 * Lookup order: attendance error map → domain-specific extras (leave/correction/join/auth) → core `errors.*` →
 * the server's own (English) message → generic error.
 */
import { catalogs } from '@samay/core';
import { ApiError, NetworkError } from '../api/client';
import { describeError, KNOWN_ERROR_CODES } from '../attendance/errors';
import type { TKey, Translate } from '../i18n';
import { extraEn } from '../i18n/extra';

const known = new Set(KNOWN_ERROR_CODES);
const isKey = (k: string): k is TKey => k in extraEn || k in catalogs.en;

export function errorText(t: Translate, e: unknown, context?: 'login' | 'otp'): string {
  if (e instanceof NetworkError) return t('x.err.network');
  if (e instanceof ApiError) {
    if (e.status === 401 && context === 'login') return t('auth.invalidCredentials');
    if (e.status === 401 && context === 'otp') return t('x.auth.otpInvalid');
    if (e.status === 429) return t('auth.tooManyAttempts');
    if (known.has(e.code)) {
      const info = describeError(e.code, e.details);
      return t(info.key, info.vars);
    }
    for (const prefix of ['x.leave.err.', 'x.corr.err.', 'x.join.err.', 'x.auth.err.', 'errors.']) {
      const k = `${prefix}${e.code}`;
      if (isKey(k)) return t(k);
    }
    if (e.code === 'not_found') return t('errors.not_found');
    return e.message || t('common.error');
  }
  return t('common.error');
}
