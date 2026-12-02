/**
 * App-wide state: preferences (language, calendar, time format, numerals, theme), session, memberships,
 * active organization and the API client. The session token is kept in SecureStore only.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useColorScheme } from 'react-native';
import { tokens } from '@samay/core';

type ThemeColors = typeof tokens.lightTheme;
import { ApiClient } from '../api/client';
import type { MeResponse, Membership, SessionResponse } from '../api/types';
import { type Translate, createT } from '../i18n';
import { DEFAULT_PREFS, type Prefs } from '../lib/format';
import { getApiBaseUrl, setServerOverride } from '../config';
import { appVersion, getDeviceId, peekDeviceId } from '../platform/device';
import { type StoredSession, secure } from '../platform/secure';

export interface AppState {
  booted: boolean;
  prefs: Prefs;
  /** Update preferences locally and (best effort) on the server. Returns whether the server accepted it. */
  setPrefs: (patch: Partial<Prefs>) => Promise<boolean>;
  onboarded: boolean;
  completeOnboarding: () => Promise<void>;
  t: Translate;
  colors: ThemeColors;
  dark: boolean;
  session: StoredSession | null;
  me: MeResponse | null;
  orgId: string | null;
  org: Membership | null;
  selectOrg: (id: string) => Promise<void>;
  api: ApiClient;
  signIn: (res: SessionResponse) => Promise<void>;
  signOut: (opts?: { remote?: boolean }) => Promise<void>;
  /** Reloads /me. Returns null when offline or signed out. */
  refreshMe: () => Promise<MeResponse | null>;
  sessionExpired: boolean;
  pendingInvite: string | null;
  setPendingInvite: (token: string | null) => Promise<void>;
}

const Ctx = createContext<AppState | null>(null);

function prefsFromServer(p: MeResponse['preferences'], fallback: Prefs): Prefs {
  if (!p) return fallback;
  return {
    locale: p.locale ?? fallback.locale,
    calendar: p.calendar ?? fallback.calendar,
    showSecondaryCalendar: p.showSecondaryCalendar ?? fallback.showSecondaryCalendar,
    timeFormat: p.timeFormat ?? fallback.timeFormat,
    numerals: p.numerals ?? fallback.numerals,
    theme: p.theme ?? fallback.theme,
  };
}

function pickOrg(me: MeResponse, stored: string | null): string | null {
  const ids = me.organizations.map((o) => o.id);
  if (stored && ids.includes(stored)) return stored;
  const last = me.preferences?.lastOrgId;
  if (last && ids.includes(last)) return last;
  return ids[0] ?? null;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const scheme = useColorScheme();
  const [booted, setBooted] = useState(false);
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [onboarded, setOnboarded] = useState(false);
  const [session, setSession] = useState<StoredSession | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [pendingInvite, setInvite] = useState<string | null>(null);

  const tokenRef = useRef<string | null>(null);
  const orgRef = useRef<string | null>(null);
  tokenRef.current = session?.token ?? null;
  orgRef.current = orgId;

  const api = useMemo(
    () =>
      new ApiClient({
        get baseUrl() {
          return getApiBaseUrl();
        },
        getToken: () => tokenRef.current,
        getOrgId: () => orgRef.current,
        appVersion,
        deviceId: peekDeviceId,
        onUnauthorized: () => {
          tokenRef.current = null;
          setSession(null);
          setMe(null);
          setSessionExpired(true);
          void secure.saveSession(null);
        },
      }),
    [],
  );

  const refreshMe = useCallback(async (): Promise<MeResponse | null> => {
    if (!tokenRef.current) return null;
    try {
      const m = await api.me();
      setMe(m);
      const stored = orgRef.current ?? (await secure.loadOrg());
      const chosen = pickOrg(m, stored);
      setOrgId(chosen);
      orgRef.current = chosen;
      await secure.saveOrg(chosen);
      return m;
    } catch {
      return null;
    }
  }, [api]);

  // ---- boot: local prefs + stored session, then (if online) the server's view
  useEffect(() => {
    let alive = true;
    (async () => {
      void getDeviceId().catch(() => undefined);
      const [p, ob, s, org, inv, server] = await Promise.all([secure.loadPrefs(), secure.isOnboarded(), secure.loadSession(), secure.loadOrg(), secure.loadInvite(), secure.loadServer()]);
      setServerOverride(server);
      if (!alive) return;
      const local = { ...DEFAULT_PREFS, ...(p ?? {}) };
      setPrefsState(local);
      setOnboarded(ob || !!s);
      setInvite(inv);
      if (s) {
        tokenRef.current = s.token;
        orgRef.current = org;
        setSession(s);
        setOrgId(org);
      }
      setBooted(true);
      if (s) {
        const m = await refreshMe();
        if (alive && m?.preferences) {
          const merged = prefsFromServer(m.preferences, local);
          setPrefsState(merged);
          void secure.savePrefs(merged);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [refreshMe]);

  const prefsRef = useRef<Prefs>(prefs);
  prefsRef.current = prefs;

  const setPrefs = useCallback(
    async (patch: Partial<Prefs>) => {
      const next: Prefs = { ...prefsRef.current, ...patch };
      prefsRef.current = next;
      setPrefsState(next);
      await secure.savePrefs(next);
      if (!tokenRef.current) return false;
      try {
        await api.updatePreferences(patch);
        return true;
      } catch {
        return false;
      }
    },
    [api],
  );

  const completeOnboarding = useCallback(async () => {
    await secure.setOnboarded();
    setOnboarded(true);
  }, []);

  const signIn = useCallback(
    async (res: SessionResponse) => {
      const s: StoredSession = { token: res.token, userId: res.user.id, fullName: res.user.fullName };
      tokenRef.current = s.token;
      await secure.saveSession(s);
      setSession(s);
      setSessionExpired(false);
      // The language/calendar/time format chosen during onboarding become the account's preferences.
      const prefs = prefsRef.current;
      try {
        await api.updatePreferences({
          locale: prefs.locale,
          calendar: prefs.calendar,
          timeFormat: prefs.timeFormat,
          showSecondaryCalendar: prefs.showSecondaryCalendar,
          numerals: prefs.numerals,
          theme: prefs.theme,
          onboardingCompleted: true,
        });
      } catch {
        // Non-fatal: preferences stay on the phone and are retried from Settings.
      }
      await refreshMe();
    },
    [api, refreshMe],
  );

  const signOut = useCallback(
    async (opts: { remote?: boolean } = {}) => {
      if (opts.remote !== false && tokenRef.current) {
        try {
          await api.logout();
        } catch {
          // Offline: the local session is still removed; the server session expires on its own.
        }
      }
      tokenRef.current = null;
      orgRef.current = null;
      await secure.saveSession(null);
      await secure.saveOrg(null);
      setSession(null);
      setMe(null);
      setOrgId(null);
    },
    [api],
  );

  const selectOrg = useCallback(
    async (id: string) => {
      orgRef.current = id;
      setOrgId(id);
      await secure.saveOrg(id);
      try {
        await api.updatePreferences({ lastOrgId: id });
      } catch {
        // best effort
      }
    },
    [api],
  );

  const setPendingInvite = useCallback(async (token: string | null) => {
    setInvite(token);
    await secure.saveInvite(token);
  }, []);

  const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && scheme === 'dark');
  const colors = dark ? tokens.darkTheme : tokens.lightTheme;
  const t = useMemo(() => createT(prefs.locale), [prefs.locale]);
  const org = me?.organizations.find((o) => o.id === orgId) ?? null;

  const value: AppState = {
    booted,
    prefs,
    setPrefs,
    onboarded,
    completeOnboarding,
    t,
    colors,
    dark,
    session,
    me,
    orgId,
    org,
    selectOrg,
    api,
    signIn,
    signOut,
    refreshMe,
    sessionExpired,
    pendingInvite,
    setPendingInvite,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside <AppProvider>');
  return v;
}
