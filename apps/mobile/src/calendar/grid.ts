/**
 * Month grids and month navigation in BS or AD, built on @samay/core/calendar — PURE, unit tested.
 */
import {
  type CalendarSystem,
  type DateKey,
  adMonthRange,
  bsMonthRange,
  dateKeyToBs,
  isProvisionalYear,
  parseDateKey,
  supportedBsRange,
  weekdayOfAd,
} from '@samay/core';

export interface MonthRef {
  calendar: CalendarSystem;
  year: number;
  /** 1–12 */
  month: number;
}

export interface GridCell {
  dateKey: DateKey;
  /** Day number in the grid's calendar. */
  day: number;
  weekday: number;
}

export function monthOf(dateKey: DateKey, calendar: CalendarSystem): MonthRef {
  if (calendar === 'BS') {
    const b = dateKeyToBs(dateKey);
    return { calendar, year: b.year, month: b.month };
  }
  const a = parseDateKey(dateKey);
  return { calendar, year: a.year, month: a.month };
}

export function monthRange(m: MonthRef): { start: DateKey; end: DateKey; days: number } {
  return m.calendar === 'BS' ? bsMonthRange(m.year, m.month) : adMonthRange(m.year, m.month);
}

export function shiftMonth(m: MonthRef, delta: number): MonthRef {
  const idx = m.year * 12 + (m.month - 1) + delta;
  return { calendar: m.calendar, year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

/** Whether a month can be shown (BS months must fall inside the bundled calendar table). */
export function isSupportedMonth(m: MonthRef): boolean {
  if (m.calendar === 'AD') return m.year >= 1944 && m.year <= 2033;
  const r = supportedBsRange();
  return m.year >= r.minYear && m.year <= r.maxYear;
}

export function isProvisionalMonth(m: MonthRef): boolean {
  return m.calendar === 'BS' && isProvisionalYear(m.year);
}

/**
 * Weeks (Sunday-first, as on Nepali wall calendars) of a month; null pads the first/last week.
 */
export function monthGrid(m: MonthRef): Array<Array<GridCell | null>> {
  const { start, days } = monthRange(m);
  const first = parseDateKey(start);
  const lead = weekdayOfAd(first);
  const cells: Array<GridCell | null> = Array.from({ length: lead }, () => null);
  const startMs = Date.UTC(first.year, first.month - 1, first.day);
  for (let i = 0; i < days; i++) {
    const d = new Date(startMs + i * 86_400_000);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    cells.push({ dateKey: key, day: i + 1, weekday: (lead + i) % 7 });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: Array<Array<GridCell | null>> = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
