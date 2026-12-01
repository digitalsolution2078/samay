'use client';

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CalendarSystem, Locale } from '@samay/core';
import { translate, type TKey, type Translate, type Vars } from '@/i18n';
import { DEFAULT_PREFS, type DisplayPrefs } from './format';

type PersistFn = (p: Partial<{ locale: Locale; calendar: CalendarSystem; timeFormat: '12h' | '24h' }>) => void;

interface PrefsValue extends DisplayPrefs {
  t: Translate;
  setLocale: (l: Locale) => void;
  setCalendar: (c: CalendarSystem) => void;
  setTimeFormat: (f: '12h' | '24h') => void;
  setTimezone: (tz: string) => void;
  /** Persist hook set by the authenticated shell (PATCH /v1/me/preferences). */
  setPersist: (fn: PersistFn | null) => void;
  apply: (p: Partial<DisplayPrefs>) => void;
}

const Ctx = createContext<PrefsValue | null>(null);

function writeCookie(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}

export function PrefsProvider({ initialLocale, children }: { initialLocale: Locale; children: ReactNode }) {
  const [prefs, setPrefs] = useState<DisplayPrefs>({ ...DEFAULT_PREFS, locale: initialLocale });
  const persist = useRef<PersistFn | null>(null);

  const apply = useCallback((p: Partial<DisplayPrefs>) => {
    setPrefs((cur) => ({ ...cur, ...p }));
    if (p.locale) {
      writeCookie('samay_locale', p.locale);
      document.documentElement.lang = p.locale;
    }
  }, []);
  const setPersist = useCallback((fn: PersistFn | null) => {
    persist.current = fn;
  }, []);
  const setTimezone = useCallback((timezone: string) => apply({ timezone }), [apply]);

  const value = useMemo<PrefsValue>(() => {
    const t = (key: TKey, vars?: Vars) => translate(prefs.locale, key, vars);
    return {
      ...prefs,
      t,
      apply,
      setPersist,
      setTimezone,
      setLocale: (locale) => {
        apply({ locale });
        persist.current?.({ locale });
      },
      setCalendar: (calendar) => {
        apply({ calendar });
        persist.current?.({ calendar });
      },
      setTimeFormat: (timeFormat) => {
        apply({ timeFormat });
        persist.current?.({ timeFormat });
      },
    };
  }, [prefs, apply, setPersist, setTimezone]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePrefs(): PrefsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('usePrefs must be used inside PrefsProvider');
  return v;
}

export function useT(): Translate {
  return usePrefs().t;
}
