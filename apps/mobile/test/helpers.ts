import { type AttendanceState, transition } from '@samay/core';
import { ApiError, NetworkError } from '../src/api/client';
import type { AttendanceEventBody, SyncRequest, SyncResponse, SyncResultItem } from '../src/api/types';
import type { SyncTransport } from '../src/offline/sync';

let n = 0;
export function uuid(): string {
  n++;
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

export function body(type: AttendanceEventBody['type'], extra: Partial<AttendanceEventBody> = {}): AttendanceEventBody {
  return { clientEventId: uuid(), type, method: 'gps', location: { lat: 27.7, lng: 85.3, accuracyM: 12, capturedAt: '2026-12-01T04:15:00.000Z' }, ...extra };
}

export class FakeClock {
  constructor(public t = Date.parse('2026-12-01T04:15:00Z')) {}
  now = () => this.t;
  advance(ms: number) {
    this.t += ms;
  }
}

/**
 * A fake SAMAY sync endpoint: idempotent by clientEventId, sorts each batch by deviceRecordedAt like the real
 * server, runs the core state machine per org, and can be told to reject codes or fail at the network level.
 */
export class FakeServer implements SyncTransport {
  stored = new Map<string, { orgId: string; type: string; deviceRecordedAt: string }>();
  state = new Map<string, AttendanceState>();
  calls: Array<{ orgId: string; req: SyncRequest }> = [];
  rejectCodes = new Map<string, string>();
  /** Fail the next N calls with this error. */
  failNext: Array<Error> = [];
  /** Store events but never answer (simulates the app being killed between send and ack). */
  hangAfterCommit = false;
  /** Drop these clientEventIds from the results (server bug / truncated response). */
  omitResults = new Set<string>();

  async sync(orgId: string, req: SyncRequest): Promise<SyncResponse> {
    this.calls.push({ orgId, req: JSON.parse(JSON.stringify(req)) });
    const fail = this.failNext.shift();
    if (fail) throw fail;
    const sorted = [...req.events].sort((a, b) => Date.parse(a.deviceRecordedAt) - Date.parse(b.deviceRecordedAt));
    const results: SyncResultItem[] = [];
    for (const ev of sorted) {
      if (this.stored.has(ev.clientEventId)) {
        results.push({ clientEventId: ev.clientEventId, status: 'duplicate', verificationStatus: 'pending_review' });
        continue;
      }
      const forced = this.rejectCodes.get(ev.clientEventId);
      if (forced) {
        results.push({ clientEventId: ev.clientEventId, status: 'rejected', code: forced, message: `rejected: ${forced}` });
        continue;
      }
      const t = transition(this.state.get(orgId) ?? 'off', ev.type);
      if (!t.ok) {
        results.push({ clientEventId: ev.clientEventId, status: 'rejected', code: t.error, message: t.error });
        continue;
      }
      this.state.set(orgId, t.next);
      this.stored.set(ev.clientEventId, { orgId, type: ev.type, deviceRecordedAt: ev.deviceRecordedAt });
      results.push({
        clientEventId: ev.clientEventId,
        status: 'accepted',
        verificationStatus: 'pending_review',
        occurredAt: ev.deviceRecordedAt,
        eventId: `srv-${ev.clientEventId}`,
      });
    }
    if (this.hangAfterCommit) return new Promise<SyncResponse>(() => {});
    return { results: results.filter((r) => !this.omitResults.has(r.clientEventId)) };
  }
}

export const networkError = () => new NetworkError('Network request failed', 'unreachable');
export const httpError = (status: number, code: string) => new ApiError(status, code, code);
