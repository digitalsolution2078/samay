/**
 * Web build of the local store (React Native Web previews only — the Android/iOS apps use sqliteStorage.ts).
 * Same interfaces, backed by localStorage, so expo-sqlite (and its wasm worker) is never bundled for web.
 */
import type { QueueStorage, QueuedEvent } from '../offline/queue';

export interface JsonCache {
  get<T>(key: string): Promise<{ value: T; savedAt: number } | null>;
  set(key: string, value: unknown): Promise<void>;
  clear(): Promise<void>;
}

export interface LocalDb {
  queueStorage: QueueStorage;
  cache: JsonCache;
}

const store = {
  read<T>(k: string, fallback: T): T {
    try {
      const v = globalThis.localStorage?.getItem(k);
      return v ? (JSON.parse(v) as T) : fallback;
    } catch {
      return fallback;
    }
  },
  write(k: string, v: unknown) {
    try {
      globalThis.localStorage?.setItem(k, JSON.stringify(v));
    } catch {
      /* storage unavailable: keep in memory only */
    }
  },
};

const QUEUE = 'samay.queue';
const CACHE = 'samay.cache';

class WebQueueStorage implements QueueStorage {
  private all_(): Record<string, QueuedEvent> {
    return store.read<Record<string, QueuedEvent>>(QUEUE, {});
  }
  async put(e: QueuedEvent) {
    const m = this.all_();
    m[e.clientEventId] = e;
    store.write(QUEUE, m);
  }
  async get(id: string) {
    return this.all_()[id] ?? null;
  }
  async all() {
    return Object.values(this.all_()).sort((a, b) => a.deviceRecordedAt.localeCompare(b.deviceRecordedAt));
  }
  async delete(id: string) {
    const m = this.all_();
    delete m[id];
    store.write(QUEUE, m);
  }
}

export class MemoryJsonCache implements JsonCache {
  private m = new Map<string, { value: unknown; savedAt: number }>();
  async get<T>(key: string) {
    return (this.m.get(key) as { value: T; savedAt: number } | undefined) ?? null;
  }
  async set(key: string, value: unknown) {
    this.m.set(key, { value, savedAt: Date.now() });
  }
  async clear() {
    this.m.clear();
  }
}

class WebJsonCache implements JsonCache {
  async get<T>(key: string) {
    return (store.read<Record<string, { value: T; savedAt: number }>>(CACHE, {})[key] ?? null);
  }
  async set(key: string, value: unknown) {
    const m = store.read<Record<string, unknown>>(CACHE, {});
    m[key] = { value, savedAt: Date.now() };
    store.write(CACHE, m);
  }
  async clear() {
    store.write(CACHE, {});
  }
}

export async function openLocalDb(): Promise<LocalDb> {
  return { queueStorage: new WebQueueStorage(), cache: new WebJsonCache() };
}
