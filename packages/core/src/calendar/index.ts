import { BS_EPOCH_AD, BS_MAX_YEAR, BS_MIN_YEAR, BS_MONTH_DAYS, PROVISIONAL_FROM_YEAR } from './data';

/** A calendar date with no time component. month is 1-based. */
export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}
export type BsDate = CalendarDate;
export type AdDate = CalendarDate;

export interface BsConversion extends BsDate {
  /** True when the year's month lengths are not yet confirmed by an official source. */
  provisional: boolean;
}

export class CalendarRangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CalendarRangeError';
  }
}

const MS_PER_DAY = 86_400_000;

// ---- runtime year table (bundled data + verified overrides) ----------------

const yearTable = new Map<number, readonly number[]>();
const verifiedOverrides = new Set<number>();
for (const [y, days] of Object.entries(BS_MONTH_DAYS)) yearTable.set(Number(y), days);

let minYear = BS_MIN_YEAR;
let maxYear = BS_MAX_YEAR;
/** cumulative day offset of BS year Y's Baisakh 1 from BS 2000-01-01 */
let yearStartOffsets = new Map<number, number>();

function rebuildOffsets(): void {
  yearStartOffsets = new Map();
  let acc = 0;
  for (let y = minYear; y <= maxYear; y++) {
    const days = yearTable.get(y);
    if (!days) throw new CalendarRangeError(`Missing BS calendar data for year ${y}`);
    yearStartOffsets.set(y, acc);
    acc += sum(days);
  }
}
rebuildOffsets();

function sum(xs: readonly number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s;
}

/**
 * Register officially verified month lengths for a BS year (e.g. loaded from the
 * `calendar_years` table after a platform admin publishes the official Panchanga).
 * May override a bundled year or extend the range by exactly one year.
 */
export function registerYearData(year: number, monthDays: readonly number[]): void {
  if (monthDays.length !== 12) throw new CalendarRangeError('A BS year needs 12 month lengths');
  if (monthDays.some((d) => !Number.isInteger(d) || d < 29 || d > 32)) {
    throw new CalendarRangeError('BS month lengths must be integers between 29 and 32');
  }
  const total = sum(monthDays);
  if (total < 365 || total > 366) throw new CalendarRangeError(`BS year length ${total} is not 365/366`);
  if (year < minYear - 1 || year > maxYear + 1) {
    throw new CalendarRangeError(`Year ${year} must be within or adjacent to ${minYear}–${maxYear}`);
  }
  if (year === minYear - 1) {
    throw new CalendarRangeError('Extending the range before the epoch year is not supported');
  }
  yearTable.set(year, [...monthDays]);
  verifiedOverrides.add(year);
  if (year > maxYear) maxYear = year;
  rebuildOffsets();
}

export function supportedBsRange(): { minYear: number; maxYear: number } {
  return { minYear, maxYear };
}

export function isProvisionalYear(year: number): boolean {
  return year >= PROVISIONAL_FROM_YEAR && !verifiedOverrides.has(year);
}

// ---- AD helpers -------------------------------------------------------------

/** Days since 1970-01-01 for an AD calendar date (proleptic Gregorian). */
export function adToDayNumber(d: AdDate): number {
  return Math.floor(Date.UTC(d.year, d.month - 1, d.day) / MS_PER_DAY);
}

export function dayNumberToAd(n: number): AdDate {
  const dt = new Date(n * MS_PER_DAY);
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
}

export function isValidAd(d: AdDate): boolean {
  if (!Number.isInteger(d.year) || !Number.isInteger(d.month) || !Number.isInteger(d.day)) return false;
  if (d.month < 1 || d.month > 12 || d.day < 1) return false;
  const back = dayNumberToAd(adToDayNumber(d));
  return back.year === d.year && back.month === d.month && back.day === d.day;
}

/** 0 = Sunday … 6 = Saturday */
export function weekdayOfAd(d: AdDate): number {
  return (((adToDayNumber(d) + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday (4)
}

// ---- date keys ('YYYY-MM-DD', always AD) -----------------------------------

export type DateKey = string;

export function toDateKey(d: AdDate): DateKey {
  return `${String(d.year).padStart(4, '0')}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

export function parseDateKey(key: DateKey): AdDate {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) throw new CalendarRangeError(`Invalid date key: ${key}`);
  const d = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  if (!isValidAd(d)) throw new CalendarRangeError(`Invalid date: ${key}`);
  return d;
}

export function addDaysToKey(key: DateKey, days: number): DateKey {
  return toDateKey(dayNumberToAd(adToDayNumber(parseDateKey(key)) + days));
}

export function diffDateKeys(a: DateKey, b: DateKey): number {
  return adToDayNumber(parseDateKey(a)) - adToDayNumber(parseDateKey(b));
}

export function eachDateKey(start: DateKey, end: DateKey): DateKey[] {
  const out: DateKey[] = [];
  const s = adToDayNumber(parseDateKey(start));
  const e = adToDayNumber(parseDateKey(end));
  for (let n = s; n <= e; n++) out.push(toDateKey(dayNumberToAd(n)));
  return out;
}

// ---- BS ---------------------------------------------------------------------

const EPOCH_DAY_NUMBER = adToDayNumber(BS_EPOCH_AD);

export function daysInBsMonth(year: number, month: number): number {
  const days = yearTable.get(year);
  if (!days) throw new CalendarRangeError(`BS year ${year} is outside the supported range ${minYear}–${maxYear}`);
  const n = days[month - 1];
  if (n === undefined) throw new CalendarRangeError(`Invalid BS month ${month}`);
  return n;
}

export function daysInBsYear(year: number): number {
  const days = yearTable.get(year);
  if (!days) throw new CalendarRangeError(`BS year ${year} is outside the supported range ${minYear}–${maxYear}`);
  return sum(days);
}

export function isValidBs(d: BsDate): boolean {
  if (!Number.isInteger(d.year) || !Number.isInteger(d.month) || !Number.isInteger(d.day)) return false;
  if (d.year < minYear || d.year > maxYear || d.month < 1 || d.month > 12 || d.day < 1) return false;
  return d.day <= daysInBsMonth(d.year, d.month);
}

function bsToOffset(d: BsDate): number {
  if (!isValidBs(d)) throw new CalendarRangeError(`Invalid or unsupported BS date ${d.year}-${d.month}-${d.day}`);
  const days = yearTable.get(d.year)!;
  let off = yearStartOffsets.get(d.year)!;
  for (let m = 0; m < d.month - 1; m++) off += days[m]!;
  return off + d.day - 1;
}

export function bsToDayNumber(d: BsDate): number {
  return EPOCH_DAY_NUMBER + bsToOffset(d);
}

export function dayNumberToBs(n: number): BsConversion {
  let off = n - EPOCH_DAY_NUMBER;
  if (off < 0) throw new CalendarRangeError('Date is before the supported BS range (2000-01-01 BS / 1943-04-14 AD)');
  for (let y = minYear; y <= maxYear; y++) {
    const days = yearTable.get(y)!;
    const len = sum(days);
    if (off < len) {
      for (let m = 0; m < 12; m++) {
        const md = days[m]!;
        if (off < md) return { year: y, month: m + 1, day: off + 1, provisional: isProvisionalYear(y) };
        off -= md;
      }
    }
    off -= len;
  }
  throw new CalendarRangeError(`Date is after the supported BS range (ends ${maxYear} BS)`);
}

export function adToBs(d: AdDate): BsConversion {
  if (!isValidAd(d)) throw new CalendarRangeError(`Invalid AD date ${d.year}-${d.month}-${d.day}`);
  return dayNumberToBs(adToDayNumber(d));
}

export function bsToAd(d: BsDate): AdDate {
  return dayNumberToAd(bsToDayNumber(d));
}

export function bsToDateKey(d: BsDate): DateKey {
  return toDateKey(bsToAd(d));
}

export function dateKeyToBs(key: DateKey): BsConversion {
  return adToBs(parseDateKey(key));
}

/** AD date range (inclusive) covered by a BS month — used for BS monthly reports and payroll periods. */
export function bsMonthRange(year: number, month: number): { start: DateKey; end: DateKey; days: number } {
  const days = daysInBsMonth(year, month);
  return {
    start: bsToDateKey({ year, month, day: 1 }),
    end: bsToDateKey({ year, month, day: days }),
    days,
  };
}

export function adMonthRange(year: number, month: number): { start: DateKey; end: DateKey; days: number } {
  const start = { year, month, day: 1 };
  const next = month === 12 ? { year: year + 1, month: 1, day: 1 } : { year, month: month + 1, day: 1 };
  const endN = adToDayNumber(next) - 1;
  return { start: toDateKey(start), end: toDateKey(dayNumberToAd(endN)), days: endN - adToDayNumber(start) + 1 };
}

/**
 * Nepal's fiscal year runs from 1 Shrawan to the last day of Asar.
 * Returns e.g. { startYear: 2083, label: '2083/84', start, end }.
 */
export function bsFiscalYear(d: BsDate): { startYear: number; label: string; start: DateKey; end: DateKey } {
  const startYear = d.month >= 4 ? d.year : d.year - 1;
  const endYear = startYear + 1;
  return {
    startYear,
    label: `${startYear}/${String(endYear).slice(-2)}`,
    start: bsToDateKey({ year: startYear, month: 4, day: 1 }),
    end: bsToDateKey({ year: endYear, month: 3, day: daysInBsMonth(endYear, 3) }),
  };
}

export { BS_MIN_YEAR, BS_MAX_YEAR, PROVISIONAL_FROM_YEAR };
export * from './format';
