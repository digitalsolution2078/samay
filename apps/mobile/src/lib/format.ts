/**
 * Display formatting driven by user preferences, built entirely on @samay/core (calendar, time, digits).
 * PURE — unit tested.
 */
import {
  type CalendarSystem,
  type DateKey,
  type Locale,
  type NumeralSystem,
  adMonthName,
  bsMonthName,
  dateKeyToBs,
  formatAdDate,
  formatBsDate,
  formatDigits,
  formatDuration,
  formatTime,
  localDateKey,
  parseDateKey,
  weekdayName,
  weekdayOfAd,
} from '@samay/core';
import type { MonthRef } from '../calendar/grid';

export interface Prefs {
  locale: Locale;
  calendar: CalendarSystem;
  showSecondaryCalendar: boolean;
  timeFormat: '12h' | '24h';
  numerals: 'auto' | 'latin' | 'devanagari';
  theme: 'system' | 'light' | 'dark';
}

export const DEFAULT_PREFS: Prefs = {
  locale: 'en',
  calendar: 'BS',
  showSecondaryCalendar: true,
  timeFormat: '12h',
  numerals: 'auto',
  theme: 'system',
};

export function numeralsFor(p: Pick<Prefs, 'locale' | 'numerals'>): NumeralSystem {
  if (p.numerals === 'latin' || p.numerals === 'devanagari') return p.numerals;
  return p.locale === 'ne' ? 'devanagari' : 'latin';
}

export const otherCalendar = (c: CalendarSystem): CalendarSystem => (c === 'BS' ? 'AD' : 'BS');

export function fmtNumber(n: number | string, p: Prefs): string {
  return formatDigits(n, numeralsFor(p));
}

export function fmtTime(instant: Date, tz: string, p: Prefs, seconds = false): string {
  return formatTime(instant, tz, { hour12: p.timeFormat === '12h', numerals: numeralsFor(p), seconds, locale: p.locale });
}

export function fmtDateKey(key: DateKey, p: Prefs, calendar: CalendarSystem = p.calendar, style: 'long' | 'numeric' = 'long'): string {
  const numerals = numeralsFor(p);
  if (calendar === 'BS') return formatBsDate(dateKeyToBs(key), { locale: p.locale, numerals, style });
  return formatAdDate(parseDateKey(key), { locale: p.locale, numerals, style });
}

export function fmtDateWithWeekday(key: DateKey, p: Prefs, calendar: CalendarSystem = p.calendar): string {
  const wd = weekdayName(weekdayOfAd(parseDateKey(key)), p.locale);
  return `${wd}, ${fmtDateKey(key, p, calendar)}`;
}

export function fmtInstantDate(instant: Date, tz: string, p: Prefs, calendar: CalendarSystem = p.calendar): string {
  return fmtDateKey(localDateKey(instant, tz), p, calendar);
}

export function fmtDuration(minutes: number, p: Prefs): string {
  return formatDuration(minutes, p.locale, numeralsFor(p));
}

export function monthTitle(m: MonthRef, p: Prefs): string {
  const name = m.calendar === 'BS' ? bsMonthName(m.month, p.locale) : adMonthName(m.month, p.locale);
  return `${name} ${formatDigits(m.year, numeralsFor(p))}`;
}

export function shortWeekday(weekday: number, p: Prefs): string {
  return weekdayName(weekday, p.locale, true);
}

/** Parse "HH:mm" (Latin or Devanagari digits) → minutes since midnight, or null. */
export function parseHmInput(input: string): number | null {
  const s = input.trim().replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}
