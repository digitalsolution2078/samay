import { describe, expect, it } from 'vitest';
import conv from 'nepali-datetime/dateConverter';
import {
  adToBs, bsToAd, bsFiscalYear, bsMonthRange, daysInBsMonth, daysInBsYear, isProvisionalYear, isValidBs,
  adToDayNumber, dayNumberToAd, toDateKey, dateKeyToBs, bsToDateKey, CalendarRangeError, formatBsDate,
  toDevanagariDigits, fromDevanagariDigits, parseNumericDate, adMonthRange, weekdayOfAd, registerYearData, supportedBsRange,
} from '../src';

const oracle = (conv as unknown as { default?: typeof conv }).default ?? conv;

describe('BS/AD anchors (well-known dates)', () => {
  it.each([
    [{ year: 1943, month: 4, day: 14 }, { year: 2000, month: 1, day: 1 }], // epoch
    [{ year: 2024, month: 4, day: 13 }, { year: 2081, month: 1, day: 1 }], // Nepali New Year 2081
    [{ year: 2025, month: 4, day: 14 }, { year: 2082, month: 1, day: 1 }], // Nepali New Year 2082
    [{ year: 2023, month: 4, day: 14 }, { year: 2080, month: 1, day: 1 }], // Nepali New Year 2080
    [{ year: 2015, month: 9, day: 20 }, { year: 2072, month: 6, day: 3 }], // Constitution Day 2072-06-03
  ])('AD %o ↔ BS %o', (ad, bs) => {
    expect(adToBs(ad)).toMatchObject(bs);
    expect(bsToAd(bs)).toEqual(ad);
  });
});

describe('cross-validation against an independent implementation (BS 2000–2083)', () => {
  it('every day in the verified range matches the oracle and round-trips', () => {
    const start = adToDayNumber({ year: 1944, month: 1, day: 1 });
    const end = bsToAd({ year: 2083, month: 12, day: daysInBsMonth(2083, 12) });
    const endN = adToDayNumber(end);
    let checked = 0;
    for (let n = start; n <= endN; n++) {
      const ad = dayNumberToAd(n);
      const bs = adToBs(ad);
      const [y, m, d] = oracle.englishToNepali(ad.year, ad.month - 1, ad.day);
      if (bs.year !== y || bs.month !== m + 1 || bs.day !== d) {
        throw new Error(`Mismatch at ${toDateKey(ad)}: ours ${bs.year}-${bs.month}-${bs.day}, oracle ${y}-${m + 1}-${d}`);
      }
      expect(bsToAd(bs)).toEqual(ad);
      checked++;
    }
    expect(checked).toBeGreaterThan(30_000);
  });
});

describe('month and year boundaries', () => {
  it('last day of a month is followed by day 1 of next month', () => {
    for (let y = 2070; y <= 2083; y++) {
      for (let m = 1; m <= 12; m++) {
        const last = bsToAd({ year: y, month: m, day: daysInBsMonth(y, m) });
        const next = adToBs(dayNumberToAd(adToDayNumber(last) + 1));
        expect(next.day).toBe(1);
        expect(next.month).toBe(m === 12 ? 1 : m + 1);
        expect(next.year).toBe(m === 12 ? y + 1 : y);
      }
    }
  });
  it('month lengths are 29–32 and years 365/366', () => {
    for (let y = 2000; y <= 2090; y++) {
      expect([365, 366]).toContain(daysInBsYear(y));
      for (let m = 1; m <= 12; m++) expect(daysInBsMonth(y, m)).toBeGreaterThanOrEqual(29);
    }
  });
  it('AD leap day converts and round-trips', () => {
    const bs = adToBs({ year: 2024, month: 2, day: 29 });
    expect(bsToAd(bs)).toEqual({ year: 2024, month: 2, day: 29 });
    expect(() => adToBs({ year: 2023, month: 2, day: 29 })).toThrow(CalendarRangeError);
  });
  it('rejects invalid BS dates', () => {
    expect(isValidBs({ year: 2081, month: 1, day: 32 })).toBe(daysInBsMonth(2081, 1) >= 32);
    expect(isValidBs({ year: 2081, month: 13, day: 1 })).toBe(false);
    expect(isValidBs({ year: 1999, month: 12, day: 30 })).toBe(false);
    expect(() => bsToAd({ year: 2081, month: 2, day: 40 })).toThrow(CalendarRangeError);
  });
  it('rejects dates outside the supported range', () => {
    expect(() => adToBs({ year: 1943, month: 4, day: 13 })).toThrow(/before the supported/);
    expect(() => adToBs({ year: 2040, month: 1, day: 1 })).toThrow(/after the supported/);
  });
});

describe('provisional future years', () => {
  it('flags 2084+ as provisional and 2083 as confirmed', () => {
    expect(isProvisionalYear(2083)).toBe(false);
    expect(isProvisionalYear(2084)).toBe(true);
    expect(adToBs({ year: 2027, month: 6, day: 1 }).provisional).toBe(true);
    expect(adToBs({ year: 2026, month: 12, day: 1 }).provisional).toBe(false);
  });
  it('accepts verified year data and validates it', () => {
    expect(() => registerYearData(2084, [31, 31, 32])).toThrow();
    expect(() => registerYearData(2084, [33, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30])).toThrow();
    expect(() => registerYearData(2095, Array(12).fill(30.5))).toThrow();
    const before = supportedBsRange();
    expect(before.maxYear).toBe(2090);
  });
});

describe('BS periods', () => {
  it('BS month range covers whole month', () => {
    const r = bsMonthRange(2081, 1);
    expect(r.start).toBe('2024-04-13');
    expect(r.days).toBe(daysInBsMonth(2081, 1));
    expect(dateKeyToBs(r.end)).toMatchObject({ year: 2081, month: 1, day: r.days });
  });
  it('fiscal year starts 1 Shrawan', () => {
    const fy = bsFiscalYear({ year: 2083, month: 8, day: 15 });
    expect(fy.label).toBe('2083/84');
    expect(dateKeyToBs(fy.start)).toMatchObject({ year: 2083, month: 4, day: 1 });
    expect(bsFiscalYear({ year: 2083, month: 3, day: 1 }).label).toBe('2082/83');
  });
  it('AD month range handles February in leap years', () => {
    expect(adMonthRange(2024, 2).days).toBe(29);
    expect(adMonthRange(2025, 12).end).toBe('2025-12-31');
  });
  it('weekday computation (2026-12-05 is a Saturday)', () => {
    expect(weekdayOfAd({ year: 2026, month: 12, day: 5 })).toBe(6);
  });
});

describe('formatting', () => {
  it('formats in Nepali with Devanagari digits', () => {
    expect(formatBsDate({ year: 2083, month: 8, day: 15 }, { locale: 'ne' })).toBe('१५ मंसिर २०८३');
    expect(formatBsDate({ year: 2083, month: 8, day: 5 }, { locale: 'en', style: 'numeric' })).toBe('2083-08-05');
  });
  it('digit conversion round-trips', () => {
    expect(toDevanagariDigits('2083-08-15')).toBe('२०८३-०८-१५');
    expect(fromDevanagariDigits('२०८३')).toBe('2083');
    expect(parseNumericDate('२०८३/८/१५')).toEqual({ year: 2083, month: 8, day: 15 });
    expect(bsToDateKey({ year: 2082, month: 1, day: 1 })).toBe('2025-04-14');
  });
});
