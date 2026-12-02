/**
 * Offline queue + sync manager wiring: encrypted SQLite storage, NetInfo connectivity, AppState foregrounding.
 * All queue/sync logic lives in the pure modules src/offline/*; this file only connects them to the platform.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as RNAppState } from 'react-native';
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { SYNCED_RETENTION_MS } from '../config';
import { MemoryQueueStorage, OfflineQueue, type QueueStorage, type QueuedEvent } from '../offline/queue';
import { type FlushReport, SyncManager } from '../offline/sync';
import { type JsonCache, MemoryJsonCache, openLocalDb } from '../platform/sqliteStorage';
import { useApp } from './app';

export interface SyncState {
  ready: boolean;
  /** False if the encrypted database could not be opened (records then live in memory only). */
  persistent: boolean;
  queue: OfflineQueue;
  cache: JsonCache;
  /** Current user's queued rows (all orgs), oldest first. */
  items: QueuedEvent[];
  online: boolean;
  syncing: boolean;
  lastReport: FlushReport | null;
  flush: (force?: boolean) => Promise<FlushReport | null>;
  dismiss: (clientEventId: string) => Promise<void>;
}

const Ctx = createContext<SyncState | null>(null);

const isOnline = (s: NetInfoState) => !!s.isConnected && s.isInternetReachable !== false;

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { api, session } = useApp();
  const userId = session?.userId ?? null;
  const [ready, setReady] = useState(false);
  const [persistent, setPersistent] = useState(true);
  const [items, setItems] = useState<QueuedEvent[]>([]);
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastReport, setLastReport] = useState<FlushReport | null>(null);
  const onlineRef = useRef(true);
  const userRef = useRef<string | null>(userId);
  userRef.current = userId;

  // The queue object must exist synchronously for consumers; its storage is swapped in once SQLite opens.
  const storageHolder = useRef<{ s: QueueStorage }>({ s: new MemoryQueueStorage() });
  const cacheHolder = useRef<JsonCache>(new MemoryJsonCache());
  // Every storage call waits until the encrypted DB has been opened (or has definitively failed), so an event recorded
  // in the first moments after launch is never written to the in-memory fallback by accident.
  const dbOpened = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);
  if (!dbOpened.current) {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    dbOpened.current = { promise, resolve };
  }
  const whenOpen = () => dbOpened.current!.promise;
  const queue = useMemo(
    () =>
      new OfflineQueue({
        put: async (e) => (await whenOpen(), storageHolder.current.s.put(e)),
        get: async (id) => (await whenOpen(), storageHolder.current.s.get(id)),
        all: async () => (await whenOpen(), storageHolder.current.s.all()),
        delete: async (id) => (await whenOpen(), storageHolder.current.s.delete(id)),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const cache = useMemo<JsonCache>(
    () => ({
      get: async (k) => (await whenOpen(), cacheHolder.current.get(k)),
      set: async (k, v) => (await whenOpen(), cacheHolder.current.set(k, v)),
      clear: async () => (await whenOpen(), cacheHolder.current.clear()),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const manager = useMemo(
    () =>
      new SyncManager({
        queue,
        transport: { sync: (orgId, req) => api.sync(orgId, req) },
        isOnline: () => onlineRef.current,
      }),
    [api, queue],
  );

  const reload = useCallback(async () => {
    const uid = userRef.current;
    setItems(uid ? await queue.list({ userId: uid }) : []);
  }, [queue]);

  // ---- open the encrypted DB, recover interrupted sends, prune old synced rows
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const db = await openLocalDb();
        storageHolder.current.s = db.queueStorage;
        cacheHolder.current = db.cache;
      } catch (e) {
        console.warn('SAMAY: offline database unavailable, using memory', e);
        if (alive) setPersistent(false);
      }
      dbOpened.current!.resolve();
      await queue.recoverInterrupted();
      await queue.prune(SYNCED_RETENTION_MS);
      if (alive) {
        setReady(true);
        await reload();
      }
    })();
    return () => {
      alive = false;
    };
  }, [queue, reload]);

  useEffect(() => queue.subscribe(() => void reload()), [queue, reload]);
  // Signing out removes cached screens (they contain the user's own attendance records). Queued, unsynced events stay,
  // scoped to their owner, and sync when that user signs in again.
  const prevUser = useRef<string | null>(userId);
  useEffect(() => {
    if (prevUser.current && !userId) void cacheHolder.current.clear();
    prevUser.current = userId;
  }, [userId]);
  useEffect(() => {
    void reload();
  }, [userId, reload]);

  const flush = useCallback(
    async (force = false) => {
      const uid = userRef.current;
      if (!uid || !ready) return null;
      setSyncing(true);
      try {
        const r = await manager.flush(uid, { force });
        setLastReport(r);
        return r;
      } finally {
        setSyncing(false);
      }
    },
    [manager, ready],
  );

  // ---- connectivity: flush as soon as we are back online
  useEffect(() => {
    const unsub = NetInfo.addEventListener((s) => {
      const on = isOnline(s);
      const was = onlineRef.current;
      onlineRef.current = on;
      setOnline(on);
      if (on && !was) void flush(true);
    });
    void NetInfo.fetch().then((s) => {
      onlineRef.current = isOnline(s);
      setOnline(onlineRef.current);
    });
    return unsub;
  }, [flush]);

  // ---- foregrounding + periodic retry while there is something pending
  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (st) => {
      if (st === 'active') void flush(true);
    });
    const timer = setInterval(() => {
      if (RNAppState.currentState === 'active') void flush(false);
    }, 60_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [flush]);

  // ---- first flush after sign-in / boot
  useEffect(() => {
    if (ready && userId) void flush(true);
  }, [ready, userId, flush]);

  const dismiss = useCallback(
    async (id: string) => {
      await queue.dismiss(id);
    },
    [queue],
  );

  const value: SyncState = { ready, persistent, queue, cache, items, online, syncing, lastReport, flush, dismiss };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSync(): SyncState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSync must be used inside <SyncProvider>');
  return v;
}
