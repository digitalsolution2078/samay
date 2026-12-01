'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import type { TKey } from '@/i18n';
import { Alert, Button, cx, Loading, Logo } from '@/components/ui';
import { usePrefs } from '@/lib/prefs';
import { signOut, useMe } from '@/lib/session';

const NAV: Array<[string, TKey]> = [
  ['/platform', 'pf.metrics'],
  ['/platform/orgs', 'pf.orgs'],
  ['/platform/plans', 'pf.plans'],
  ['/platform/inquiries', 'pf.inquiries'],
  ['/platform/calendar', 'pf.calendar'],
  ['/platform/holidays', 'pf.holidays'],
  ['/platform/audit', 'pf.audit'],
];

/** Digital Solution staff console. The API enforces platform roles on every endpoint. */
export default function PlatformLayout({ children }: { children: ReactNode }) {
  const { t, locale, setLocale } = usePrefs();
  const { me, error } = useMe();
  const pathname = usePathname();
  if (error) return <div className="p-6"><Alert tone="danger">{error.message}</Alert></div>;
  if (!me) return <Loading />;
  if (!me.user.platformRole) {
    return (
      <div className="mx-auto max-w-md space-y-4 p-6">
        <Alert tone="warning">{t('pf.notAllowed')}</Alert>
        <Link href="/app" className="link">{t('pf.backToApp')}</Link>
      </div>
    );
  }
  return (
    <div className="min-h-screen">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2">
        <div className="flex items-center gap-3">
          <Logo />
          <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-white">{t('pf.title')}</span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setLocale(locale === 'ne' ? 'en' : 'ne')}>{locale === 'ne' ? 'English' : 'नेपाली'}</Button>
          <Link href="/app" className="btn btn-secondary btn-sm">{t('pf.backToApp')}</Link>
          <Button variant="ghost" size="sm" onClick={() => void signOut()}>{t('auth.signOut')}</Button>
        </div>
      </header>
      <nav aria-label={t('pf.title')} className="flex gap-1 overflow-x-auto border-b border-line bg-surface px-3">
        {NAV.map(([href, k]) => {
          const active = href === '/platform' ? pathname === href : pathname.startsWith(href);
          return (
            <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={cx('flex min-h-[48px] items-center border-b-2 px-3 font-semibold whitespace-nowrap', active ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-fg')}>
              {t(k)}
            </Link>
          );
        })}
      </nav>
      <main id="main" className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
