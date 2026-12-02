import React, { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { DEFAULT_TIMEZONE, formatDigits, localDateKey } from '@samay/core';
import type { UiAction } from '../../src/api/types';
import { workedMinutesNow } from '../../src/attendance/today';
import { fmtDateWithWeekday, fmtDuration, fmtTime, numeralsFor, otherCalendar, fmtDateKey } from '../../src/lib/format';
import { type LocationPermission, getLocationPermission } from '../../src/platform/location';
import { useApp } from '../../src/state/app';
import { useSync } from '../../src/state/sync';
import { useToday } from '../../src/state/today';
import { useNow } from '../../src/ui/hooks';
import { Icon, SamayMark } from '../../src/ui/icons';
import { Banner, Button, Card, Chip, Divider, KeyValue, Loading, Screen, Txt, spacing } from '../../src/ui/kit';
import { SyncBadge } from '../../src/ui/SyncBadge';
import { Timeline } from '../../src/ui/Timeline';

export default function Home() {
  const { t, prefs, me, org, orgId, selectOrg, colors, session } = useApp();
  const { online } = useSync();
  const today = useToday();
  const router = useRouter();
  const now = useNow(1000);
  const [perm, setPerm] = useState<LocationPermission | null>(null);
  const [orgMenu, setOrgMenu] = useState(false);

  useFocusEffect(
    useCallback(() => {
      void today.refresh();
      void getLocationPermission().then(setPerm);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [today.refresh]),
  );

  const tz = today.data?.timezone ?? org?.timezone ?? DEFAULT_TIMEZONE;
  // Show server-corrected time: attendance always uses server time, whatever the phone clock says.
  const serverNow = new Date(now.getTime() + today.skewMs);
  const dateKey = localDateKey(serverNow, tz);
  const skewMin = Math.round(Math.abs(today.skewMs) / 60_000);
  const data = today.data;
  const mode = data?.employee.workingMode ?? 'office';
  const primary: UiAction | null = today.actions.includes('check_in') ? 'check_in' : today.actions.includes('check_out') ? 'check_out' : null;
  const breakAction: UiAction | null =
    mode === 'office' ? (today.actions.includes('break_end') ? 'break_end' : today.actions.includes('break_start') ? 'break_start' : null) : null;
  const worked = workedMinutesNow(today.timeline, serverNow);
  const numerals = numeralsFor(prefs);

  const go = (action: UiAction) => router.push({ pathname: '/check-in', params: { action } });

  const stateTone = today.state === 'working' ? 'success' : today.state === 'on_break' ? 'warning' : 'neutral';
  const shiftText = data?.shift
    ? `${data.shift.name} · ${data.shift.segments.map((s) => formatDigits(`${s.start}–${s.end}`, numerals)).join(', ')}`
    : t('home.noShift');

  const locationText =
    perm === 'granted'
      ? t('x.home.location.ready')
      : perm === 'approximate'
        ? t('location.approximateOnly')
        : perm === 'denied' || perm === 'blocked'
          ? t('x.home.location.permissionOff')
          : t('x.home.location.atCheckIn');

  return (
    <Screen onRefresh={() => void today.refresh()} refreshing={today.loading}>
      {/* Header: logo, org switcher, sync status */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
        <SamayMark size={36} />
        <View style={{ flex: 1 }}>
          <Txt variant="h2">{t('app.name')}</Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('x.home.switchOrg')}
            onPress={() => setOrgMenu((v) => !v)}
            disabled={(me?.organizations.length ?? 0) < 2}
          >
            <Txt variant="muted" numberOfLines={1}>
              {org?.name ?? ''}
              {(me?.organizations.length ?? 0) > 1 ? ' ▾' : ''}
            </Txt>
          </Pressable>
        </View>
        <SyncBadge />
      </View>
      {orgMenu && me ? (
        <Card>
          <Txt variant="label">{t('x.home.switchOrg')}</Txt>
          {me.organizations.map((o) => (
            <Button
              key={o.id}
              label={o.name}
              variant={o.id === orgId ? 'primary' : 'secondary'}
              onPress={() => {
                setOrgMenu(false);
                void selectOrg(o.id);
              }}
            />
          ))}
        </Card>
      ) : null}

      {/* Clock */}
      <Card style={{ alignItems: 'center' }}>
        <Txt variant="muted">{t('home.greeting', { name: data?.employee.fullName ?? session?.fullName ?? '' })}</Txt>
        <Txt variant="display" accessibilityRole="text">
          {fmtTime(serverNow, tz, prefs, true)}
        </Txt>
        <Txt variant="h2" center>
          {fmtDateWithWeekday(dateKey, prefs)}
        </Txt>
        {prefs.showSecondaryCalendar ? <Txt variant="muted">{fmtDateKey(dateKey, prefs, otherCalendar(prefs.calendar))}</Txt> : null}
        {data?.holiday ? (
          <Chip tone="info" label={t('x.home.holiday', { name: prefs.locale === 'ne' && data.holiday.nameNe ? data.holiday.nameNe : data.holiday.name })} />
        ) : null}
      </Card>

      {skewMin >= 2 ? <Banner tone="warning" icon="clock" text={t('x.home.clockSkew', { minutes: skewMin })} /> : null}
      {today.cachedAt && !today.loading ? (
        <Banner tone="neutral" icon="cloudOff" text={t('x.home.cached', { time: fmtTime(new Date(today.cachedAt), tz, prefs) })} />
      ) : null}
      {today.noEmployee ? <Banner tone="warning" icon="alert" text={t('x.home.noEmployee')} /> : null}
      {!data && today.error && !today.noEmployee ? (
        <Banner
          tone="danger"
          icon="alert"
          text={online ? t('x.home.loadFailed') : t('common.offline')}
          actionLabel={t('common.retry')}
          onAction={() => void today.refresh()}
        />
      ) : null}
      {!data && !today.error && !today.noEmployee ? <Loading /> : null}

      {data ? (
        <>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Txt variant="label">{t('home.status')}</Txt>
              <Chip tone={stateTone} label={t(`attendance.state.${today.state}`)} />
            </View>
            <KeyValue label={t('home.workingTime')} value={fmtDuration(worked, prefs)} />
            <KeyValue label={t('home.todayShift')} value={shiftText} />
            <KeyValue label={t('x.home.branch')} value={data.employee.branchName ?? '—'} />
            {mode !== 'office' ? <KeyValue label={t('x.home.mode')} value={t(`attendance.mode.${mode}`)} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
              <Icon name="location" size={16} color={perm === 'denied' || perm === 'blocked' ? colors.danger : colors.textMuted} />
              <Txt variant="small" style={{ flex: 1 }}>
                {locationText}
              </Txt>
            </View>
          </Card>

          {primary ? (
            <Button
              size="xl"
              variant={primary === 'check_in' ? 'primary' : 'danger'}
              icon={primary === 'check_in' ? 'check' : 'logout'}
              label={t(primary === 'check_in' ? 'attendance.checkIn' : 'attendance.checkOut')}
              accessibilityHint={t('location.disclosure')}
              onPress={() => go(primary)}
            />
          ) : null}
          {breakAction ? (
            <Button
              variant="secondary"
              size="lg"
              icon="coffee"
              label={t(breakAction === 'break_start' ? 'attendance.startBreak' : 'attendance.endBreak')}
              onPress={() => go(breakAction)}
            />
          ) : null}

          <Card>
            <Txt variant="h2">{t('home.timeline')}</Txt>
            {today.timeline.length === 0 ? (
              <Txt variant="muted">{t('x.home.noEvents')}</Txt>
            ) : (
              <Timeline
                items={today.timeline}
                tz={tz}
                onCorrection={(i) => router.push({ pathname: '/correction', params: { workDate: localDateKey(i.at, tz), kind: 'offline_sync' } })}
              />
            )}
          </Card>
        </>
      ) : null}

      <Divider />
      <Button label={t('x.home.quickLeave')} variant="ghost" icon="calendar" onPress={() => router.push('/leave-request')} />
    </Screen>
  );
}
