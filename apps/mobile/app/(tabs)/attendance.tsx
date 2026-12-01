import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { DEFAULT_TIMEZONE, type DayStatus, localDateKey } from '@samay/core';
import type { Correction, DayInfo, HistoryResponse } from '../../src/api/types';
import { correctionKindFor } from '../../src/attendance/errors';
import { type TimelineItem, buildTimeline } from '../../src/attendance/today';
import { type MonthRef, isProvisionalMonth, isSupportedMonth, monthOf, monthRange, shiftMonth } from '../../src/calendar/grid';
import { errorText } from '../../src/lib/errorText';
import { fmtDateKey, fmtDateWithWeekday, fmtDuration, monthTitle, otherCalendar } from '../../src/lib/format';
import { useApp } from '../../src/state/app';
import { useSync } from '../../src/state/sync';
import { useToday } from '../../src/state/today';
import { Icon } from '../../src/ui/icons';
import { Banner, Button, Card, Chip, Loading, Screen, Segmented, type Tone, Txt, spacing } from '../../src/ui/kit';
import { Timeline } from '../../src/ui/Timeline';

const dayTone = (s: DayStatus): Tone =>
  s === 'present'
    ? 'success'
    : s === 'late' || s === 'half_day' || s === 'incomplete'
      ? 'warning'
      : s === 'absent'
        ? 'danger'
        : s === 'on_leave' || s === 'half_day_leave' || s === 'holiday'
          ? 'info'
          : 'neutral';

/** Attendance history by month — BS by default (user preference), with per-event verification chips. */
export default function AttendanceTab() {
  const { t, prefs, api, org, orgId, colors } = useApp();
  const { items } = useSync();
  const today = useToday();
  const router = useRouter();
  const tz = today.data?.timezone ?? org?.timezone ?? DEFAULT_TIMEZONE;
  const todayKey = localDateKey(new Date(), tz);
  const [calendar, setCalendar] = useState(prefs.calendar);
  const [month, setMonth] = useState<MonthRef>(() => monthOf(todayKey, prefs.calendar));
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [corrections, setCorrections] = useState<Correction[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => setMonth(monthOf(todayKey, calendar)), [calendar, todayKey]);

  const range = useMemo(() => monthRange(month), [month]);
  const load = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const to = range.end > todayKey ? todayKey : range.end;
      if (to < range.start) {
        setData({ days: [], events: [] });
      } else {
        setData(await api.history(range.start, to));
      }
      setCorrections((await api.myCorrections()).corrections);
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setLoading(false);
    }
  }, [api, orgId, range.end, range.start, t, todayKey]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Merge this phone's queued (not yet on the server) events into the month view as "Pending sync".
  const byDay = useMemo(() => {
    const map = new Map<string, TimelineItem[]>();
    const queued = items.filter((i) => i.orgId === orgId && i.status !== 'synced');
    const timeline = buildTimeline(data?.events ?? [], queued, today.skewMs);
    const serverDate = new Map((data?.events ?? []).map((e) => [e.id, e.workDate]));
    for (const item of timeline) {
      const d = serverDate.get(item.id) ?? localDateKey(item.at, tz);
      if (d < range.start || d > range.end) continue;
      map.set(d, [...(map.get(d) ?? []), item]);
    }
    return map;
  }, [data, items, orgId, range.end, range.start, today.skewMs, tz]);

  const days: DayInfo[] = useMemo(() => [...(data?.days ?? [])].filter((d) => d.date <= todayKey).reverse(), [data, todayKey]);
  const monthCorrections = corrections.filter((c) => c.workDate >= range.start && c.workDate <= range.end);

  return (
    <Screen onRefresh={() => void load()} refreshing={loading}>
      <Txt variant="title">{t('nav.attendance')}</Txt>
      <Segmented
        value={calendar}
        onChange={setCalendar}
        options={[
          { value: 'BS', label: t('onboarding.calendar.bs') },
          { value: 'AD', label: t('onboarding.calendar.ad') },
        ]}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('x.att.prev')}
          disabled={!isSupportedMonth(shiftMonth(month, -1))}
          onPress={() => setMonth(shiftMonth(month, -1))}
          style={{ padding: spacing[3], transform: [{ rotate: '180deg' }] }}
        >
          <Icon name="chevron" color={colors.text} />
        </Pressable>
        <View style={{ alignItems: 'center' }}>
          <Txt variant="h2">{monthTitle(month, prefs)}</Txt>
          <Txt variant="small">
            {fmtDateKey(range.start, prefs, otherCalendar(calendar))} – {fmtDateKey(range.end, prefs, otherCalendar(calendar))}
          </Txt>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('x.att.next')}
          disabled={range.end >= todayKey}
          onPress={() => setMonth(shiftMonth(month, 1))}
          style={{ padding: spacing[3], opacity: range.end >= todayKey ? 0.3 : 1 }}
        >
          <Icon name="chevron" color={colors.text} />
        </Pressable>
      </View>
      {isProvisionalMonth(month) ? <Banner tone="warning" text={t('x.cal.provisional')} /> : null}
      {error ? <Banner tone="danger" icon="alert" text={error} actionLabel={t('common.retry')} onAction={() => void load()} /> : null}
      {loading && !data ? <Loading /> : null}
      {data && days.length === 0 ? <Txt variant="muted">{t('x.att.noRecords')}</Txt> : null}

      {days.map((d) => {
        const evs = byDay.get(d.date) ?? [];
        const expanded = open === d.date;
        return (
          <Card key={d.date} onPress={() => setOpen(expanded ? null : d.date)} accessibilityLabel={fmtDateWithWeekday(d.date, prefs, calendar)}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing[2] }}>
              <View style={{ flex: 1 }}>
                <Txt style={{ fontWeight: '600' }}>{fmtDateWithWeekday(d.date, prefs, calendar)}</Txt>
                {prefs.showSecondaryCalendar ? <Txt variant="small">{fmtDateKey(d.date, prefs, otherCalendar(calendar))}</Txt> : null}
              </View>
              <Chip tone={dayTone(d.status)} label={t(`status.${d.status}`)} />
            </View>
            {d.workedMinutes > 0 || d.lateMinutes > 0 ? (
              <Txt variant="muted">
                {t('x.att.worked', { duration: fmtDuration(d.workedMinutes, prefs) })}
                {d.lateMinutes > 0 ? ` · ${t('x.att.late', { minutes: d.lateMinutes })}` : ''}
              </Txt>
            ) : null}
            {evs.some((e) => e.status !== 'verified') && !expanded ? (
              <View style={{ flexDirection: 'row', gap: spacing[1], flexWrap: 'wrap' }}>
                {[...new Set(evs.map((e) => e.status))]
                  .filter((s) => s !== 'verified')
                  .map((s) => (
                    <Chip key={s} tone={s === 'rejected' ? 'danger' : s === 'corrected' ? 'info' : 'warning'} label={t(`verification.${s}`)} />
                  ))}
              </View>
            ) : null}
            {expanded ? (
              <>
                {evs.length ? (
                  <Timeline
                    items={evs}
                    tz={tz}
                    onCorrection={(i) => router.push({ pathname: '/correction', params: { workDate: d.date, kind: correctionKindFor(i.rejectCode) } })}
                  />
                ) : null}
                <Button
                  label={t('correction.request')}
                  variant="secondary"
                  onPress={() =>
                    router.push({
                      pathname: '/correction',
                      params: { workDate: d.date, kind: d.status === 'incomplete' ? 'missed_check_out' : d.status === 'absent' ? 'missed_check_in' : 'other' },
                    })
                  }
                />
              </>
            ) : null}
          </Card>
        );
      })}

      {monthCorrections.length ? (
        <Card>
          <Txt variant="h2">{t('x.att.myCorrections')}</Txt>
          {monthCorrections.map((c) => (
            <View key={c.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing[2], alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Txt>{t(`correction.type.${c.kind}`)}</Txt>
                <Txt variant="small">{fmtDateKey(c.workDate, prefs, calendar)}</Txt>
              </View>
              <Chip
                tone={c.status === 'approved' ? 'success' : c.status === 'rejected' ? 'danger' : c.status === 'pending' ? 'warning' : 'neutral'}
                label={t(`leave.status.${c.status}`)}
              />
            </View>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
