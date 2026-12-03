'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { Permission } from '@samay/core';
import { api, ApiError, onUnauthorized, setActiveOrgId } from './api';
import { usePrefs } from './prefs';

export interface OrgSummary {
  id: string;
  name: string;
  logoUrl: string | null;
  status: string;
  timezone: string;
  defaultCalendar: 'BS' | 'AD';
  role: { key: string; name: string; nameNe: string | null; scope: string; permissions: string[] };
  employeeId: string | null;
}

export interface Me {
  user: { id: string; email: string | null; emailVerified: boolean; phone: string | null; phoneVerified: boolean; fullName: string; avatarUrl: string | null; platformRole: 'super_admin' | 'support' | 'billing' | null; createdAt: string };
  preferences: { locale: 'en' | 'ne'; calendar: 'BS' | 'AD'; timeFormat: '12h' | '24h'; theme: string; lastOrgId: string | null; onboardingCompletedAt: string | null } | null;
  organizations: OrgSummary[];
  pendingJoinRequests: number;
}

export interface OrgDetail {
  id: string;
  name: string;
  code?: string;
  logoUrl: string | null;
  timezone: string;
  defaultCalendar: 'BS' | 'AD';
  weeklyOff: number[];
  province: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  panVat: string | null;
  status: string;
  joinByCodeEnabled: boolean;
  settings: Record<string, unknown>;
  brandColor: string | null;
  idCardTemplate: string;
  subscription: { planCode: string; planName: string; status: string; maxEmployees: number | null; maxBranches: number | null; features: string[] };
  /** What cards actually use (defaults when the plan has no branding). */
  branding?: { enabled: boolean; brandColor: string; idCardTemplate: string; logoUrl: string | null };
  counts: { employees: number; branches: number };
  me: { role: string; permissions: string[]; scope: string; employeeId: string | null };
}

export const ORG_COOKIE = 'samay_org';

function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}
function writeCookie(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}

/** Load /v1/me, apply the user's display preferences and wire preference persistence. */
export function useMe() {
  const prefs = usePrefs();
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const applied = useRef(false);

  const load = useCallback(async () => {
    try {
      const m = await api.get<Me>('/v1/me');
      setMe(m);
      setError(null);
      return m;
    } catch (e) {
      setError(e as ApiError);
      return null;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => onUnauthorized(() => router.replace(`/login?next=${encodeURIComponent(pathname)}`)), [router, pathname]);

  const { apply, setPersist } = prefs;
  useEffect(() => {
    if (!me || applied.current) return;
    applied.current = true;
    const p = me.preferences;
    if (p) apply({ locale: p.locale, calendar: p.calendar, timeFormat: p.timeFormat });
    if (p?.theme && p.theme !== 'system') document.documentElement.dataset.theme = p.theme;
    setPersist((patch) => {
      void api.patch('/v1/me/preferences', patch).catch(() => undefined);
    });
  }, [me, apply, setPersist]);

  useEffect(() => () => setPersist(null), [setPersist]);

  return { me, error, reload: load };
}

interface SessionValue {
  me: Me;
  org: OrgDetail;
  can: (p: Permission | Permission[]) => boolean;
  isEmployee: boolean;
  switchOrg: (id: string) => void;
  reloadOrg: () => Promise<void>;
  reloadMe: () => Promise<unknown>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession must be used inside the app shell');
  return v;
}

export async function signOut() {
  try {
    await api.auth('logout');
  } finally {
    window.location.href = '/login';
  }
}

export type BootState = { kind: 'loading' } | { kind: 'error'; error: ApiError } | { kind: 'ready'; value: SessionValue };

/** Boot the authenticated app: user, active organization and its permissions. */
export function useBootSession(): BootState {
  const { me, error, reload } = useMe();
  const router = useRouter();
  const { setTimezone } = usePrefs();
  const [orgId, setOrgId] = useState<string | null>(null);
  const [org, setOrg] = useState<OrgDetail | null>(null);
  const [orgError, setOrgError] = useState<ApiError | null>(null);

  useEffect(() => {
    if (!me) return;
    if (me.organizations.length === 0) {
      // Platform staff without an organization go straight to the platform console.
      router.replace(me.user.platformRole ? '/platform' : '/onboarding');
      return;
    }
    const ids = me.organizations.map((o) => o.id);
    const fromCookie = readCookie(ORG_COOKIE);
    const chosen = (fromCookie && ids.includes(fromCookie) && fromCookie) || (me.preferences?.lastOrgId && ids.includes(me.preferences.lastOrgId) && me.preferences.lastOrgId) || ids[0]!;
    setOrgId((cur) => (cur && ids.includes(cur) ? cur : chosen));
  }, [me, router]);

  const loadOrg = useCallback(async () => {
    if (!orgId) return;
    setActiveOrgId(orgId);
    writeCookie(ORG_COOKIE, orgId);
    try {
      const o = await api.get<OrgDetail>('/v1/org');
      setOrg(o);
      setOrgError(null);
      setTimezone(o.timezone);
    } catch (e) {
      setOrgError(e as ApiError);
    }
  }, [orgId, setTimezone]);

  useEffect(() => {
    setOrg(null);
    void loadOrg();
  }, [loadOrg]);

  if (error) return { kind: 'error', error };
  if (orgError) return { kind: 'error', error: orgError };
  if (!me || !org || org.id !== orgId) return { kind: 'loading' };
  const perms = new Set(org.me.permissions);
  return {
    kind: 'ready',
    value: {
      me,
      org,
      can: (p) => (Array.isArray(p) ? p.some((x) => perms.has(x)) : perms.has(p)),
      isEmployee: !!org.me.employeeId,
      switchOrg: (id) => {
        setOrgId(id);
        void api.patch('/v1/me/preferences', { lastOrgId: id }).catch(() => undefined);
        router.push('/app');
      },
      reloadOrg: loadOrg,
      reloadMe: reload,
      signOut,
    },
  };
}

export function SessionProvider({ value, children }: { value: SessionValue; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
