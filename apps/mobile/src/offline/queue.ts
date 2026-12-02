/**
 * Offline attendance queue — PURE TypeScript (no React Native / Expo imports).
 *
 * Persistence is injected through `QueueStorage`; the app uses an encrypted expo-sqlite implementation
 * (src/offline/sqliteStorage.ts), tests use an in-memory map. The session token is NEVER stored here.
 *
 * Lifecycle of a queued event:
 *
 *   pending ──(flush picks it up)──▶ sending ──(server: accepted|duplicate)──▶ synced
 *      ▲                               │  └────(server: rejected)────────────────▶ rejected
 *      └──(network error / 5xx / crash)┘
 *
 * A queued event is never presented as verified: until the server answers it is "Pending sync", and after
 * syncing it shows whatever verification status the server assigned (offline events usually go to review).
 */
import type { VerificationStatus } from '@samay/core';
import type { AttendanceEventBody } from '../api/types';

export type QueuedStatus = 'pending' | 'sending' | 'synced' | 'rejected';

export interface QueuedEvent {
  clientEventId: string;
  orgId: string;
  /** Owner of the event: another user signing in on the same phone never syncs (or sees) it. */
  userId: string;
  body: AttendanceEventBody;
  /** ISO timestamp, device clock, of the moment the employee tapped. */
  deviceRecordedAt: string;
  status: QueuedStatus;
  attempts: number;
  /** Epoch ms (device clock) before which an automatic retry is not attempted. 0 = as soon as possible. */
  nextAttemptAt: number;
  createdAt: number;
  updatedAt: number;
  lastError?: string;
  /** Server outcome once synced. */
  serverStatus?: 'accepted' | 'duplicate';
  serverVerificationStatus?: VerificationStatus;
  serverOccurredAt?: string;
  serverEventId?: string;
  /** Server rejection (validation / policy), shown to the employee with correction guidance. */
  rejectCode?: string;
  rejectMessage?: string;
}

export interface QueueStorage {
  /** Insert or replace by clientEventId. */
  put(e: QueuedEvent): Promise<void>;
  get(clientEventId: string): Promise<QueuedEvent | null>;
  all(): Promise<QueuedEvent[]>;
  delete(clientEventId: string): Promise<void>;
}

export interface BackoffPolicy {
  baseMs: number;
  maxMs: number;
  /** 0..1 fraction of random jitter added on top. */
  jitter: number;
}

export const DEFAULT_BACKOFF: BackoffPolicy = { baseMs: 5_000, maxMs: 15 * 60_000, jitter: 0.2 };

/** Exponential backoff: base·2^(attempt−1), capped, plus up to `jitter` × delay of randomness. */
export function backoffDelay(attempt: number, policy: BackoffPolicy = DEFAULT_BACKOFF, random: () => number = Math.random): number {
  const exp = policy.baseMs * 2 ** Math.max(0, attempt - 1);
  const capped = Math.min(policy.maxMs, exp);
  return Math.round(capped + capped * policy.jitter * random());
}

export function byRecordedOrder(a: QueuedEvent, b: QueuedEvent): number {
  return Date.parse(a.deviceRecordedAt) - Date.parse(b.deviceRecordedAt) || a.createdAt - b.createdAt || a.clientEventId.localeCompare(b.clientEventId);
}

/** In-memory storage (tests, and a fallback if SQLite cannot be opened). Deep-copies to mimic a real store. */
export class MemoryQueueStorage implements QueueStorage {
  readonly rows = new Map<string, string>();
  async put(e: QueuedEvent) {
    this.rows.set(e.clientEventId, JSON.stringify(e));
  }
  async get(id: string) {
    const r = this.rows.get(id);
    return r ? (JSON.parse(r) as QueuedEvent) : null;
  }
  async all() {
    return [...this.rows.values()].map((r) => JSON.parse(r) as QueuedEvent);
  }
  async delete(id: string) {
    this.rows.delete(id);
  }
}

export interface EnqueueInput {
  orgId: string;
  userId: string;
  body: AttendanceEventBody;
  deviceRecordedAt: string;
}

export class OfflineQueue {
  private listeners = new Set<() => void>();

  constructor(
    private readonly storage: QueueStorage,
    private readonly now: () => number = () => Date.now(),
  ) {}

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    for (const l of this.listeners) l();
  }

  /** Idempotent by clientEventId: enqueuing the same event twice keeps the first copy. */
  async enqueue(input: EnqueueInput): Promise<QueuedEvent> {
    const existing = await this.storage.get(input.body.clientEventId);
    if (existing) return existing;
    const t = this.now();
    const item: QueuedEvent = {
      clientEventId: input.body.clientEventId,
      orgId: input.orgId,
      userId: input.userId,
      body: input.body,
      deviceRecordedAt: input.deviceRecordedAt,
      status: 'pending',
      attempts: 0,
      nextAttemptAt: 0,
      createdAt: t,
      updatedAt: t,
    };
    await this.storage.put(item);
    this.emit();
    return item;
  }

  async list(filter: { userId?: string; orgId?: string; statuses?: QueuedStatus[] } = {}): Promise<QueuedEvent[]> {
    const rows = await this.storage.all();
    return rows
      .filter((r) => (filter.userId ? r.userId === filter.userId : true))
      .filter((r) => (filter.orgId ? r.orgId === filter.orgId : true))
      .filter((r) => (filter.statuses ? filter.statuses.includes(r.status) : true))
      .sort(byRecordedOrder);
  }

  async get(id: string) {
    return this.storage.get(id);
  }

  private async patch(id: string, p: Partial<QueuedEvent>): Promise<QueuedEvent | null> {
    const cur = await this.storage.get(id);
    if (!cur) return null;
    const next = { ...cur, ...p, updatedAt: this.now() };
    await this.storage.put(next);
    return next;
  }

  async markSending(ids: string[]) {
    for (const id of ids) await this.patch(id, { status: 'sending' });
    this.emit();
  }

  async markSynced(id: string, r: { status: 'accepted' | 'duplicate'; verificationStatus?: VerificationStatus; occurredAt?: string; eventId?: string }) {
    await this.patch(id, {
      status: 'synced',
      serverStatus: r.status,
      serverVerificationStatus: r.verificationStatus,
      serverOccurredAt: r.occurredAt,
      serverEventId: r.eventId,
      lastError: undefined,
    });
    this.emit();
  }

  async markRejected(id: string, code: string, message: string) {
    await this.patch(id, { status: 'rejected', rejectCode: code, rejectMessage: message });
    this.emit();
  }

  /** Put events back to pending after a transient failure, with exponential backoff. */
  async markRetry(ids: string[], error: string, opts: { countAttempt?: boolean; policy?: BackoffPolicy; random?: () => number } = {}) {
    for (const id of ids) {
      const cur = await this.storage.get(id);
      if (!cur) continue;
      const attempts = opts.countAttempt === false ? cur.attempts : cur.attempts + 1;
      await this.patch(id, {
        status: 'pending',
        attempts,
        lastError: error,
        nextAttemptAt: opts.countAttempt === false ? cur.nextAttemptAt : this.now() + backoffDelay(attempts, opts.policy, opts.random),
      });
    }
    this.emit();
  }

  /**
   * Called once at start-up. Anything left in `sending` means the app died between sending and receiving the
   * acknowledgement; the server may or may not have stored it. Resetting it to pending is safe because the
   * resend carries the same clientEventId and the server answers `duplicate` if it already has it.
   */
  async recoverInterrupted(): Promise<number> {
    const rows = await this.storage.all();
    let n = 0;
    for (const r of rows) {
      if (r.status === 'sending') {
        await this.patch(r.clientEventId, { status: 'pending', nextAttemptAt: 0 });
        n++;
      }
    }
    if (n) this.emit();
    return n;
  }

  /** The employee acknowledged a rejected event (e.g. after filing a correction), or a synced one is no longer needed. */
  async dismiss(id: string): Promise<boolean> {
    const cur = await this.storage.get(id);
    if (!cur || (cur.status !== 'rejected' && cur.status !== 'synced')) return false;
    await this.storage.delete(id);
    this.emit();
    return true;
  }

  /** Drop synced rows older than `maxAgeMs` (the server is the record of truth once synced). */
  async prune(maxAgeMs: number): Promise<number> {
    const cutoff = this.now() - maxAgeMs;
    let n = 0;
    for (const r of await this.storage.all()) {
      if (r.status === 'synced' && r.updatedAt < cutoff) {
        await this.storage.delete(r.clientEventId);
        n++;
      }
    }
    if (n) this.emit();
    return n;
  }
}

/** Status to display for a queued row. A queued event is never shown as verified before the server says so. */
export function displayStatus(e: QueuedEvent): VerificationStatus {
  if (e.status === 'synced') return e.serverVerificationStatus ?? 'pending_review';
  if (e.status === 'rejected') return 'rejected';
  return 'pending_sync';
}
