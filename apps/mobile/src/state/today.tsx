/**
 * "Today" for the active organization: GET /v1/attendance/me/today (state, shift, geofences, verification policy),
 * cached in the encrypted local DB for offline use, merged with this phone's queued events.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AttendanceState } from '@samay/core';
import { ApiError } from '../api/client';
import type { TodayResponse, UiAction } from '../api/types';
import { type TimelineItem, buildTimeline, projectState, projectedActions } from '../attendance/today';
import { useApp } from './app';
import { useSync } from './sync';

interface Cached {
  data: TodayResponse;
  skewMs: number;
}

export interface TodayState {
  data: TodayResponse | null;
  loading: boolean;
  error: unknown;
  /** True when no employee profile exists in this org (403 from self-service routes). */
  noEmployee: boolean;
  /** Epoch ms when the shown data was fetched, if it came from the local cache. */
  cachedAt: number | null;
  /** Server clock minus device clock (ms), from the latest response. */
  skewMs: number;
  timeline: TimelineItem[];
  state: AttendanceState;
  actions: UiAction[];
  refresh: () => Promise<void>;
}

const Ctx = createContext<TodayState | null>(null);

export function TodayProvider({ children }: { children: React.ReactNode }) {
  const { api, orgId, session } = useApp();
  const { cache, items, ready } = useSync();
  const [data, setData] = useState<TodayResponse | null>(null);
  const [skewMs, setSkew] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [noEmployee, setNoEmployee] = useState(false);
  const [cachedAt, setCachedAt] = useState<number | null>(null);
  const key = session && orgId ? `today:${session.userId}:${orgId}` : null;

  const refresh = useCallback(async () => {
    if (!key || !orgId) return;
    setLoading(true);
    try {
      const sent = Date.now();
      const d = await api.today(orgId);
      const received = Date.now();
      const skew = Date.parse(d.serverTime) - Math.round((sent + received) / 2);
      setData(d);
      setSkew(skew);
      setCachedAt(null);
      setError(null);
      setNoEmployee(false);
      await cache.set(key, { data: d, skewMs: skew } satisfies Cached);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) setNoEmployee(true);
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [api, cache, key, orgId]);

  // On org switch: show the cached copy immediately, then refresh from the server.
  useEffect(() => {
    let alive = true;
    setData(null);
    setNoEmployee(false);
    setError(null);
    if (!key || !ready) return;
    (async () => {
      const c = await cache.get<Cached>(key);
      if (alive && c) {
        setData(c.value.data);
        setSkew(c.value.skewMs);
        setCachedAt(c.savedAt);
      }
      if (alive) await refresh();
    })();
    return () => {
      alive = false;
    };
  }, [key, ready, cache, refresh]);

  const timeline = useMemo(() => {
    if (!data) return [];
    const mine = items.filter((i) => i.orgId === orgId);
    return buildTimeline(data.events, mine, skewMs);
  }, [data, items, orgId, skewMs]);

  const state = useMemo<AttendanceState>(() => (data ? projectState(timeline) : 'off'), [data, timeline]);
  const actions = useMemo<UiAction[]>(() => (data ? projectedActions(timeline) : []), [data, timeline]);

  const value: TodayState = { data, loading, error, noEmployee, cachedAt, skewMs, timeline, state, actions, refresh };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useToday(): TodayState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useToday must be used inside <TodayProvider>');
  return v;
}
