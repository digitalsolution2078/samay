'use client';

import { useEffect, useRef, useState } from 'react';
import { RequireEmployee } from '@/components/Guard';
import { DayStatusBadge, useLabel, VerificationBadge } from '@/components/labels';
import { Alert, Badge, Button, Card, ErrorAlert, Loading, TextField, useErrorMessage } from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';
import { formatClock, formatDateKey, formatDistance, formatHmLocal, formatMinutes, weekdayOf } from '@/lib/format';
import { distanceM, getFix, GeoError, type Fix } from '@/lib/geo';
import { usePrefs } from '@/lib/prefs';
import type { TodayResponse } from '@/lib/types';

type Action = 'check_in' | 'check_out' | 'break_start' | 'break_end';

function useClock(offsetMs: number) {
  const [now, setNow] = useState(() => new Date(Date.now() + offsetMs));
  useEffect(() => {
    const id = setInterval(() => setNow(new Date(Date.now() + offsetMs)), 1000);
    return () => clearInterval(id);
  }, [offsetMs]);
  return now;
}

function TodayCard() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const label = useLabel();
  const errMsg = useErrorMessage();
  const { data, error, loading, reload } = useApi<TodayResponse>('/v1/attendance/me/today');
  const [offset, setOffset] = useState(0);
  const now = useClock(offset);
  const [busy, setBusy] = useState<Action | null>(null);
  const [phase, setPhase] = useState<'idle' | 'locating' | 'sending'>('idle');
  const [fix, setFix] = useState<Fix | null>(null);
  const [geoErr, setGeoErr] = useState<GeoError['code'] | null>(null);
  const [result, setResult] = useState<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null);
  const [note, setNote] = useState('');
  const pendingId = useRef<{ action: Action; id: string } | null>(null);

  useEffect(() => {
    if (data) setOffset(new Date(data.serverTime).getTime() - Date.now());
  }, [data]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return null;

  const v = data.verification;
  const mode = data.employee.workingMode;
  const webAllowed = v.webAttendance && v.allowedMethods.includes('web');
  const needsLocation = mode === 'field' || (mode === 'remote' && v.remoteRequireLocation) || (mode === 'office' && (v.webRequireLocation || v.requireGeofence));
  const greeting = (() => {
    const h = Number(formatClock(now, { ...prefs, timeFormat: '24h', locale: 'en' }).slice(0, 2));
    return h < 12 ? t('me.goodMorning') : h < 17 ? t('me.goodAfternoon') : t('me.goodEvening');
  })();

  const eventType = (a: Action): string => {
    if (a === 'check_in' || a === 'check_out') {
      if (mode === 'remote') return `remote_${a}`;
      if (mode === 'field') return `field_${a}`;
    }
    return a;
  };

  async function act(a: Action) {
    setBusy(a);
    setResult(null);
    setGeoErr(null);
    let location: Fix | undefined;
    try {
      if (needsLocation) {
        setPhase('locating');
        try {
          location = await getFix();
          setFix(location);
        } catch (e) {
          setGeoErr(e instanceof GeoError ? e.code : 'unavailable');
          return;
        }
        if (location.accuracyM > v.maxAccuracyM) {
          setResult({ tone: 'warning', text: t('location.lowAccuracy', { meters: location.accuracyM }) });
          return;
        }
      }
      setPhase('sending');
      // Re-use the id when retrying the same action after a network failure (server de-duplicates).
      const id = pendingId.current?.action === a ? pendingId.current.id : crypto.randomUUID();
      pendingId.current = { action: a, id };
      const res = await api.post<{ duplicate: boolean; event: { verificationStatus: string } }>(
        '/v1/attendance/events',
        {
          clientEventId: id,
          type: eventType(a),
          method: 'web',
          location,
          note: note.trim() || undefined,
          visitReference: mode === 'field' && note.trim() ? note.trim().slice(0, 120) : undefined,
        },
        { headers: { 'x-device-time': new Date().toISOString() } },
      );
      pendingId.current = null;
      setNote('');
      const review = res.event.verificationStatus === 'pending_review';
      const successKey = a === 'check_in' ? 'attendance.success.check_in' : a === 'check_out' ? 'attendance.success.check_out' : null;
      setResult({ tone: review ? 'warning' : 'success', text: review ? t('me.sentForReview') : successKey ? t(successKey) : t('c.saved') });
      await reload();
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'network')) pendingId.current = null;
      const ae = e as ApiError;
      const d = (ae.details ?? {}) as { accuracyM?: number };
      const text =
        ae.code === 'geofence_uncertain'
          ? t('location.uncertain')
          : ae.code === 'location_accuracy_too_low'
            ? t('location.lowAccuracy', { meters: Math.round(d.accuracyM ?? 0) })
            : ae.code === 'outside_geofence'
              ? `${t('errors.outside_geofence')} ${ae.message}`
              : errMsg(e);
      setResult({ tone: 'danger', text });
    } finally {
      setBusy(null);
      setPhase('idle');
    }
  }

  const nearest = fix && data.geofences.length ? data.geofences.map((g) => ({ g, d: distanceM(fix, g) })).sort((x, y) => x.d - y.d)[0] : null;
  const shift = data.shift;
  const shiftText = !shift
    ? t('me.noShift')
    : shift.kind === 'flexible' || !shift.segments.length
      ? t('me.flexShift', { name: shift.name, hours: formatMinutes(shift.requiredMinutes ?? 0, locale) })
      : shift.segments.map((s) => t('me.shiftTime', { name: shift.name, start: formatHmLocal(s.start, prefs), end: formatHmLocal(s.end, prefs) })).join(' · ');

  const actions = data.allowedActions;
  const primary = actions.find((a) => a === 'check_in' || a === 'check_out');
  const secondary = actions.filter((a) => a === 'break_start' || a === 'break_end');
  const actionLabel: Record<Action, string> = {
    check_in: mode === 'remote' ? t('me.remoteMode') : mode === 'field' ? t('me.fieldMode') : t('attendance.checkIn'),
    check_out: t('attendance.checkOut'),
    break_start: t('attendance.startBreak'),
    break_end: t('attendance.endBreak'),
  };
  const stateTone = data.state === 'working' ? 'success' : data.state === 'on_break' ? 'warning' : 'neutral';

  return (
    <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
      <Card>
        <h1 className="sr-only">{t('shell.today')}</h1>
        <p className="text-muted">
          {greeting}, <span className="font-semibold text-fg">{data.employee.fullName}</span>
        </p>
        <p className="text-sm text-muted">{t('me.employeeOf', { code: data.employee.employeeCode, branch: data.employee.branchName ?? '—' })}</p>

        <div className="mt-5">
          <p className="text-5xl font-bold tracking-tight tabular-nums sm:text-6xl" aria-live="off">
            {formatClock(now, prefs, true)}
          </p>
          <p className="mt-2 font-semibold">
            {weekdayOf(data.today, locale)}, {formatDateKey(data.today, { locale, calendar: 'BS' })}
          </p>
          <p className="text-sm text-muted">{formatDateKey(data.today, { locale, calendar: 'AD' })}</p>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Badge tone={stateTone}>{t(`attendance.state.${data.state}`)}</Badge>
          {data.day && data.day.status !== 'absent' && <DayStatusBadge status={data.day.status} />}
          {data.day && data.day.workedMinutes > 0 && (
            <span className="text-sm text-muted">
              {t('home.workingTime')}: {formatMinutes(data.day.workedMinutes, locale)}
            </span>
          )}
        </div>
        <p className="mt-3 text-sm">
          <span className="font-semibold">{t('home.todayShift')}:</span> {shiftText}
        </p>
        {data.holiday && <p className="mt-2 text-sm font-medium text-info">{t('me.holidayToday', { name: locale === 'ne' ? (data.holiday.nameNe ?? data.holiday.name) : data.holiday.name })}</p>}
        {data.day?.status === 'weekly_off' && <p className="mt-2 text-sm font-medium text-info">{t('me.weeklyOff')}</p>}

        {data.employee.status !== 'active' ? (
          <div className="mt-6">
            <Alert tone="warning">{t('errors.employee_inactive')}</Alert>
          </div>
        ) : !webAllowed ? (
          <div className="mt-6">
            <Alert tone="info">{t('me.webDisabled')}</Alert>
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            {mode === 'field' && primary === 'check_in' && (
              <TextField label={t('me.visitRef')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} optional={!v.fieldRequireNote} required={v.fieldRequireNote} />
            )}
            {primary && (
              <Button
                className={`h-16 w-full text-xl ${primary === 'check_out' ? 'btn-secondary border-2' : ''}`}
                variant={primary === 'check_in' ? 'primary' : 'secondary'}
                loading={busy === primary}
                disabled={!!busy}
                onClick={() => act(primary)}
              >
                {busy === primary && phase === 'locating' ? t('location.acquiring') : actionLabel[primary]}
              </Button>
            )}
            {secondary.length > 0 && (
              <div className="grid grid-cols-1 gap-2">
                {secondary.map((a) => (
                  <Button key={a} variant="secondary" loading={busy === a} disabled={!!busy} onClick={() => act(a)}>
                    {busy === a && phase === 'locating' ? t('location.acquiring') : actionLabel[a]}
                  </Button>
                ))}
              </div>
            )}
            <div aria-live="polite" className="space-y-2">
              {result && <Alert tone={result.tone}>{result.text}</Alert>}
              {geoErr && (
                <Alert
                  tone="danger"
                  action={
                    <Button size="sm" variant="secondary" onClick={() => primary && act(primary)}>
                      {t('me.retryLocation')}
                    </Button>
                  }
                >
                  <p>{geoErr === 'denied' ? t('location.permissionDenied') : t('location.unavailable')}</p>
                  {geoErr === 'denied' && <p className="mt-1">{t('me.permissionHelp')}</p>}
                </Alert>
              )}
            </div>
          </div>
        )}
      </Card>

      <div className="space-y-5">
        <Card title={t('me.locationTitle')}>
          <div className="space-y-2 text-sm">
            <p className="font-medium">{t('location.webNotice')}</p>
            <p className="text-muted">{t('location.disclosure')}</p>
            {mode === 'office' && data.geofences.length === 0 && v.requireGeofence && <Alert tone="warning">{t('me.noGeofence')}</Alert>}
            {fix && (
              <p>
                {t('me.locationGranted', { m: fix.accuracyM })}
                {nearest && (
                  <span className="block text-muted">
                    {t('me.distanceToOffice', { d: formatDistance(nearest.d, locale), place: nearest.g.name })}
                  </span>
                )}
              </p>
            )}
          </div>
        </Card>
        <Card title={t('me.timeline')}>
          {data.events.length === 0 ? (
            <p className="text-sm text-muted">{t('me.noEvents')}</p>
          ) : (
            <ol className="space-y-3">
              {data.events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-semibold tabular-nums">{formatClock(e.occurredAt, prefs)}</span>{' '}
                    <span className="text-muted">{label('att.type.', e.type)}</span>
                  </span>
                  <VerificationBadge status={e.verificationStatus} />
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function TodayPage() {
  return (
    <RequireEmployee>
      <TodayCard />
    </RequireEmployee>
  );
}
