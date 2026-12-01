import {
  CalendarRangeError,
  dateKeyToBs,
  formatAdDate,
  formatBsDate,
  formatDuration,
  formatTime,
  localDateKey,
  parseDateKey,
  toDevanagariDigits,
  weekdayName,
  weekdayOfAd,
  type CalendarSystem,
  type Locale,
} from '@samay/core';

export interface DisplayPrefs {
  locale: Locale;
  calendar: CalendarSystem;
  timeFormat: '12h' | '24h';
  /** IANA zone used for instants (the organization's timezone). */
  timezone: string;
}

export const DEFAULT_PREFS: DisplayPrefs = { locale: 'en', calendar: 'BS', timeFormat: '12h', timezone: 'Asia/Kathmandu' };

const isDateKey = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** A calendar date ('YYYY-MM-DD', AD) in the user's preferred calendar, e.g. "16 Mangsir 2083" or "2 December 2026". */
export function formatDateKey(key: string | null | undefined, p: Pick<DisplayPrefs, 'locale' | 'calendar'>, style: 'long' | 'numeric' = 'long'): string {
  if (!key) return '—';
  const k = key.slice(0, 10);
  if (!isDateKey(k)) return key;
  if (p.calendar === 'BS') {
    try {
      const bs = dateKeyToBs(k);
      return formatBsDate(bs, { locale: p.locale, style }) + (p.locale === 'ne' ? '' : ' BS');
    } catch (e) {
      if (!(e instanceof CalendarRangeError)) throw e;
    }
  }
  return formatAdDate(parseDateKey(k), { locale: p.locale, style, numerals: p.locale === 'ne' ? 'devanagari' : 'latin' });
}

/** Primary calendar plus the other one in brackets: "16 Mangsir 2083 BS (2 Dec 2026)". */
export function formatDualDate(key: string | null | undefined, p: Pick<DisplayPrefs, 'locale' | 'calendar'>): string {
  if (!key) return '—';
  const other: CalendarSystem = p.calendar === 'BS' ? 'AD' : 'BS';
  return `${formatDateKey(key, p)} (${formatDateKey(key, { ...p, calendar: other }, 'numeric')}${other === 'AD' && p.locale !== 'ne' ? ' AD' : ''})`;
}

/** Weekday name for a date key. */
export function weekdayOf(key: string, locale: Locale, short = false): string {
  return weekdayName(weekdayOfAd(parseDateKey(key.slice(0, 10))), locale, short);
}

function toDate(v: string | Date): Date {
  return v instanceof Date ? v : new Date(v);
}

/** Wall-clock time of an instant in the org timezone. */
export function formatClock(v: string | Date | null | undefined, p: DisplayPrefs, seconds = false): string {
  if (!v) return '—';
  const d = toDate(v);
  if (Number.isNaN(d.getTime())) return '—';
  return formatTime(d, p.timezone, { hour12: p.timeFormat === '12h', locale: p.locale, numerals: p.locale === 'ne' ? 'devanagari' : 'latin', seconds });
}

/** Date (preferred calendar) + time of an instant in the org timezone. */
export function formatDateTime(v: string | Date | null | undefined, p: DisplayPrefs): string {
  if (!v) return '—';
  const d = toDate(v);
  if (Number.isNaN(d.getTime())) return '—';
  return `${formatDateKey(localDateKey(d, p.timezone), p)}, ${formatClock(d, p)}`;
}

export function formatMinutes(m: number | null | undefined, locale: Locale): string {
  if (m === null || m === undefined) return '—';
  return formatDuration(m, locale);
}

/** Locale-aware integer/decimal (Devanagari digits in Nepali). */
export function formatNumber(n: number | null | undefined, locale: Locale, maxFractionDigits = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const s = n.toLocaleString('en-IN', { maximumFractionDigits: maxFractionDigits });
  return locale === 'ne' ? toDevanagariDigits(s) : s;
}

export function formatPercent(n: number | null | undefined, locale: Locale): string {
  if (n === null || n === undefined) return '—';
  return `${formatNumber(n, locale, 1)}%`;
}

/** Today's date key in a timezone. */
export function todayKey(tz: string, now = new Date()): string {
  return localDateKey(now, tz);
}

/** Human-friendly distance in metres/km. */
export function formatDistance(m: number | null | undefined, locale: Locale): string {
  if (m === null || m === undefined) return '—';
  if (m < 1000) return `${formatNumber(Math.round(m), locale, 0)} m`;
  return `${formatNumber(m / 1000, locale, 1)} km`;
}

/** "employee_limit_reached" → "Employee limit reached" (fallback label for codes without a translation). */
export function humanize(code: string): string {
  const s = code.replace(/[_.]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A local wall-clock "HH:mm" (e.g. a shift start) in the user's time format and numerals. */
export function formatHmLocal(hm: string, p: Pick<DisplayPrefs, 'locale' | 'timeFormat'>): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm);
  if (!m) return hm;
  const h = Number(m[1]) % 24;
  const mm = m[2];
  const digits = (s: string) => (p.locale === 'ne' ? toDevanagariDigits(s) : s);
  if (p.timeFormat === '24h') return digits(`${String(h).padStart(2, '0')}:${mm}`);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const am = h < 12;
  if (p.locale === 'ne') return `${am ? 'बिहान' : 'बेलुका'} ${digits(`${h12}:${mm}`)}`;
  return `${h12}:${mm} ${am ? 'AM' : 'PM'}`;
}

/** Parse "HH:mm" into minutes; null if invalid. */
export function hmToMinutes(hm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (h > 23 || mm > 59) return null;
  return h * 60 + mm;
}
