'use client';

import { adMonthName, adMonthRange, bsMonthName, bsMonthRange, dateKeyToBs } from '@samay/core';
import { formatNumber } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { Button } from './ui';

export interface MonthValue {
  cal: 'BS' | 'AD';
  year: number;
  month: number;
}

export function currentMonth(cal: 'BS' | 'AD', todayKey: string): MonthValue {
  if (cal === 'BS') {
    const b = dateKeyToBs(todayKey);
    return { cal, year: b.year, month: b.month };
  }
  return { cal, year: Number(todayKey.slice(0, 4)), month: Number(todayKey.slice(5, 7)) };
}

export function monthRange(m: MonthValue): { start: string; end: string; days: number } {
  return m.cal === 'BS' ? bsMonthRange(m.year, m.month) : adMonthRange(m.year, m.month);
}

export function shiftMonth(m: MonthValue, delta: number): MonthValue {
  let month = m.month + delta;
  let year = m.year;
  while (month < 1) {
    month += 12;
    year -= 1;
  }
  while (month > 12) {
    month -= 12;
    year += 1;
  }
  return { ...m, year, month };
}

export function monthLabel(m: MonthValue, locale: 'en' | 'ne'): string {
  const name = m.cal === 'BS' ? bsMonthName(m.month, locale) : adMonthName(m.month, locale);
  return `${name} ${formatNumber(m.year, locale, 0).replace(/,/g, '')}`;
}

/** Previous / next month navigator for BS or AD months. */
export function MonthNav({ value, onChange }: { value: MonthValue; onChange: (m: MonthValue) => void }) {
  const { t, locale } = usePrefs();
  return (
    <div className="flex items-center gap-2">
      <Button variant="secondary" size="sm" onClick={() => onChange(shiftMonth(value, -1))} aria-label={t('me.prevMonth')}>
        ←
      </Button>
      <span className="min-w-[10rem] text-center font-semibold">
        {monthLabel(value, locale)} {value.cal === 'BS' ? t('c.bs') : t('c.ad')}
      </span>
      <Button variant="secondary" size="sm" onClick={() => onChange(shiftMonth(value, 1))} aria-label={t('me.nextMonth')}>
        →
      </Button>
    </div>
  );
}
