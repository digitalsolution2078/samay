'use client';

import { useState } from 'react';
import type { Locale } from '@samay/core';
import { translate, type TKey } from '@/i18n';
import { api, ApiError } from '@/lib/api';

export function EnterpriseForm({ locale }: { locale: Locale }) {
  const t = (k: TKey) => translate(locale, k);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const count = Number(f.get('employeeCount'));
    setState('sending');
    setError(null);
    try {
      await api.post(
        '/v1/enterprise-inquiries',
        {
          name: String(f.get('name') ?? ''),
          email: String(f.get('email') ?? ''),
          phone: String(f.get('phone') ?? '') || undefined,
          company: String(f.get('company') ?? ''),
          employeeCount: Number.isFinite(count) && count > 0 ? count : undefined,
          message: String(f.get('message') ?? '') || undefined,
          // Honeypot: real users never see or fill this field.
          website: String(f.get('website') ?? '') || undefined,
        },
        { allowAnonymous: true },
      );
      setState('sent');
    } catch (err) {
      setState('idle');
      setError(err instanceof ApiError && err.code !== 'validation' ? err.message : translate(locale, 'errors.validation'));
    }
  }

  if (state === 'sent') {
    return (
      <div role="status" className="card flex items-center p-6 text-lg font-semibold text-success">
        {t('l.enterprise.sent')}
      </div>
    );
  }

  const field = 'input mt-1';
  return (
    <form onSubmit={onSubmit} className="card space-y-4 p-5" noValidate={false}>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="field-label">{t('l.enterprise.name')}</span>
          <input name="name" required minLength={2} maxLength={120} autoComplete="name" className={field} />
        </label>
        <label className="block">
          <span className="field-label">{t('l.enterprise.company')}</span>
          <input name="company" required minLength={2} maxLength={160} autoComplete="organization" className={field} />
        </label>
        <label className="block">
          <span className="field-label">{translate(locale, 'auth.email')}</span>
          <input name="email" type="email" required maxLength={254} autoComplete="email" className={field} />
        </label>
        <label className="block">
          <span className="field-label">{translate(locale, 'auth.phone')}</span>
          <input name="phone" type="tel" maxLength={20} autoComplete="tel" placeholder="+977 98XXXXXXXX" className={field} />
        </label>
        <label className="block sm:col-span-2">
          <span className="field-label">{t('l.enterprise.count')}</span>
          <input name="employeeCount" type="number" min={1} max={1000000} inputMode="numeric" className={field} />
        </label>
      </div>
      <label className="block">
        <span className="field-label">{t('l.enterprise.message')}</span>
        <textarea name="message" maxLength={2000} rows={4} className={field} />
      </label>
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {error && (
        <p role="alert" className="font-medium text-danger">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary w-full" disabled={state === 'sending'}>
        {t('l.enterprise.send')}
      </button>
    </form>
  );
}
