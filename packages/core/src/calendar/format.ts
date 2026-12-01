import type { AdDate, BsDate } from './index';

export type Locale = 'en' | 'ne';
export type CalendarSystem = 'BS' | 'AD';
export type NumeralSystem = 'latin' | 'devanagari';

export const BS_MONTHS_EN = [
  'Baisakh', 'Jestha', 'Asar', 'Shrawan', 'Bhadra', 'Ashwin',
  'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra',
] as const;

export const BS_MONTHS_NE = [
  'बैशाख', 'जेठ', 'असार', 'साउन', 'भदौ', 'असोज',
  'कात्तिक', 'मंसिर', 'पुस', 'माघ', 'फागुन', 'चैत',
] as const;

export const AD_MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export const AD_MONTHS_NE = [
  'जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन',
  'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर',
] as const;

export const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const WEEKDAYS_NE = ['आइतबार', 'सोमबार', 'मंगलबार', 'बुधबार', 'बिहीबार', 'शुक्रबार', 'शनिबार'] as const;
export const WEEKDAYS_SHORT_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const WEEKDAYS_SHORT_NE = ['आइत', 'सोम', 'मंगल', 'बुध', 'बिही', 'शुक्र', 'शनि'] as const;

const DEVANAGARI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];

export function toDevanagariDigits(input: string | number): string {
  return String(input).replace(/[0-9]/g, (d) => DEVANAGARI_DIGITS[Number(d)]!);
}

export function fromDevanagariDigits(input: string): string {
  return input.replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)));
}

export function formatDigits(input: string | number, numerals: NumeralSystem): string {
  return numerals === 'devanagari' ? toDevanagariDigits(input) : String(input);
}

export function bsMonthName(month: number, locale: Locale): string {
  const list = locale === 'ne' ? BS_MONTHS_NE : BS_MONTHS_EN;
  const name = list[month - 1];
  if (!name) throw new RangeError(`Invalid month ${month}`);
  return name;
}

export function adMonthName(month: number, locale: Locale): string {
  const list = locale === 'ne' ? AD_MONTHS_NE : AD_MONTHS_EN;
  const name = list[month - 1];
  if (!name) throw new RangeError(`Invalid month ${month}`);
  return name;
}

export function weekdayName(weekday: number, locale: Locale, short = false): string {
  const list = locale === 'ne' ? (short ? WEEKDAYS_SHORT_NE : WEEKDAYS_NE) : short ? WEEKDAYS_SHORT_EN : WEEKDAYS_EN;
  return list[weekday]!;
}

export interface DateFormatOptions {
  locale: Locale;
  numerals?: NumeralSystem;
  /** 'long' → "15 Mangsir 2083", 'numeric' → "2083-08-15" */
  style?: 'long' | 'numeric';
}

export function formatBsDate(d: BsDate, opts: DateFormatOptions): string {
  const numerals = opts.numerals ?? (opts.locale === 'ne' ? 'devanagari' : 'latin');
  if (opts.style === 'numeric') {
    return formatDigits(`${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`, numerals);
  }
  return `${formatDigits(d.day, numerals)} ${bsMonthName(d.month, opts.locale)} ${formatDigits(d.year, numerals)}`;
}

export function formatAdDate(d: AdDate, opts: DateFormatOptions): string {
  const numerals = opts.numerals ?? 'latin';
  if (opts.style === 'numeric') {
    return formatDigits(`${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`, numerals);
  }
  return `${formatDigits(d.day, numerals)} ${adMonthName(d.month, opts.locale)} ${formatDigits(d.year, numerals)}`;
}

/** Parse "2083-08-15", "2083/8/15" or Devanagari "२०८३-०८-१५" into a calendar date (no validation of range). */
export function parseNumericDate(input: string): { year: number; month: number; day: number } | null {
  const m = /^\s*(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\s*$/.exec(fromDevanagariDigits(input));
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}
