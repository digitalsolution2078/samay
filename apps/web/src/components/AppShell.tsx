'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import type { Permission } from '@samay/core';
import type { TKey } from '@/i18n';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import { api } from '@/lib/api';
import { Icon, type IconName } from './icons';
import { Alert, Button, cx, Logo } from './ui';

interface NavItem {
  href: string;
  label: TKey;
  icon: IconName;
  perm?: Permission | Permission[];
  employeeOnly?: boolean;
  exact?: boolean;
}

const MY_WORK: NavItem[] = [
  { href: '/app/me', label: 'shell.today', icon: 'clock', employeeOnly: true, exact: true },
  { href: '/app/me/history', label: 'shell.history', icon: 'history', employeeOnly: true },
  { href: '/app/me/leave', label: 'shell.myLeave', icon: 'leave', employeeOnly: true },
  { href: '/app/me/corrections', label: 'shell.myCorrections', icon: 'edit', employeeOnly: true },
  { href: '/app/me/id-card', label: 'shell.myIdCard', icon: 'card', employeeOnly: true },
  { href: '/app/me/certificates', label: 'shell.myCertificates', icon: 'award', employeeOnly: true },
  { href: '/app/me/sos', label: 'nav.sos', icon: 'alert', employeeOnly: true },
];

const MANAGE: NavItem[] = [
  { href: '/app/overview', label: 'nav.overview', icon: 'home', perm: 'attendance.read' },
  { href: '/app/live', label: 'nav.live', icon: 'activity', perm: 'attendance.read' },
  { href: '/app/employees', label: 'nav.employees', icon: 'users', perm: 'employees.read' },
  { href: '/app/branches', label: 'nav.branches', icon: 'building', perm: ['branches.read', 'branches.manage'] },
  { href: '/app/departments', label: 'nav.departments', icon: 'layers', perm: 'departments.manage' },
  { href: '/app/teams', label: 'nav.teams', icon: 'team', perm: 'departments.manage' },
  { href: '/app/shifts', label: 'nav.shifts', icon: 'calendar', perm: 'shifts.manage' },
  { href: '/app/attendance', label: 'shell.attendanceAdmin', icon: 'check', perm: ['attendance.read', 'attendance.review', 'attendance.manual'] },
  { href: '/app/leave', label: 'nav.leave', icon: 'leave', perm: ['leave.read', 'leave.approve', 'leave.manage'] },
  { href: '/app/corrections', label: 'nav.regularization', icon: 'edit', perm: 'corrections.approve' },
  { href: '/app/holidays', label: 'nav.holidays', icon: 'sun', perm: 'holidays.manage' },
  { href: '/app/reports', label: 'nav.reports', icon: 'chart', perm: 'reports.read' },
];

const ADMIN: NavItem[] = [
  { href: '/app/id-cards', label: 'shell.idCards', icon: 'card', perm: 'idcards.manage' },
  { href: '/app/branding', label: 'brand.nav', icon: 'palette', perm: 'org.manage' },
  { href: '/app/certificates', label: 'nav.certificates', icon: 'award', perm: 'certificates.manage' },
  { href: '/app/devices', label: 'nav.devices', icon: 'device', perm: 'devices.manage' },
  { href: '/app/integrations', label: 'nav.integrations', icon: 'plug', perm: 'integrations.manage' },
  { href: '/app/api-docs', label: 'apidocs.nav', icon: 'list', perm: 'integrations.manage' },
  { href: '/app/billing', label: 'nav.billing', icon: 'wallet', perm: 'billing.read' },
  { href: '/app/settings', label: 'nav.orgSettings', icon: 'settings' },
  { href: '/app/help', label: 'nav.help', icon: 'help' },
];

function NavGroup({ title, items, onNavigate }: { title: TKey; items: NavItem[]; onNavigate: () => void }) {
  const { t } = usePrefs();
  const pathname = usePathname();
  const { can, isEmployee } = useSession();
  const visible = items.filter((i) => (!i.perm || can(i.perm)) && (!i.employeeOnly || isEmployee));
  if (!visible.length) return null;
  return (
    <div className="mb-4">
      <p className="px-3 pb-1 text-xs font-semibold tracking-wide text-muted uppercase">{t(title)}</p>
      <ul>
        {visible.map((i) => {
          const active = i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(i.href + '/');
          return (
            <li key={i.href}>
              <Link
                href={i.href}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                className={cx('flex min-h-[44px] items-center gap-3 rounded-md px-3 font-medium', active ? 'bg-brand-50 text-brand-700' : 'text-fg hover:bg-surface-alt')}
              >
                <Icon name={i.icon} />
                {t(i.label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Toggles() {
  const { t, locale, setLocale, calendar, setCalendar } = usePrefs();
  const btn = (active: boolean) => cx('min-h-[40px] min-w-[44px] px-2.5 text-sm font-semibold', active ? 'bg-primary text-on-primary' : 'bg-surface text-fg hover:bg-surface-alt');
  return (
    <div className="flex items-center gap-2">
      <div role="group" aria-label={t('shell.language')} className="flex overflow-hidden rounded-md border border-line">
        <button type="button" className={btn(locale === 'en')} aria-pressed={locale === 'en'} onClick={() => setLocale('en')} lang="en">
          EN
        </button>
        <button type="button" className={btn(locale === 'ne')} aria-pressed={locale === 'ne'} onClick={() => setLocale('ne')} lang="ne">
          ने
        </button>
      </div>
      <div role="group" aria-label={t('shell.calendar')} className="flex overflow-hidden rounded-md border border-line">
        <button type="button" className={btn(calendar === 'BS')} aria-pressed={calendar === 'BS'} onClick={() => setCalendar('BS')}>
          {t('c.bs')}
        </button>
        <button type="button" className={btn(calendar === 'AD')} aria-pressed={calendar === 'AD'} onClick={() => setCalendar('AD')}>
          {t('c.ad')}
        </button>
      </div>
    </div>
  );
}

function OrgSwitcher() {
  const { t, locale } = usePrefs();
  const { me, org, switchOrg } = useSession();
  return (
    <div className="px-3">
      <label htmlFor="org-switch" className="text-xs font-semibold tracking-wide text-muted uppercase">
        {t('shell.org')}
      </label>
      {me.organizations.length > 1 ? (
        <select id="org-switch" className="input mt-1" value={org.id} onChange={(e) => switchOrg(e.target.value)}>
          {me.organizations.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      ) : (
        <p className="mt-1 font-semibold">{org.name}</p>
      )}
      <p className="mt-1 text-xs text-muted">
        {locale === 'ne' ? (me.organizations.find((o) => o.id === org.id)?.role.nameNe ?? org.me.role) : (me.organizations.find((o) => o.id === org.id)?.role.name ?? org.me.role)}
      </p>
      <Link href="/onboarding?add=1" className="mt-2 inline-block text-sm text-primary underline-offset-2 hover:underline">
        + {t('shell.addOrg')}
      </Link>
    </div>
  );
}

function EmailBanner() {
  const { t } = usePrefs();
  const { me } = useSession();
  const [sent, setSent] = useState(false);
  if (!me.user.email || me.user.emailVerified) return null;
  return (
    <div className="no-print mb-4">
      <Alert
        tone="warning"
        action={
          sent ? undefined : (
            <Button size="sm" variant="secondary" onClick={() => api.post('/v1/auth/email/resend').then(() => setSent(true)).catch(() => setSent(true))}>
              {t('a.resend')}
            </Button>
          )
        }
      >
        {sent ? t('a.resent') : t('a.unverifiedBanner')}
      </Alert>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = usePrefs();
  const { me, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);

  const sidebar = (
    <nav aria-label={t('shell.menu')} className="flex h-full flex-col overflow-y-auto py-4">
      <div className="mb-5 px-3">
        <OrgSwitcher />
      </div>
      <div className="px-2">
        <NavGroup title="shell.myWork" items={MY_WORK} onNavigate={() => setOpen(false)} />
        <NavGroup title="shell.manage" items={MANAGE} onNavigate={() => setOpen(false)} />
        <NavGroup title="shell.admin" items={ADMIN} onNavigate={() => setOpen(false)} />
        {me.user.platformRole && (
          <Link href="/platform" className="flex min-h-[44px] items-center gap-3 rounded-md px-3 font-medium text-fg hover:bg-surface-alt">
            <Icon name="shield" />
            {t('shell.platform')}
          </Link>
        )}
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        {t('shell.skip')}
      </a>
      <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-line bg-surface px-3 sm:px-5">
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-ghost px-3 lg:hidden" aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen(true)} aria-label={t('shell.menu')}>
            <Icon name="menu" size={22} />
          </button>
          <Link href="/app" aria-label={t('brand.full')}>
            <Logo />
          </Link>
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden sm:block">
            <Toggles />
          </div>
          <span className="hidden max-w-[12rem] truncate text-sm font-medium md:inline" title={me.user.email ?? me.user.phone ?? ''}>
            {me.user.fullName || me.user.email || me.user.phone}
          </span>
          <Button variant="ghost" size="sm" onClick={() => void signOut()} aria-label={t('auth.signOut')}>
            <Icon name="logout" />
            <span className="hidden sm:inline">{t('auth.signOut')}</span>
          </Button>
        </div>
      </header>

      <div className="flex">
        <aside className="no-print sticky top-16 hidden h-[calc(100vh-4rem)] w-64 shrink-0 border-r border-line bg-surface lg:block">{sidebar}</aside>
        {open && (
          <div id="mobile-nav" className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label={t('shell.menu')}>
            <button type="button" className="absolute inset-0 bg-black/40" aria-label={t('shell.closeMenu')} onClick={() => setOpen(false)} />
            <div className="absolute inset-y-0 left-0 w-[85%] max-w-xs border-r border-line bg-surface">
              <div className="flex items-center justify-between border-b border-line px-3 py-2">
                <Toggles />
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)} aria-label={t('shell.closeMenu')}>
                  ✕
                </button>
              </div>
              <div className="h-[calc(100%-3.5rem)]">{sidebar}</div>
            </div>
          </div>
        )}
        <main id="main" className="print-full min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl">
            <EmailBanner />
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
