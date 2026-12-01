/**
 * Online-or-queue submission of an attendance event — PURE (API + queue injected), unit tested.
 *
 *  - Known offline (NetInfo) → queue immediately (if the policy allows offline attendance).
 *  - Online → POST /v1/attendance/events. If the request fails at the network level (it may or may not have
 *    reached the server), the SAME event (same clientEventId) is queued; the later sync either records it or
 *    gets `duplicate` back. Nothing is ever double-recorded.
 *  - Server errors (422/409/…) are returned for the UI to explain; they are never queued.
 */
import { ApiError, NetworkError } from '../api/client';
import type { AttendanceEventBody, EventResponse } from '../api/types';
import type { OfflineQueue, QueuedEvent } from '../offline/queue';

export type SubmitOutcome =
  | { kind: 'recorded'; response: EventResponse }
  | { kind: 'queued'; item: QueuedEvent; reason: 'offline' | 'network_error' }
  | { kind: 'error'; code: string; message: string; status?: number; details?: unknown };

export interface SubmitDeps {
  postEvent: (body: AttendanceEventBody, orgId: string) => Promise<EventResponse>;
  queue: OfflineQueue;
  now: () => number;
}

export interface SubmitInput {
  body: AttendanceEventBody;
  orgId: string;
  userId: string;
  online: boolean;
  offlineAllowed: boolean;
}

export async function submitAttendance(deps: SubmitDeps, input: SubmitInput): Promise<SubmitOutcome> {
  const recordedAt = new Date(deps.now()).toISOString();
  const enqueue = async (reason: 'offline' | 'network_error'): Promise<SubmitOutcome> => {
    const item = await deps.queue.enqueue({ orgId: input.orgId, userId: input.userId, body: input.body, deviceRecordedAt: recordedAt });
    return { kind: 'queued', item, reason };
  };

  if (!input.online) {
    if (!input.offlineAllowed) return { kind: 'error', code: 'offline_blocked', message: 'Offline attendance is not allowed' };
    return enqueue('offline');
  }
  try {
    const response = await deps.postEvent(input.body, input.orgId);
    return { kind: 'recorded', response };
  } catch (e) {
    if (e instanceof NetworkError) {
      if (!input.offlineAllowed) return { kind: 'error', code: 'network', message: e.message };
      return enqueue('network_error');
    }
    if (e instanceof ApiError) return { kind: 'error', code: e.code, message: e.message, status: e.status, details: e.details };
    return { kind: 'error', code: 'unknown', message: e instanceof Error ? e.message : String(e) };
  }
}
