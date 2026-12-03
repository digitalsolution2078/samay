import { addDaysToKey, type DateKey, parseDateKey, toDateKey, weekdayOfAd } from '../calendar';
import { formatDigits, type NumeralSystem } from '../calendar/format';

export const DEFAULT_TIMEZONE = 'Asia/Kathmandu';
/** Nepal Standard Time, UTC+05:45. Nepal observes no DST; this offset has applied since 1986-01-01. */
export const NPT_OFFSET_MINUTES = 345;
const NPT_SINCE_MS = Date.UTC(1985, 11, 31, 18, 30); // 1986-01-01 00:00 local (+05:30 before)

const MS_PER_MIN = 60_000;

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday */
  weekday: number;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtf(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    dtfCache.set(tz, f);
  }
  return f;
}

/** Offset (minutes east of UTC) of `tz` at the given instant. */
export function timezoneOffsetMinutes(instant: Date, tz: string): number {
  if (tz === DEFAULT_TIMEZONE && instant.getTime() >= NPT_SINCE_MS) return NPT_OFFSET_MINUTES;
  const parts = dtf(tz).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / MS_PER_MIN);
}

export function zonedParts(instant: Date, tz: string = DEFAULT_TIMEZONE): ZonedParts {
  const shifted = new Date(instant.getTime() + timezoneOffsetMinutes(instant, tz) * MS_PER_MIN);
  const d = { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
  return {
    ...d,
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    weekday: weekdayOfAd(d),
  };
}

/** Local calendar date (AD, 'YYYY-MM-DD') of an instant in a timezone. */
export function localDateKey(instant: Date, tz: string = DEFAULT_TIMEZONE): DateKey {
  const p = zonedParts(instant, tz);
  return toDateKey(p);
}

/** Parse 'HH:mm' (00:00–23:59, or 24:00) into minutes since midnight. */
export function parseHm(hm: string): number {
  const m = /^([01]\d|2[0-4]):([0-5]\d)$/.exec(hm);
  if (!m) throw new RangeError(`Invalid time '${hm}', expected HH:mm`);
  const mins = Number(m[1]) * 60 + Number(m[2]);
  if (mins > 24 * 60) throw new RangeError(`Invalid time '${hm}'`);
  return mins;
}

export function formatHm(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/**
 * Convert a local wall-clock time on a local date in `tz` to a UTC instant.
 * `minutesOfDay` may exceed 1440 (rolls into following days) — used for overnight shifts.
 */
export function zonedToUtc(dateKey: DateKey, minutesOfDay: number, tz: string = DEFAULT_TIMEZONE): Date {
  const d = parseDateKey(dateKey);
  const naive = Date.UTC(d.year, d.month - 1, d.day) + minutesOfDay * MS_PER_MIN;
  // Two-pass offset resolution handles zones with DST transitions.
  let off = timezoneOffsetMinutes(new Date(naive), tz);
  let utc = naive - off * MS_PER_MIN;
  const off2 = timezoneOffsetMinutes(new Date(utc), tz);
  if (off2 !== off) {
    off = off2;
    utc = naive - off * MS_PER_MIN;
  }
  return new Date(utc);
}

/** UTC instants bounding a local day [start, end). */
export function localDayBounds(dateKey: DateKey, tz: string = DEFAULT_TIMEZONE): { start: Date; end: Date } {
  return { start: zonedToUtc(dateKey, 0, tz), end: zonedToUtc(addDaysToKey(dateKey, 1), 0, tz) };
}

export interface TimeFormatOptions {
  hour12: boolean;
  numerals?: NumeralSystem;
  seconds?: boolean;
  locale?: 'en' | 'ne';
}

/** Nepali 12-hour clocks name the part of the day: राति (night), बिहान (morning), दिउँसो (afternoon), बेलुका (evening). */
export function nepaliDayPeriod(hour: number): string {
  if (hour < 4 || hour >= 20) return 'राति';
  if (hour < 12) return 'बिहान';
  if (hour < 17) return 'दिउँसो';
  return 'बेलुका';
}

export function formatTime(instant: Date, tz: string, opts: TimeFormatOptions): string {
  const p = zonedParts(instant, tz);
  const numerals = opts.numerals ?? 'latin';
  const sec = opts.seconds ? `:${String(p.second).padStart(2, '0')}` : '';
  if (!opts.hour12) {
    return formatDigits(`${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}${sec}`, numerals);
  }
  const h = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const isAm = p.hour < 12;
  const suffix = opts.locale === 'ne' ? nepaliDayPeriod(p.hour) : isAm ? 'AM' : 'PM';
  const body = formatDigits(`${h}:${String(p.minute).padStart(2, '0')}${sec}`, numerals);
  return opts.locale === 'ne' ? `${suffix} ${body}` : `${body} ${suffix}`;
}

/** Human duration, e.g. 485 → "8h 05m" (en) / "८ घण्टा ०५ मिनेट" (ne). */
export function formatDuration(totalMinutes: number, locale: 'en' | 'ne' = 'en', numerals?: NumeralSystem): string {
  const sign = totalMinutes < 0 ? '-' : '';
  const m = Math.abs(Math.round(totalMinutes));
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  const n = numerals ?? (locale === 'ne' ? 'devanagari' : 'latin');
  return locale === 'ne'
    ? `${sign}${formatDigits(h, n)} घण्टा ${formatDigits(mm, n)} मिनेट`
    : `${sign}${formatDigits(h, n)}h ${formatDigits(mm, n)}m`;
}

export function minutesBetween(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / MS_PER_MIN;
}

/** True if `tz` is a valid IANA zone in this runtime. */
export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export interface ClockCheck {
  /** server_received − device_sent, in seconds (positive → device clock behind). */
  skewSeconds: number;
  suspicious: boolean;
}

/**
 * Estimate device clock skew from a request: the device reports when it sent the request
 * (its own clock), the server knows when it received it. Network latency is small relative
 * to the thresholds used, so large differences indicate a wrong or manipulated device clock.
 */
export function estimateClockSkew(deviceSentAt: Date, serverReceivedAt: Date, toleranceSeconds = 120): ClockCheck {
  const skewSeconds = Math.round((serverReceivedAt.getTime() - deviceSentAt.getTime()) / 1000);
  return { skewSeconds, suspicious: Math.abs(skewSeconds) > toleranceSeconds };
}
