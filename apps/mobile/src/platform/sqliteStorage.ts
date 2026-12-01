/**
 * Local encrypted database (expo-sqlite): the offline attendance queue (QueueStorage) and a small JSON cache
 * (last known "today" screen per user/org, so the app is useful offline).
 *
 * Encryption at rest: the app is built with SQLCipher (`expo-sqlite` plugin `useSQLCipher: true`) and the database
 * is keyed with a random 256-bit key held in SecureStore. In environments without SQLCipher (e.g. Expo Go) the
 * PRAGMA is a no-op and the file is protected by the OS app sandbox only — see README.
 * The session token is never written here.
 */
import * as SQLite from 'expo-sqlite';
import type { QueueStorage, QueuedEvent } from '../offline/queue';
import { secure } from './secure';

const DB_NAME = 'samay-offline.db';

interface Row {
  data: string;
}

export interface JsonCache {
  get<T>(key: string): Promise<{ value: T; savedAt: number } | null>;
  set(key: string, value: unknown): Promise<void>;
  clear(): Promise<void>;
}

export class SqliteQueueStorage implements QueueStorage {
  constructor(private readonly db: SQLite.SQLiteDatabase) {}

  async put(e: QueuedEvent): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO attendance_queue (client_event_id, user_id, org_id, status, device_recorded_at, data, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(client_event_id) DO UPDATE SET status = excluded.status, data = excluded.data, updated_at = excluded.updated_at`,
      [e.clientEventId, e.userId, e.orgId, e.status, e.deviceRecordedAt, JSON.stringify(e), e.updatedAt],
    );
  }

  async get(id: string): Promise<QueuedEvent | null> {
    const r = await this.db.getFirstAsync<Row>('SELECT data FROM attendance_queue WHERE client_event_id = ?', [id]);
    return r ? (JSON.parse(r.data) as QueuedEvent) : null;
  }

  async all(): Promise<QueuedEvent[]> {
    const rows = await this.db.getAllAsync<Row>('SELECT data FROM attendance_queue ORDER BY device_recorded_at');
    return rows.map((r) => JSON.parse(r.data) as QueuedEvent);
  }

  async delete(id: string): Promise<void> {
    await this.db.runAsync('DELETE FROM attendance_queue WHERE client_event_id = ?', [id]);
  }
}

class SqliteJsonCache implements JsonCache {
  constructor(private readonly db: SQLite.SQLiteDatabase) {}
  async get<T>(key: string) {
    const r = await this.db.getFirstAsync<{ data: string; saved_at: number }>('SELECT data, saved_at FROM json_cache WHERE key = ?', [key]);
    return r ? { value: JSON.parse(r.data) as T, savedAt: r.saved_at } : null;
  }
  async set(key: string, value: unknown) {
    await this.db.runAsync(
      'INSERT INTO json_cache (key, data, saved_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET data = excluded.data, saved_at = excluded.saved_at',
      [key, JSON.stringify(value), Date.now()],
    );
  }
  async clear() {
    await this.db.runAsync('DELETE FROM json_cache');
  }
}

export interface LocalDb {
  queueStorage: QueueStorage;
  cache: JsonCache;
}

export async function openLocalDb(): Promise<LocalDb> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  const key = await secure.databaseKey();
  // Must be the first statement on the connection. Hex key → SQLCipher raw-key syntax.
  await db.execAsync(`PRAGMA key = "x'${key}'";`);
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS attendance_queue (
      client_event_id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      org_id TEXT NOT NULL,
      status TEXT NOT NULL,
      device_recorded_at TEXT NOT NULL,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS attendance_queue_user ON attendance_queue (user_id, status);
    CREATE TABLE IF NOT EXISTS json_cache (key TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL, saved_at INTEGER NOT NULL);
  `);
  return { queueStorage: new SqliteQueueStorage(db), cache: new SqliteJsonCache(db) };
}

/** In-memory fallback used only if the database cannot be opened (logged; offline records then do not survive restarts). */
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
