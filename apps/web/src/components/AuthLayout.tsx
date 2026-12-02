'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { usePrefs } from '@/lib/prefs';
import { Logo } from './ui';

export function AuthLayout({ title, subtitle, children, footer, wide }: { title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const { locale, setLocale, t } = usePrefs();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between px-4 py-3">
        <Link href={locale === 'ne' ? '/ne' : '/'} aria-label={t('brand.full')} className="inline-flex min-h-[48px] items-center">
          <Logo />
        </Link>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLocale(locale === 'ne' ? 'en' : 'ne')} lang={locale === 'ne' ? 'en' : 'ne'}>
          {locale === 'ne' ? 'English' : 'नेपाली'}
        </button>
      </header>
      <main id="main" className="flex flex-1 items-start justify-center px-4 pt-4 pb-16 sm:items-center sm:pt-0">
        <div className={wide ? 'w-full max-w-2xl' : 'w-full max-w-md'}>
          <div className="card p-6 sm:p-8">
            <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
            {subtitle && <p className="mt-1 text-muted">{subtitle}</p>}
            <div className="mt-6">{children}</div>
          </div>
          {footer && <div className="mt-5 text-center text-sm">{footer}</div>}
        </div>
      </main>
    </div>
  );
}

/** Only allow same-site relative redirects after sign-in. */
export function safeNext(next: string | null, fallback = '/app'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\') || next.startsWith('/api/')) return fallback;
  return next;
}
