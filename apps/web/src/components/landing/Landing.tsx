import Link from 'next/link';
import { bsFiscalYear, dateKeyToBs, formatAdDate, formatBsDate, formatNpr, localDateKey, parseDateKey, toDevanagariDigits, type Locale } from '@samay/core';
import { translate, type TKey } from '@/i18n';
import { apiBaseUrl } from '@/lib/bff';
import { EnterpriseForm } from './EnterpriseForm';
import { Icon, type IconName } from '../icons';

export interface PublicPlan {
  code: string;
  name: string;
  nameNe: string | null;
  monthlyPricePaisa: number | null;
  minEmployees: number;
  maxEmployees: number | null;
  maxBranches: number | null;
  features: string[];
  contactSales: boolean;
}

export async function fetchPlans(): Promise<PublicPlan[] | null> {
  try {
    const res = await fetch(`${apiBaseUrl()}/v1/plans`, { next: { revalidate: 300 } });
    if (!res.ok) return null;
    return ((await res.json()) as { plans: PublicPlan[] }).plans;
  } catch {
    return null;
  }
}

function Mark() {
  return (
    <svg viewBox="0 0 64 64" width="32" height="32" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="var(--s-primary)" />
      <circle cx="32" cy="32" r="19" fill="none" stroke="#fff" strokeWidth="5" />
      <path d="M32 20v13l9 6" fill="none" stroke="var(--s-accent-400)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const Check = () => (
  <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" className="mt-0.5 shrink-0 text-success">
    <path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function Landing({ locale, plans }: { locale: Locale; plans: PublicPlan[] | null }) {
  const t = (k: TKey, v?: Record<string, string | number>) => translate(locale, k, v);
  const ne = locale === 'ne';
  const num = (n: number) => (ne ? toDevanagariDigits(n) : String(n));
  const today = localDateKey(new Date(), 'Asia/Kathmandu');
  const bs = dateKeyToBs(today);
  const fy = bsFiscalYear(bs);
  const home = ne ? '/ne' : '/';

  const nav = [
    { href: '#features', label: t('l.nav.features') },
    { href: '#pricing', label: t('l.nav.pricing') },
    { href: '#faq', label: t('l.nav.faq') },
    { href: '#enterprise', label: t('l.nav.contact') },
  ];

  const features: Array<{ t: TKey; b: TKey; icon: IconName }> = [
    { t: 'l.f.gps.t', b: 'l.f.gps.b', icon: 'pin' },
    { t: 'l.f.qr.t', b: 'l.f.qr.b', icon: 'qr' },
    { t: 'l.f.offline.t', b: 'l.f.offline.b', icon: 'sync' },
    { t: 'l.f.web.t', b: 'l.f.web.b', icon: 'monitor' },
  ];

  return (
    <div lang={locale} className="bg-bg">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        {t('shell.skip')}
      </a>
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2">
          <Link href={home} className="flex min-h-[48px] items-center gap-2 font-bold" aria-label={t('brand.full')}>
            <Mark />
            <span className="text-lg">{t('brand.name')}</span>
          </Link>
          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            {nav.map((n) => (
              <a key={n.href} href={n.href} className="rounded-md px-3 py-2 font-medium text-muted hover:bg-surface-alt hover:text-fg">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link href={ne ? '/' : '/ne'} hrefLang={ne ? 'en' : 'ne'} lang={ne ? 'en' : 'ne'} className="btn btn-ghost btn-sm" aria-label={ne ? 'Switch to English' : 'नेपालीमा हेर्नुहोस्'}>
              {ne ? 'English' : 'नेपाली'}
            </Link>
            <Link href="/login" className="btn btn-secondary btn-sm">
              {t('l.nav.signIn')}
            </Link>
          </div>
        </div>
      </header>

      <main id="main">
        {/* ------------------------------------------------ hero */}
        <section className="border-b border-line bg-surface">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 md:grid-cols-[1.15fr_0.85fr] md:py-20">
            <div>
              <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-700">{t('brand.full')}</p>
              <h1 lang="ne" className="text-4xl leading-tight font-bold tracking-tight sm:text-5xl">
                अब हाजिरी डिजिटल बनाउनुहोस्।
              </h1>
              <p className="mt-5 max-w-xl text-lg text-muted">{t('l.hero.subtitle')}</p>
              <p lang="ne" className="mt-3 text-lg font-semibold text-success">
                १० जनासम्म कर्मचारी भएका संस्थाका लागि निःशुल्क।
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/register" className="btn btn-primary px-6 text-base">
                  {t('l.cta.create')}
                </Link>
                <a href="#features" className="btn btn-secondary px-6 text-base">
                  {t('l.cta.explore')}
                </a>
                <a href="#enterprise" className="btn btn-ghost px-6 text-base">
                  {t('l.cta.sales')}
                </a>
              </div>
            </div>
            <figure aria-label={ne ? 'उदाहरण स्क्रिन' : 'Example screen'} className="card mx-auto w-full max-w-sm p-5 shadow-sm">
              <figcaption className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">{ne ? 'उदाहरण स्क्रिन' : 'Example screen'}</figcaption>
              <p className="text-sm text-muted">{ne ? formatBsDate(bs, { locale: 'ne' }) : `${formatBsDate(bs, { locale: 'en' })} BS`}</p>
              <p className="text-xs text-muted">{formatAdDate(parseDateKey(today), { locale, numerals: ne ? 'devanagari' : 'latin' })}</p>
              <p className="mt-4 text-4xl font-bold tabular-nums">{ne ? 'बिहान ९:५८' : '9:58 AM'}</p>
              <p className="mt-1 text-sm text-muted">{ne ? 'अफिस समय: बिहान १०:०० – बेलुका ५:००' : 'Office hours: 10:00 AM – 5:00 PM'}</p>
              <div className="mt-5 rounded-lg bg-success-bg px-3 py-2 text-sm font-medium text-success">{translate(locale, 'location.inside')}</div>
              <div className="btn btn-primary mt-4 w-full text-lg" aria-hidden="true">
                {translate(locale, 'attendance.checkIn')}
              </div>
            </figure>
          </div>
        </section>

        {/* ------------------------------------------------ overview */}
        <section className="mx-auto max-w-6xl px-4 py-14">
          <h2 className="text-3xl font-bold tracking-tight">{t('l.overview.title')}</h2>
          <p className="mt-3 max-w-3xl text-lg text-muted">{t('l.overview.body')}</p>
          <ul className="mt-6 grid gap-3 sm:grid-cols-3">
            {(['l.overview.p1', 'l.overview.p2', 'l.overview.p3'] as const).map((k) => (
              <li key={k} className="card flex gap-2 p-4 font-medium">
                <Check />
                {t(k)}
              </li>
            ))}
          </ul>
        </section>

        {/* ------------------------------------------------ features */}
        <section id="features" className="scroll-mt-20 border-y border-line bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-14">
            <h2 className="text-3xl font-bold tracking-tight">{t('l.features.title')}</h2>
            <div className="mt-8 grid gap-5 sm:grid-cols-2">
              {features.map((f) => (
                <article key={f.t} className="rounded-xl border border-line p-5">
                  <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                    <Icon name={f.icon} size={22} />
                  </div>
                  <h3 className="text-lg font-semibold">{t(f.t)}</h3>
                  <p className="mt-2 text-muted">{t(f.b)}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ calendar + employees */}
        <section className="mx-auto grid max-w-6xl gap-8 px-4 py-14 md:grid-cols-2">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">{t('l.calendar.title')}</h2>
            <p className="mt-3 text-muted">{t('l.calendar.body')}</p>
            <dl className="card mt-5 grid grid-cols-2 gap-3 p-4 text-sm">
              <div>
                <dt className="text-muted">{t('l.calendar.today')} (BS)</dt>
                <dd className="text-base font-semibold">{formatBsDate(bs, { locale })}</dd>
              </div>
              <div>
                <dt className="text-muted">{t('l.calendar.today')} (AD)</dt>
                <dd className="text-base font-semibold">{formatAdDate(parseDateKey(today), { locale, numerals: ne ? 'devanagari' : 'latin' })}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-muted">{t('hol.fiscalYear', { label: ne ? toDevanagariDigits(fy.label) : fy.label })}</dt>
              </div>
            </dl>
          </div>
          <div>
            <h2 className="text-2xl font-bold tracking-tight">{t('l.employees.title')}</h2>
            <p className="mt-3 text-muted">{t('l.employees.body')}</p>
            <h3 className="mt-8 text-lg font-semibold">{t('l.uses.title')}</h3>
            <ul className="mt-3 grid grid-cols-2 gap-2 text-sm">
              {(['l.uses.office', 'l.uses.retail', 'l.uses.field', 'l.uses.schools'] as const).map((k) => (
                <li key={k} className="rounded-lg bg-surface-alt px-3 py-2 font-medium">
                  {t(k)}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ------------------------------------------------ pricing */}
        <section id="pricing" className="scroll-mt-20 border-y border-line bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-14">
            <h2 className="text-3xl font-bold tracking-tight">{t('l.pricing.title')}</h2>
            {plans && plans.length ? (
              <div className="mt-8 grid gap-5 md:grid-cols-3">
                {plans.map((p) => {
                  const highlight = p.code === 'business';
                  return (
                    <article key={p.code} className={`flex flex-col rounded-xl border p-6 ${highlight ? 'border-primary ring-2 ring-primary/20' : 'border-line'}`}>
                      <h3 className="text-xl font-bold">{ne ? (p.nameNe ?? p.name) : p.name}</h3>
                      <p className="mt-1 text-sm text-muted">
                        {p.maxEmployees === null ? t('l.pricing.employeesPlus', { min: p.minEmployees }) : t('l.pricing.employees', { min: p.minEmployees, max: p.maxEmployees })}
                      </p>
                      <p className="mt-4 text-3xl font-bold">
                        {p.contactSales || p.monthlyPricePaisa === null ? (
                          translate(locale, 'plans.contactUs')
                        ) : (
                          <>
                            {formatNpr(p.monthlyPricePaisa, locale)}
                            {p.monthlyPricePaisa > 0 && <span className="ml-1 text-base font-medium text-muted">/ {translate(locale, 'plans.perMonth')}</span>}
                          </>
                        )}
                      </p>
                      <ul className="mt-5 flex-1 space-y-2 text-sm">
                        {p.features.map((f) => {
                          const key = `l.feature.${f}` as TKey;
                          const label = translate(locale, key);
                          return label === key ? null : (
                            <li key={f} className="flex gap-2">
                              <Check />
                              {label}
                            </li>
                          );
                        })}
                      </ul>
                      {p.contactSales ? (
                        <a href="#enterprise" className="btn btn-secondary mt-6">
                          {t('l.cta.sales')}
                        </a>
                      ) : (
                        <Link href="/register" className={`btn mt-6 ${highlight ? 'btn-primary' : 'btn-secondary'}`}>
                          {t('l.pricing.start')}
                        </Link>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : (
              <p className="card mt-6 p-4 text-muted">{t('l.pricing.unavailable')}</p>
            )}
            <p className="mt-4 text-sm text-muted">{t('l.pricing.vat')}</p>
          </div>
        </section>

        {/* ------------------------------------------------ security */}
        <section className="mx-auto max-w-6xl px-4 py-14">
          <h2 className="text-3xl font-bold tracking-tight">{t('l.security.title')}</h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2">
            {(['l.security.p1', 'l.security.p2', 'l.security.p3', 'l.security.p4'] as const).map((k) => (
              <li key={k} className="card flex gap-3 p-4">
                <Check />
                <span>{t(k)}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* ------------------------------------------------ apps */}
        <section className="border-y border-line bg-surface">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-4 py-12">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-bold tracking-tight">{t('l.apps.title')}</h2>
              <p className="mt-2 text-muted">{t('l.apps.body')}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              {['Android', 'iOS'].map((p) => (
                <span key={p} className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-line px-4 font-semibold">
                  {p}
                  <span className="rounded-full bg-warning-bg px-2 py-0.5 text-xs text-warning">{t('l.apps.soon')}</span>
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ FAQ */}
        <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-4 py-14">
          <h2 className="text-3xl font-bold tracking-tight">{t('l.faq.title')}</h2>
          <div className="mt-6 divide-y divide-line rounded-xl border border-line bg-surface">
            {([1, 2, 3, 4, 5, 6] as const).map((n) => (
              <details key={n} className="group p-4">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 font-semibold">
                  {t(`l.faq.q${n}` as TKey)}
                  <span aria-hidden="true" className="text-muted transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-2 text-muted">{t(`l.faq.a${n}` as TKey)}</p>
              </details>
            ))}
          </div>
        </section>

        {/* ------------------------------------------------ enterprise */}
        <section id="enterprise" className="scroll-mt-20 border-t border-line bg-surface">
          <div className="mx-auto grid max-w-6xl gap-8 px-4 py-14 md:grid-cols-2">
            <div>
              <h2 className="text-3xl font-bold tracking-tight">{t('l.enterprise.title')}</h2>
              <p className="mt-3 text-muted">{t('l.enterprise.body')}</p>
              <div className="mt-8">
                <h3 className="text-lg font-semibold">{t('l.about.title')}</h3>
                <p className="mt-2 text-muted">{t('l.about.body')}</p>
                <a href="https://digitalsolutionnepal.com" className="link mt-2 inline-block" rel="noopener">
                  digitalsolutionnepal.com
                </a>
              </div>
            </div>
            <EnterpriseForm locale={locale} />
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-muted">
          <div className="flex items-center gap-2">
            <Mark />
            <span>{t('brand.full')}</span>
          </div>
          <p>{t('l.footer.rights', { year: num(new Date().getFullYear()) })}</p>
          <nav className="flex gap-4" aria-label="Footer">
            <Link href="/login" className="link">
              {t('l.nav.signIn')}
            </Link>
            <Link href="/register" className="link">
              {t('l.cta.create')}
            </Link>
            <Link href="/privacy" className="link">
              Privacy
            </Link>
            <Link href="/terms" className="link">
              Terms
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
