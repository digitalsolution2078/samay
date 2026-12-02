'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { WEEKDAYS_EN, WEEKDAYS_NE, type CalendarSystem, type Locale } from '@samay/core';
import { AuthLayout } from '@/components/AuthLayout';
import { LocationFields, toLocation, type GeoValue } from '@/components/LocationFields';
import { Alert, Button, ErrorAlert, Loading, Segmented, SelectField, TextField, cx } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { PROVINCES } from '@/lib/constants';
import { usePrefs } from '@/lib/prefs';
import { ORG_COOKIE, signOut, useMe } from '@/lib/session';

type Mode = 'choose' | 'create' | 'join' | 'invite' | 'pending';

function setOrgCookie(id: string) {
  document.cookie = `${ORG_COOKIE}=${id}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}

function OnboardingInner() {
  const prefs = usePrefs();
  const { t, locale, calendar, timeFormat } = prefs;
  const router = useRouter();
  const adding = useSearchParams().get('add') === '1';
  const { me, error: meError, reload } = useMe();
  const [step, setStep] = useState<1 | 2>(adding ? 2 : 1);
  const [mode, setMode] = useState<Mode>('choose');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [pendingOrg, setPendingOrg] = useState('');

  // create-org form state
  const [name, setName] = useState('');
  const [province, setProvince] = useState('Bagmati');
  const [weeklyOff, setWeeklyOff] = useState<number[]>([6]);
  const [office, setOffice] = useState('');
  const [geo, setGeo] = useState<GeoValue>({ lat: '', lng: '', radiusM: '100' });

  useEffect(() => {
    if (!me) return;
    if (!adding && me.organizations.length > 0 && me.preferences?.onboardingCompletedAt) router.replace('/app');
    else if (!adding && me.organizations.length === 0 && me.pendingJoinRequests > 0) {
      setStep(2);
      setMode('pending');
    }
  }, [me, adding, router]);

  if (meError) return <AuthLayout title={t('onboarding.welcome')}>{<ErrorAlert error={meError} />}</AuthLayout>;
  if (!me) return <Loading />;

  async function savePrefs() {
    setBusy(true);
    setError(null);
    try {
      await api.patch('/v1/me/preferences', { locale, calendar, timeFormat });
      setStep(2);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  async function finish(orgId: string) {
    setOrgCookie(orgId);
    await api.patch('/v1/me/preferences', { lastOrgId: orgId, onboardingCompleted: true }).catch(() => undefined);
    window.location.href = '/app';
  }

  async function createOrg(e: React.FormEvent) {
    e.preventDefault();
    if (!weeklyOff.length) return;
    setBusy(true);
    setError(null);
    const officeName = office.trim() || t('o.headOffice');
    const loc = toLocation(geo, officeName);
    if ((geo.lat || geo.lng) && !loc) {
      setError(new ApiError(400, 'validation', t('errors.validation')));
      setBusy(false);
      return;
    }
    try {
      const res = await api.post<{ id: string; code: string }>('/v1/orgs', {
        name: name.trim(),
        province,
        weeklyOff,
        defaultCalendar: calendar,
        branch: { name: officeName, ...(loc ? { lat: loc.lat, lng: loc.lng, radiusM: loc.radiusM } : {}) },
      });
      await finish(res.id);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  async function joinByCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ organization: { name: string } }>('/v1/orgs/join', { code: String(f.get('code')).trim().toUpperCase(), message: String(f.get('message') ?? '').trim() || undefined });
      setPendingOrg(res.organization.name);
      setMode('pending');
    } catch (err) {
      setError(err instanceof ApiError && err.status === 404 ? new ApiError(404, 'not_found', t('errors.not_found')) : err);
    } finally {
      setBusy(false);
    }
  }

  function openInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = String(new FormData(e.currentTarget).get('link')).trim();
    let token = raw;
    try {
      token = new URL(raw).searchParams.get('invite') ?? raw;
    } catch {
      /* plain token */
    }
    router.push(`/join?invite=${encodeURIComponent(token)}`);
  }

  async function checkAgain() {
    setBusy(true);
    const m = await reload();
    setBusy(false);
    if (m && m.organizations.length > 0) await finish(m.organizations[0]!.id);
  }

  const days = locale === 'ne' ? WEEKDAYS_NE : WEEKDAYS_EN;

  if (step === 1) {
    return (
      <AuthLayout title={t('onboarding.welcome')} subtitle={`${t('o.step1')} · ${t('o.prefsSub')}`}>
        <div className="space-y-6">
          <Segmented<Locale>
            label={t('onboarding.language')}
            value={locale}
            onChange={(v) => prefs.setLocale(v)}
            options={[
              { value: 'en', label: 'English' },
              { value: 'ne', label: 'नेपाली' },
            ]}
          />
          <Segmented<CalendarSystem>
            label={t('onboarding.calendar')}
            value={calendar}
            onChange={(v) => prefs.setCalendar(v)}
            options={[
              { value: 'BS', label: t('onboarding.calendar.bs') },
              { value: 'AD', label: t('onboarding.calendar.ad') },
            ]}
          />
          <Segmented<'12h' | '24h'>
            label={t('onboarding.timeFormat')}
            value={timeFormat}
            onChange={(v) => prefs.setTimeFormat(v)}
            options={[
              { value: '12h', label: t('onboarding.timeFormat.12') },
              { value: '24h', label: t('onboarding.timeFormat.24') },
            ]}
          />
          {error ? <ErrorAlert error={error} /> : null}
          <Button className="w-full" loading={busy} onClick={savePrefs}>
            {t('common.next')}
          </Button>
        </div>
      </AuthLayout>
    );
  }

  const back = (
    <Button type="button" variant="ghost" onClick={() => { setMode('choose'); setError(null); }}>
      ← {t('common.back')}
    </Button>
  );

  return (
    <AuthLayout
      wide={mode === 'create'}
      title={mode === 'pending' ? t('o.pendingTitle') : t('o.step2')}
      footer={
        <div className="flex flex-wrap justify-center gap-4">
          {me.organizations.length > 0 && (
            <a href="/app" className="link">
              {t('o.skipToApp')}
            </a>
          )}
          <button type="button" className="link" onClick={() => void signOut()}>
            {t('auth.signOut')}
          </button>
        </div>
      }
    >
      {mode === 'choose' && (
        <div className="space-y-3">
          {me.pendingJoinRequests > 0 && <Alert tone="info">{t('onboarding.joinPending')}</Alert>}
          {(
            [
              ['create', 'o.create', 'o.createSub'],
              ['join', 'o.join', 'o.joinSub'],
              ['invite', 'o.invite', 'o.inviteSub'],
            ] as const
          ).map(([m, title, sub]) => (
            <button key={m} type="button" onClick={() => setMode(m)} className="card block w-full p-4 text-left hover:border-primary focus-visible:border-primary">
              <span className="block font-semibold">{t(title)}</span>
              <span className="mt-0.5 block text-sm text-muted">{t(sub)}</span>
            </button>
          ))}
        </div>
      )}

      {mode === 'create' && (
        <form onSubmit={createOrg} className="space-y-5">
          <TextField label={t('o.orgName')} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} autoComplete="organization" />
          <SelectField label={t('o.province')} value={province} onChange={(e) => setProvince(e.target.value)}>
            {PROVINCES.map((p) => (
              <option key={p.value} value={p.value}>
                {p[locale]}
              </option>
            ))}
          </SelectField>
          <fieldset>
            <legend className="field-label">{t('o.weeklyOff')}</legend>
            <div className="flex flex-wrap gap-2">
              {days.map((d, i) => {
                const on = weeklyOff.includes(i);
                return (
                  <label key={i} className={cx('flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border px-3', on ? 'border-primary bg-brand-50 text-brand-700' : 'border-line')}>
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={on}
                      onChange={() => setWeeklyOff((w) => (on ? w.filter((x) => x !== i) : [...w, i].slice(-3)))}
                    />
                    {d}
                  </label>
                );
              })}
            </div>
            <p className="mt-1 text-sm text-muted">{t('set.weeklyOffHelp')}</p>
          </fieldset>
          <fieldset className="space-y-3 rounded-lg border border-line p-4">
            <legend className="px-1 font-semibold">{t('o.headOffice')}</legend>
            <TextField label={t('o.headOfficeName')} value={office} onChange={(e) => setOffice(e.target.value)} placeholder={t('o.headOffice')} maxLength={120} />
            <p className="field-label mb-0">{t('o.geofence')}</p>
            <p className="text-sm text-muted">{t('o.geofenceHint')}</p>
            <LocationFields value={geo} onChange={setGeo} />
          </fieldset>
          {error ? <ErrorAlert error={error} /> : null}
          <div className="flex flex-wrap justify-between gap-2">
            {back}
            <Button type="submit" loading={busy}>
              {t('o.createBtn')}
            </Button>
          </div>
        </form>
      )}

      {mode === 'join' && (
        <form onSubmit={joinByCode} className="space-y-4">
          <TextField label={t('onboarding.joinCode')} name="code" required pattern="[A-Za-z0-9]{6,12}" maxLength={12} autoCapitalize="characters" autoComplete="off" className="[&_input]:font-mono [&_input]:tracking-widest [&_input]:uppercase" hint={t('o.joinSub')} />
          <TextField label={t('c.note')} name="message" maxLength={300} optional />
          {error ? <ErrorAlert error={error} /> : null}
          <div className="flex flex-wrap justify-between gap-2">
            {back}
            <Button type="submit" loading={busy}>
              {t('o.joinBtn')}
            </Button>
          </div>
        </form>
      )}

      {mode === 'invite' && (
        <form onSubmit={openInvite} className="space-y-4">
          <TextField label={t('o.inviteLink')} name="link" required placeholder="https://…/join?invite=…" />
          <div className="flex flex-wrap justify-between gap-2">
            {back}
            <Button type="submit">{t('a.continue')}</Button>
          </div>
        </form>
      )}

      {mode === 'pending' && (
        <div className="space-y-4">
          <Alert tone="info">{pendingOrg ? t('o.pendingBody', { org: pendingOrg }) : t('onboarding.joinPending')}</Alert>
          <div className="flex flex-wrap gap-2">
            <Button loading={busy} onClick={checkAgain}>
              {t('o.checkAgain')}
            </Button>
            {back}
          </div>
        </div>
      )}
    </AuthLayout>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense>
      <OnboardingInner />
    </Suspense>
  );
}
