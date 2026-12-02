/**
 * Sync manager — PURE TypeScript. Flushes the offline queue through `POST /v1/attendance/sync`.
 *
 * Guarantees:
 *  - Single flight: concurrent flush() calls share one run, so a NetInfo event and an AppState event arriving
 *    together cannot submit the same events twice in parallel.
 *  - Idempotent: events keep their clientEventId forever; the server dedupes, a `duplicate` result is success.
 *  - Ordered: per organization, events are sent in device-recorded order (the server also sorts each batch).
 *    All pending events of an org go together, so a check-out is never sent ahead of its check-in.
 *  - Crash-safe: events are marked `sending` before the request; on restart `recoverInterrupted()` resets them.
 *  - Per-event results: accepted/duplicate → synced (server verification status kept), rejected → rejected with
 *    the server's code/message (UI suggests an attendance correction). Missing results are retried.
 *  - Transient failures (network, timeout, 5xx, 429) back off exponentially. 401 stops the run without
 *    consuming attempts (the user must sign in again). A 400 on a multi-event batch is split into single-event
 *    requests so one malformed event cannot block the others.
 */
import { ApiError, NetworkError } from '../api/client';
import type { SyncRequest, SyncResponse } from '../api/types';
import { type BackoffPolicy, DEFAULT_BACKOFF, type OfflineQueue, type QueuedEvent, byRecordedOrder } from './queue';

export interface SyncTransport {
  sync(orgId: string, req: SyncRequest): Promise<SyncResponse>;
}

export interface SyncManagerOptions {
  queue: OfflineQueue;
  transport: SyncTransport;
  /** Device clock in epoch ms. */
  now?: () => number;
  /** Return false to skip the run entirely (e.g. NetInfo says offline). */
  isOnline?: () => boolean | Promise<boolean>;
  backoff?: BackoffPolicy;
  random?: () => number;
  /** Max events per request (server limit is 100). */
  batchSize?: number;
}

export interface FlushReport {
  skipped?: 'offline' | 'nothing_due';
  requests: number;
  accepted: number;
  duplicates: number;
  rejected: number;
  retried: number;
  authFailed: boolean;
  networkFailed: boolean;
}

const emptyReport = (): FlushReport => ({ requests: 0, accepted: 0, duplicates: 0, rejected: 0, retried: 0, authFailed: false, networkFailed: false });

export class SyncManager {
  private running: Promise<FlushReport> | null = null;
  private readonly now: () => number;
  private readonly batchSize: number;

  constructor(private readonly o: SyncManagerOptions) {
    this.now = o.now ?? (() => Date.now());
    this.batchSize = Math.min(100, Math.max(1, o.batchSize ?? 100));
  }

  /** True while a flush is in progress. */
  get busy(): boolean {
    return this.running !== null;
  }

  /**
   * Flush due events for `userId`. With `force`, backoff timers are ignored (connectivity just came back,
   * the app came to the foreground, or the user tapped "Sync now").
   */
  flush(userId: string, opts: { force?: boolean } = {}): Promise<FlushReport> {
    if (this.running) return this.running;
    this.running = this.run(userId, !!opts.force).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(userId: string, force: boolean): Promise<FlushReport> {
    const report = emptyReport();
    if (this.o.isOnline && !(await this.o.isOnline())) return { ...report, skipped: 'offline' };

    const pending = await this.o.queue.list({ userId, statuses: ['pending'] });
    const byOrg = new Map<string, QueuedEvent[]>();
    for (const e of pending) {
      const list = byOrg.get(e.orgId) ?? [];
      list.push(e);
      byOrg.set(e.orgId, list);
    }
    const now = this.now();
    const dueOrgs = [...byOrg.entries()].filter(([, evs]) => force || evs.some((e) => e.nextAttemptAt <= now));
    if (dueOrgs.length === 0) return { ...report, skipped: 'nothing_due' };

    for (const [orgId, events] of dueOrgs) {
      events.sort(byRecordedOrder);
      for (let i = 0; i < events.length; i += this.batchSize) {
        const stop = await this.sendBatch(orgId, events.slice(i, i + this.batchSize), report);
        if (stop) return report;
      }
    }
    return report;
  }

  /** Returns true when the whole run must stop (offline or unauthorized). */
  private async sendBatch(orgId: string, batch: QueuedEvent[], report: FlushReport): Promise<boolean> {
    const ids = batch.map((e) => e.clientEventId);
    const retry = (msg: string) => this.o.queue.markRetry(ids, msg, { policy: this.o.backoff ?? DEFAULT_BACKOFF, random: this.o.random });
    await this.o.queue.markSending(ids);
    report.requests++;
    let res: SyncResponse;
    try {
      res = await this.o.transport.sync(orgId, {
        deviceSentAt: new Date(this.now()).toISOString(),
        events: batch.map((e) => ({ ...e.body, deviceRecordedAt: e.deviceRecordedAt })),
      });
    } catch (err) {
      if (err instanceof NetworkError) {
        await retry(`network:${err.reason}`);
        report.retried += batch.length;
        report.networkFailed = true;
        return true;
      }
      if (err instanceof ApiError) {
        if (err.status === 401) {
          await this.o.queue.markRetry(ids, 'unauthorized', { countAttempt: false });
          report.authFailed = true;
          return true;
        }
        if (err.status === 400 && batch.length > 1) {
          // Isolate the malformed event(s): resend one by one, still in order.
          await this.o.queue.markRetry(ids, 'split', { countAttempt: false });
          for (const e of batch) {
            const fresh = await this.o.queue.get(e.clientEventId);
            if (!fresh || fresh.status !== 'pending') continue;
            const stop = await this.sendBatch(orgId, [fresh], report);
            if (stop) return true;
          }
          return false;
        }
        if (err.status === 400 || err.status === 403 || err.status === 404 || err.status === 422) {
          // A permanent client-side problem with this single event (or this org no longer accepts it).
          for (const id of ids) await this.o.queue.markRejected(id, err.code, err.message);
          report.rejected += batch.length;
          return false;
        }
        await retry(`http:${err.status}:${err.code}`);
        report.retried += batch.length;
        return false;
      }
      await retry(err instanceof Error ? err.message : 'unknown');
      report.retried += batch.length;
      return false;
    }

    const results = new Map((res?.results ?? []).map((r) => [r.clientEventId, r]));
    const missing: string[] = [];
    for (const id of ids) {
      const r = results.get(id);
      if (!r) {
        missing.push(id);
        continue;
      }
      if (r.status === 'accepted' || r.status === 'duplicate') {
        await this.o.queue.markSynced(id, { status: r.status, verificationStatus: r.verificationStatus, occurredAt: r.occurredAt, eventId: r.eventId });
        if (r.status === 'accepted') report.accepted++;
        else report.duplicates++;
      } else {
        await this.o.queue.markRejected(id, r.code ?? 'rejected', r.message ?? '');
        report.rejected++;
      }
    }
    if (missing.length) {
      await this.o.queue.markRetry(missing, 'no_result', { policy: this.o.backoff ?? DEFAULT_BACKOFF, random: this.o.random });
      report.retried += missing.length;
    }
    return false;
  }
}
