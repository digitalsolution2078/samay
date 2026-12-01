import { describe, expect, it } from 'vitest';
import { MemoryQueueStorage, OfflineQueue, backoffDelay, displayStatus, DEFAULT_BACKOFF } from '../src/offline/queue';
import { SyncManager } from '../src/offline/sync';
import { FakeClock, FakeServer, body, httpError, networkError } from './helpers';

const USER = 'user-1';
const ORG = 'org-1';
const iso = (t: number) => new Date(t).toISOString();

function setup(opts: { online?: boolean; batchSize?: number } = {}) {
  const clock = new FakeClock();
  const storage = new MemoryQueueStorage();
  const queue = new OfflineQueue(storage, clock.now);
  const server = new FakeServer();
  let online = opts.online ?? true;
  const manager = new SyncManager({ queue, transport: server, now: clock.now, isOnline: () => online, random: () => 0, batchSize: opts.batchSize });
  return { clock, storage, queue, server, manager, setOnline: (v: boolean) => (online = v) };
}

describe('offline queue', () => {
  it('enqueue is idempotent by clientEventId and never shows queued events as verified', async () => {
    const { queue, clock } = setup();
    const b = body('check_in');
    const a1 = await queue.enqueue({ orgId: ORG, userId: USER, body: b, deviceRecordedAt: iso(clock.now()) });
    const a2 = await queue.enqueue({ orgId: ORG, userId: USER, body: { ...b, note: 'changed' }, deviceRecordedAt: iso(clock.now() + 1000) });
    expect(a2).toEqual(a1);
    const all = await queue.list();
    expect(all).toHaveLength(1);
    expect(all[0]!.body.note).toBeUndefined();
    expect(displayStatus(all[0]!)).toBe('pending_sync');
  });

  it('backoff grows exponentially and is capped', () => {
    const p = { baseMs: 1000, maxMs: 10_000, jitter: 0 };
    expect([1, 2, 3, 4, 5, 6].map((a) => backoffDelay(a, p))).toEqual([1000, 2000, 4000, 8000, 10_000, 10_000]);
    expect(backoffDelay(1, { ...p, jitter: 0.5 }, () => 1)).toBe(1500);
    expect(backoffDelay(30, DEFAULT_BACKOFF, () => 0)).toBe(DEFAULT_BACKOFF.maxMs);
  });

  it('dismiss only removes rejected or synced rows; prune removes old synced rows', async () => {
    const { queue, clock, manager } = setup();
    const b = body('check_in');
    await queue.enqueue({ orgId: ORG, userId: USER, body: b, deviceRecordedAt: iso(clock.now()) });
    expect(await queue.dismiss(b.clientEventId)).toBe(false);
    await manager.flush(USER);
    clock.advance(8 * 86_400_000);
    expect(await queue.prune(7 * 86_400_000)).toBe(1);
    expect(await queue.list()).toHaveLength(0);
  });
});

describe('sync manager', () => {
  it('flushes in device-recorded order, keeps server verification status, never marks verified locally', async () => {
    const { queue, server, manager, clock } = setup();
    const cin = body('check_in');
    const cout = body('check_out');
    // Enqueued out of order: check-out row inserted first but recorded later.
    await queue.enqueue({ orgId: ORG, userId: USER, body: cout, deviceRecordedAt: iso(clock.now() + 8 * 3_600_000) });
    await queue.enqueue({ orgId: ORG, userId: USER, body: cin, deviceRecordedAt: iso(clock.now()) });
    const r = await manager.flush(USER);
    expect(r).toMatchObject({ requests: 1, accepted: 2, rejected: 0, retried: 0 });
    expect(server.calls[0]!.req.events.map((e) => e.clientEventId)).toEqual([cin.clientEventId, cout.clientEventId]);
    expect(server.calls[0]!.req.events[0]!.deviceRecordedAt).toBe(iso(clock.now()));
    expect(server.calls[0]!.req.deviceSentAt).toBe(iso(clock.now()));
    const rows = await queue.list();
    expect(rows.map((x) => x.status)).toEqual(['synced', 'synced']);
    expect(rows.map(displayStatus)).toEqual(['pending_review', 'pending_review']);
  });

  it('duplicates (already on the server) are marked synced without re-recording', async () => {
    const { queue, server, manager, clock } = setup();
    const cin = body('check_in');
    server.stored.set(cin.clientEventId, { orgId: ORG, type: 'check_in', deviceRecordedAt: iso(clock.now()) });
    await queue.enqueue({ orgId: ORG, userId: USER, body: cin, deviceRecordedAt: iso(clock.now()) });
    const r = await manager.flush(USER);
    expect(r).toMatchObject({ duplicates: 1, accepted: 0 });
    expect((await queue.get(cin.clientEventId))!.status).toBe('synced');
    expect(server.stored.size).toBe(1);
  });

  it('handles partial failure: accepted, rejected with reason, and missing results retried', async () => {
    const { queue, server, manager, clock } = setup();
    const a = body('check_in');
    const b = body('break_start');
    const c = body('check_out');
    server.rejectCodes.set(b.clientEventId, 'offline_too_old');
    await queue.enqueue({ orgId: ORG, userId: USER, body: a, deviceRecordedAt: iso(clock.now()) });
    await queue.enqueue({ orgId: ORG, userId: USER, body: b, deviceRecordedAt: iso(clock.now() + 60_000) });
    await queue.enqueue({ orgId: ORG, userId: USER, body: c, deviceRecordedAt: iso(clock.now() + 120_000) });
    server.omitResults.add(c.clientEventId);
    const r = await manager.flush(USER);
    expect(r).toMatchObject({ accepted: 1, rejected: 1, retried: 1 });
    const rb = (await queue.get(b.clientEventId))!;
    expect(rb).toMatchObject({ status: 'rejected', rejectCode: 'offline_too_old' });
    expect(displayStatus(rb)).toBe('rejected');
    const rc = (await queue.get(c.clientEventId))!;
    expect(rc.status).toBe('pending');
    expect(rc.attempts).toBe(1);
    // Retry: the server already stored c (it only dropped the result) → duplicate → synced.
    server.omitResults.clear();
    clock.advance(10 * 60_000);
    const r2 = await manager.flush(USER);
    expect(r2.requests).toBe(1);
    expect(server.calls[1]!.req.events.map((e) => e.clientEventId)).toEqual([c.clientEventId]);
    expect((await queue.get(c.clientEventId))!.status).toBe('synced');
  });

  it('network failure keeps events pending with backoff; nothing is sent before the backoff unless forced', async () => {
    const { queue, server, manager, clock } = setup();
    const a = body('check_in');
    await queue.enqueue({ orgId: ORG, userId: USER, body: a, deviceRecordedAt: iso(clock.now()) });
    server.failNext.push(networkError());
    const r = await manager.flush(USER);
    expect(r).toMatchObject({ networkFailed: true, retried: 1 });
    const row = (await queue.get(a.clientEventId))!;
    expect(row).toMatchObject({ status: 'pending', attempts: 1, lastError: 'network:unreachable' });
    expect(row.nextAttemptAt).toBe(clock.now() + DEFAULT_BACKOFF.baseMs);

    const early = await manager.flush(USER);
    expect(early.skipped).toBe('nothing_due');
    expect(server.calls).toHaveLength(1);

    const forced = await manager.flush(USER, { force: true });
    expect(forced.accepted).toBe(1);
    expect(server.calls).toHaveLength(2);
  });

  it('does nothing while offline', async () => {
    const { queue, server, manager, clock, setOnline } = setup({ online: false });
    await queue.enqueue({ orgId: ORG, userId: USER, body: body('check_in'), deviceRecordedAt: iso(clock.now()) });
    expect((await manager.flush(USER, { force: true })).skipped).toBe('offline');
    expect(server.calls).toHaveLength(0);
    setOnline(true);
    expect((await manager.flush(USER)).accepted).toBe(1);
  });

  it('crash between send and ack: resent after restart with the same clientEventId, stored exactly once', async () => {
    const { storage, server, clock } = setup();
    const queue1 = new OfflineQueue(storage, clock.now);
    const m1 = new SyncManager({ queue: queue1, transport: server, now: clock.now, random: () => 0 });
    const a = body('check_in');
    await queue1.enqueue({ orgId: ORG, userId: USER, body: a, deviceRecordedAt: iso(clock.now()) });
    server.hangAfterCommit = true;
    void m1.flush(USER); // never resolves: the "app" is killed here
    await new Promise((r) => setTimeout(r, 10));
    expect((await storage.get(a.clientEventId))!.status).toBe('sending');
    expect(server.stored.size).toBe(1);

    // App restarts with the same persistent storage.
    server.hangAfterCommit = false;
    const queue2 = new OfflineQueue(storage, clock.now);
    const m2 = new SyncManager({ queue: queue2, transport: server, now: clock.now, random: () => 0 });
    expect(await queue2.recoverInterrupted()).toBe(1);
    const r = await m2.flush(USER);
    expect(r).toMatchObject({ duplicates: 1, accepted: 0 });
    expect((await queue2.get(a.clientEventId))!.status).toBe('synced');
    expect(server.stored.size).toBe(1);
  });

  it('concurrent flush calls share one run (no double submission)', async () => {
    const { queue, server, manager, clock } = setup();
    await queue.enqueue({ orgId: ORG, userId: USER, body: body('check_in'), deviceRecordedAt: iso(clock.now()) });
    const [r1, r2, r3] = await Promise.all([manager.flush(USER), manager.flush(USER), manager.flush(USER, { force: true })]);
    expect(server.calls).toHaveLength(1);
    expect(r1).toBe(r2);
    expect(r2).toBe(r3);
  });

  it('sends a backed-off event together with newer ones so the order is preserved', async () => {
    const { queue, server, manager, clock } = setup();
    const cin = body('check_in');
    await queue.enqueue({ orgId: ORG, userId: USER, body: cin, deviceRecordedAt: iso(clock.now()) });
    server.failNext.push(networkError());
    await manager.flush(USER);
    clock.advance(1000); // still inside the backoff window for cin
    const cout = body('check_out');
    await queue.enqueue({ orgId: ORG, userId: USER, body: cout, deviceRecordedAt: iso(clock.now()) });
    const r = await manager.flush(USER);
    expect(r.accepted).toBe(2);
    expect(server.calls[1]!.req.events.map((e) => e.clientEventId)).toEqual([cin.clientEventId, cout.clientEventId]);
  });

  it('groups by organization (one request per org) and only syncs the signed-in user', async () => {
    const { queue, server, manager, clock } = setup();
    await queue.enqueue({ orgId: 'org-a', userId: USER, body: body('check_in'), deviceRecordedAt: iso(clock.now()) });
    await queue.enqueue({ orgId: 'org-b', userId: USER, body: body('check_in'), deviceRecordedAt: iso(clock.now() + 1) });
    await queue.enqueue({ orgId: 'org-a', userId: 'someone-else', body: body('check_in'), deviceRecordedAt: iso(clock.now() + 2) });
    const r = await manager.flush(USER);
    expect(r.requests).toBe(2);
    expect(server.calls.map((c) => c.orgId).sort()).toEqual(['org-a', 'org-b']);
    expect((await queue.list({ userId: 'someone-else' }))[0]!.status).toBe('pending');
  });

  it('401 stops without consuming attempts; 5xx backs off; batch 400 is split per event', async () => {
    const { queue, server, manager, clock } = setup();
    const a = body('check_in');
    const b = body('check_out');
    await queue.enqueue({ orgId: ORG, userId: USER, body: a, deviceRecordedAt: iso(clock.now()) });
    await queue.enqueue({ orgId: ORG, userId: USER, body: b, deviceRecordedAt: iso(clock.now() + 1000) });

    server.failNext.push(httpError(401, 'unauthorized'));
    const r401 = await manager.flush(USER);
    expect(r401.authFailed).toBe(true);
    expect((await queue.get(a.clientEventId))!).toMatchObject({ status: 'pending', attempts: 0 });

    server.failNext.push(httpError(503, 'unavailable'));
    const r503 = await manager.flush(USER, { force: true });
    expect(r503.retried).toBe(2);
    expect((await queue.get(a.clientEventId))!.attempts).toBe(1);

    // Batch-level 400, then the first single succeeds and the second single is malformed.
    server.failNext.push(httpError(400, 'validation'));
    const origSync = server.sync.bind(server);
    let single = 0;
    server.sync = async (orgId, req) => {
      if (req.events.length === 1) {
        single++;
        if (single === 2) throw httpError(400, 'validation');
      }
      return origSync(orgId, req);
    };
    const r400 = await manager.flush(USER, { force: true });
    expect(r400).toMatchObject({ accepted: 1, rejected: 1 });
    expect((await queue.get(a.clientEventId))!.status).toBe('synced');
    expect((await queue.get(b.clientEventId))!).toMatchObject({ status: 'rejected', rejectCode: 'validation' });
  });

  it('state-machine rejections from the server are surfaced per event', async () => {
    const { queue, manager, clock } = setup();
    const out = body('check_out');
    await queue.enqueue({ orgId: ORG, userId: USER, body: out, deviceRecordedAt: iso(clock.now()) });
    const r = await manager.flush(USER);
    expect(r.rejected).toBe(1);
    expect((await queue.get(out.clientEventId))!).toMatchObject({ status: 'rejected', rejectCode: 'not_checked_in' });
  });

  it('respects the batch size limit, preserving order across batches', async () => {
    const { queue, server, manager, clock } = setup({ batchSize: 2 });
    const types = ['check_in', 'break_start', 'break_end', 'check_out'] as const;
    const bodies = types.map((t) => body(t));
    for (let i = 0; i < bodies.length; i++) {
      await queue.enqueue({ orgId: ORG, userId: USER, body: bodies[i]!, deviceRecordedAt: iso(clock.now() + i * 60_000) });
    }
    const r = await manager.flush(USER);
    expect(r).toMatchObject({ requests: 2, accepted: 4 });
    expect(server.calls.flatMap((c) => c.req.events.map((e) => e.type))).toEqual([...types]);
  });
});
