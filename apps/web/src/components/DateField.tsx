'use client';

import { useEffect, useState } from 'react';
import { bsToDateKey, dateKeyToBs, isValidBs, parseNumericDate, toDevanagariDigits } from '@samay/core';
import { formatDateKey } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { Field } from './ui';

function bsString(key: string): string {
  try {
    const b = dateKeyToBs(key);
    return `${b.year}-${String(b.month).padStart(2, '0')}-${String(b.day).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

/** Convert a typed BS date ("2083-08-16", Devanagari digits allowed) to an AD date key, or null. */
export function bsInputToKey(input: string): string | null {
  const p = parseNumericDate(input);
  if (!p) return null;
  try {
    return isValidBs(p) ? bsToDateKey(p) : null;
  } catch {
    return null;
  }
}

/**
 * Date input that follows the user's calendar preference. Value is always an AD date key
 * ('YYYY-MM-DD') because that is what the API stores; BS users type BS dates.
 */
export function DateField({ label, value, onChange, required, optional, className, min, max }: { label: string; value: string; onChange: (key: string) => void; required?: boolean; optional?: boolean; className?: string; min?: string; max?: string }) {
  const { calendar, locale, t } = usePrefs();
  const [text, setText] = useState(value ? bsString(value) : '');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (calendar === 'BS') {
      const cur = bsInputToKey(text);
      if (cur !== value) setText(value ? bsString(value) : '');
    }
    // Only resync when the external value changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, calendar]);

  if (calendar === 'AD') {
    return (
      <Field label={`${label} (${t('c.ad')})`} optional={optional} className={className} hint={value ? formatDateKey(value, { locale, calendar: 'BS' }) : undefined}>
        {(id, d) => <input id={id} aria-describedby={d} type="date" className="input" value={value} min={min} max={max} required={required} onChange={(e) => onChange(e.target.value)} />}
      </Field>
    );
  }
  return (
    <Field
      label={`${label} (${t('c.bs')})`}
      optional={optional}
      className={className}
      error={err}
      hint={value ? formatDateKey(value, { locale, calendar: 'AD' }) : locale === 'ne' ? `${toDevanagariDigits('2083-08-16')} जस्तै` : 'e.g. 2083-08-16'}
    >
      {(id, d) => (
        <input
          id={id}
          aria-describedby={d}
          aria-invalid={err ? true : undefined}
          className="input"
          inputMode="numeric"
          placeholder="YYYY-MM-DD"
          value={text}
          required={required}
          onChange={(e) => {
            const v = e.target.value;
            setText(v);
            if (!v.trim()) {
              setErr(null);
              onChange('');
              return;
            }
            const key = bsInputToKey(v);
            if (key) {
              setErr(null);
              onChange(key);
            } else if (/^\D*\d{4}\D\d{1,2}\D\d{1,2}\D*$/.test(v.replace(/[०-९]/g, '0'))) {
              setErr(t('errors.validation'));
            }
          }}
        />
      )}
    </Field>
  );
}
