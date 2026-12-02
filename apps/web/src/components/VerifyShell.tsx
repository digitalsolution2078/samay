import Link from 'next/link';
import { cookies } from 'next/headers';
import type { Locale } from '@samay/core';
import { translate, type TKey } from '@/i18n';
import { apiBaseUrl } from '@/lib/bff';

export async function pageLocale(): Promise<Locale> {
  return (await cookies()).get('samay_locale')?.value === 'ne' ? 'ne' : 'en';
}

export function tr(locale: Locale) {
  return (k: TKey, v?: Record<string, string | number>) => translate(locale, k, v);
}

/** Server-side call to a public API endpoint. Returns null on 404. */
export async function publicGet<T>(path: string): Promise<{ ok: true; data: T } | { ok: false; status: number }> {
  try {
    const r = await fetch(`${apiBaseUrl()}${path}`, { cache: 'no-store' });
    if (!r.ok) return { ok: false, status: r.status };
    return { ok: true, data: (await r.json()) as T };
  } catch {
    return { ok: false, status: 502 };
  }
}

export function VerifyShell({ locale, title, children }: { locale: Locale; title: string; children: React.ReactNode }) {
  const t = tr(locale);
  return (
    <div className="flex min-h-screen flex-col items-center px-4 py-8">
      <Link href={locale === 'ne' ? '/ne' : '/'} className="mb-6 inline-flex min-h-[48px] items-center gap-2 font-bold">
        <svg viewBox="0 0 64 64" width="30" height="30" aria-hidden="true">
          <rect width="64" height="64" rx="14" fill="var(--s-primary)" />
          <circle cx="32" cy="32" r="19" fill="none" stroke="#fff" strokeWidth="5" />
          <path d="M32 20v13l9 6" fill="none" stroke="var(--s-accent-400)" strokeWidth="5" strokeLinecap="round" />
        </svg>
        {t('brand.name')}
      </Link>
      <main id="main" className="card w-full max-w-md p-6">
        <h1 className="mb-4 text-xl font-bold">{title}</h1>
        {children}
      </main>
    </div>
  );
}
