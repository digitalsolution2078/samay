import { describe, expect, it } from 'vitest';
import { catalogs, dateKeyToBs } from '@samay/core';
import { ApiClient, ApiError, NetworkError, type FetchLike, joinUrl, query } from '../src/api/client';
import type { ServerEvent, VerificationInfo } from '../src/api/types';
import { describeError, KNOWN_ERROR_CODES, recoveryForRejectedSync } from '../src/attendance/errors';
import { submitAttendance } from '../src/attendance/submit';
import { buildTimeline, eventTypeFor, methodFor, planFor, projectState, projectedActions, workedMinutesNow } from '../src/attendance/today';
import { isSupportedMonth, monthGrid, monthOf, monthRange, shiftMonth } from '../src/calendar/grid';
import { extraEn, extraNe } from '../src/i18n/extra';
import { translate } from '../src/i18n';
import { DEFAULT_PREFS, fmtDateKey, fmtDuration, fmtTime, monthTitle, numeralsFor, parseHmInput } from '../src/lib/format';
import { acquireFix, isFresh, previewGeofence, toLocationPayload, type RawFix } from '../src/location/fix';
import { MemoryQueueStorage, OfflineQueue, type QueuedEvent } from '../src/offline/queue';
import { body, FakeClock, httpError, networkError } from './helpers';

// --------------------------------------------------------------------------------------------- location
describe('location fix acquisition', () => {
  const NOW = 1_800_000_000_000;
  const fix = (accuracyM: number | null, ageMs = 0, mocked?: boolean): RawFix => ({ lat: 27.7172, lng: 85.324, accuracyM, timestamp: NOW - ageMs, mocked });

  it('returns the first fix that meets the accuracy policy', async () => {
    const seq = [fix(80), fix(35), fix(10)];
    const r = await acquireFix({ getFix: async () => seq.shift()!, now: () => NOW, maxAccuracyM: 50 });
    expect(r).toMatchObject({ ok: true, attempts: 2, fix: { accuracyM: 35 } });
  });

  it('rejects cached fixes and reports stale when every fix is old', async () => {
    const r = await acquireFix({ getFix: async () => fix(5, 120_000), now: () => NOW, maxAccuracyM: 50, maxAttempts: 2 });
    expect(r).toMatchObject({ ok: false, reason: 'stale', best: null, attempts: 2 });
    expect(isFresh(fix(5, 14_000), NOW)).toBe(true);
    expect(isFresh(fix(5, 16_000), NOW)).toBe(false);
  });

  it('gives up after max attempts with the best weak fix (so the UI can show ±m)', async () => {
    const seq = [fix(300), fix(120), fix(null)];
    const progress: number[] = [];
    const r = await acquireFix({ getFix: async () => seq.shift()!, now: () => NOW, maxAccuracyM: 50, onAttempt: (n) => progress.push(n) });
    expect(r).toMatchObject({ ok: false, reason: 'low_accuracy', best: { accuracyM: 120 } });
    expect(progress).toEqual([1, 2, 3]);
  });

  it('reports errors and supports cancellation', async () => {
    const err = await acquireFix({ getFix: async () => Promise.reject(new Error('E_LOCATION_UNAVAILABLE')), now: () => NOW, maxAccuracyM: 50, maxAttempts: 2 });
    expect(err).toMatchObject({ ok: false, reason: 'error' });
    const cancelled = await acquireFix({ getFix: async () => fix(5), now: () => NOW, maxAccuracyM: 50, isCancelled: () => true });
    expect(cancelled).toMatchObject({ ok: false, reason: 'cancelled' });
  });

  it('builds the wire payload with isMocked and a capturedAt clamped to now', () => {
    const p = toLocationPayload({ ...fix(12.345, 0, true), timestamp: NOW + 5000 }, NOW);
    expect(p).toEqual({ lat: 27.7172, lng: 85.324, accuracyM: 12.3, capturedAt: new Date(NOW).toISOString(), isMocked: true });
    expect(toLocationPayload(fix(8), NOW).isMocked).toBeUndefined();
  });

  it('previews the geofence with the shared core algorithm (inside / uncertain / outside)', () => {
    const office = [{ id: 'g1', name: 'HQ', lat: 27.7172, lng: 85.324, radiusM: 100 }];
    const north = (m: number) => 27.7172 + m / 111_195;
    expect(previewGeofence({ lat: north(30), lng: 85.324, accuracyM: 10, timestamp: NOW }, office).result).toBe('inside');
    expect(previewGeofence({ lat: north(95), lng: 85.324, accuracyM: 20, timestamp: NOW }, office).result).toBe('uncertain');
    const out = previewGeofence({ lat: north(500), lng: 85.324, accuracyM: 10, timestamp: NOW }, office);
    expect(out.result).toBe('outside');
    expect(Math.round(out.nearest!.distanceM)).toBe(500);
    expect(previewGeofence({ lat: 1, lng: 1, accuracyM: 5, timestamp: NOW }, []).result).toBe('no_geofence');
  });
});

// --------------------------------------------------------------------------------------------- API client
describe('API client', () => {
  type Call = { url: string; init?: { method?: string; headers?: Record<string, string>; body?: string } };
  function client(respond: (c: Call) => { status: number; body?: unknown } | Error) {
    const calls: Call[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      const c = { url, init };
      calls.push(c);
      const r = respond(c);
      if (r instanceof Error) throw r;
      return { status: r.status, ok: r.status >= 200 && r.status < 300, text: async () => (r.body === undefined ? '' : JSON.stringify(r.body)) };
    };
    let unauthorized = 0;
    const api = new ApiClient({
      baseUrl: 'https://api.example.test/',
      getToken: () => 'tok',
      getOrgId: () => 'org-1',
      fetchImpl,
      now: () => new Date('2026-12-01T04:15:00Z'),
      appVersion: '0.1.0',
      deviceId: () => 'android:abc',
      onUnauthorized: () => unauthorized++,
    });
    return { api, calls, unauthorized: () => unauthorized };
  }

  it('sends auth, tenant, device-time and idempotency data', async () => {
    const { api, calls } = client(() => ({ status: 201, body: { duplicate: false, state: 'working', allowedActions: [], event: {} } }));
    const b = body('check_in');
    await api.postEvent(b, 'org-9');
    expect(calls[0]!.url).toBe('https://api.example.test/v1/attendance/events');
    expect(calls[0]!.init!.headers).toMatchObject({
      authorization: 'Bearer tok',
      'x-org-id': 'org-9',
      'x-device-time': '2026-12-01T04:15:00.000Z',
      'x-app-version': '0.1.0',
      'x-device-id': 'android:abc',
      'content-type': 'application/json',
    });
    expect(JSON.parse(calls[0]!.init!.body!)).toEqual(b);
  });

  it('does not send the session or org on sign-in, and builds query strings', async () => {
    const { api, calls } = client(() => ({ status: 200, body: {} }));
    await api.login('a@b.np', 'pw');
    expect(calls[0]!.init!.headers!.authorization).toBeUndefined();
    expect(calls[0]!.init!.headers!['x-org-id']).toBeUndefined();
    await api.history('2026-11-16', '2026-12-15');
    expect(calls[1]!.url).toBe('https://api.example.test/v1/attendance/me/history?from=2026-11-16&to=2026-12-15');
    expect(joinUrl('http://x/', 'me')).toBe('http://x/v1/me');
    expect(query({ a: 1, b: undefined, c: 'x y' })).toBe('?a=1&c=x%20y');
  });

  it('maps the error envelope to ApiError and network failures to NetworkError', async () => {
    const { api, unauthorized } = client((c) =>
      c.url.endsWith('/events')
        ? { status: 422, body: { error: { code: 'outside_geofence', message: 'You are 400 m outside', details: { distanceM: 500 } } } }
        : c.url.endsWith('/me')
          ? { status: 401, body: { error: { code: 'unauthorized', message: 'Authentication required' } } }
          : new TypeError('Network request failed'),
    );
    await expect(api.postEvent(body('check_in'))).rejects.toMatchObject({
      name: 'ApiError',
      status: 422,
      code: 'outside_geofence',
      details: { distanceM: 500 },
    });
    await expect(api.me()).rejects.toBeInstanceOf(ApiError);
    expect(unauthorized()).toBe(1);
    await expect(api.today()).rejects.toBeInstanceOf(NetworkError);
  });

  it('falls back to http_<status> when the body is not the error envelope', async () => {
    const { api } = client(() => ({ status: 502 }));
    await expect(api.me()).rejects.toMatchObject({ code: 'http_502', status: 502 });
  });
});

// --------------------------------------------------------------------------------------------- errors
describe('error mapping', () => {
  it('maps every known server code to an existing message key', () => {
    for (const code of KNOWN_ERROR_CODES) {
      const info = describeError(code);
      const key = info.key as string;
      expect(key in catalogs.en || key in extraEn, `${code} → ${key}`).toBe(true);
    }
  });

  it('gives actionable recoveries for integrity errors', () => {
    expect(describeError('outside_geofence').recovery).toBe('retry_location');
    expect(describeError('geofence_uncertain').recovery).toBe('retry_location');
    expect(describeError('location_stale').recovery).toBe('retry_location');
    expect(describeError('qr_expired').recovery).toBe('scan_qr');
    expect(describeError('qr_reused').recovery).toBe('scan_qr');
    expect(describeError('already_checked_in').recovery).toBe('refresh');
    expect(describeError('offline_too_old').recovery).toBe('request_correction');
    expect(describeError('location_permission_denied').recovery).toBe('open_settings');
    expect(describeError('something_new').key).toBe('common.error');
    expect(describeError('location_accuracy_too_low', { accuracyM: 87.6, requiredM: 50 }).vars).toEqual({ meters: 88 });
    expect(recoveryForRejectedSync('location_stale')).toBe('request_correction');
    expect(recoveryForRejectedSync('employee_inactive')).toBe('contact_admin');
  });
});

// --------------------------------------------------------------------------------------------- submit
describe('submitAttendance', () => {
  const setup = () => {
    const clock = new FakeClock();
    const queue = new OfflineQueue(new MemoryQueueStorage(), clock.now);
    return { clock, queue };
  };

  it('posts online and returns the server record', async () => {
    const { clock, queue } = setup();
    const res = { duplicate: false, state: 'working' as const, allowedActions: [], event: {} as ServerEvent };
    const out = await submitAttendance(
      { postEvent: async () => res, queue, now: clock.now },
      { body: body('check_in'), orgId: 'o', userId: 'u', online: true, offlineAllowed: true },
    );
    expect(out).toEqual({ kind: 'recorded', response: res });
    expect(await queue.list()).toHaveLength(0);
  });

  it('queues when offline (if allowed) and when the request fails at the network level, with the same clientEventId', async () => {
    const { clock, queue } = setup();
    const b1 = body('check_in');
    const offline = await submitAttendance(
      { postEvent: async () => Promise.reject(new Error('must not be called')), queue, now: clock.now },
      { body: b1, orgId: 'o', userId: 'u', online: false, offlineAllowed: true },
    );
    expect(offline).toMatchObject({
      kind: 'queued',
      reason: 'offline',
      item: { clientEventId: b1.clientEventId, deviceRecordedAt: new Date(clock.now()).toISOString() },
    });
    const b2 = body('check_out');
    const net = await submitAttendance(
      { postEvent: async () => Promise.reject(networkError()), queue, now: clock.now },
      { body: b2, orgId: 'o', userId: 'u', online: true, offlineAllowed: true },
    );
    expect(net).toMatchObject({ kind: 'queued', reason: 'network_error', item: { clientEventId: b2.clientEventId } });
  });

  it('never queues server rejections, and refuses offline when the policy forbids it', async () => {
    const { clock, queue } = setup();
    const rej = await submitAttendance(
      { postEvent: async () => Promise.reject(httpError(422, 'outside_geofence')), queue, now: clock.now },
      { body: body('check_in'), orgId: 'o', userId: 'u', online: true, offlineAllowed: true },
    );
    expect(rej).toMatchObject({ kind: 'error', code: 'outside_geofence', status: 422 });
    const blocked = await submitAttendance(
      { postEvent: async () => Promise.reject(new Error('x')), queue, now: clock.now },
      { body: body('check_in'), orgId: 'o', userId: 'u', online: false, offlineAllowed: false },
    );
    expect(blocked).toMatchObject({ kind: 'error', code: 'offline_blocked' });
    expect(await queue.list()).toHaveLength(0);
  });
});

// --------------------------------------------------------------------------------------------- today
describe('today timeline projection', () => {
  const ev = (id: string, type: ServerEvent['type'], at: string, status: ServerEvent['verificationStatus'] = 'verified'): ServerEvent =>
    ({
      id,
      clientEventId: `c-${id}`,
      type,
      method: 'gps',
      workingMode: 'office',
      occurredAt: at,
      serverReceivedAt: at,
      deviceRecordedAt: null,
      isOffline: false,
      workDate: '2026-12-01',
      verificationStatus: status,
      geofenceResult: 'inside',
    }) as ServerEvent;
  const q = (over: Partial<QueuedEvent>): QueuedEvent => ({
    clientEventId: 'q1',
    orgId: 'o',
    userId: 'u',
    body: body('check_out'),
    deviceRecordedAt: '2026-12-01T11:00:00.000Z',
    status: 'pending',
    attempts: 0,
    nextAttemptAt: 0,
    createdAt: 0,
    updatedAt: 0,
    ...over,
  });

  it('merges pending offline events into state, shown as pending sync (never verified)', () => {
    const server = [ev('e1', 'check_in', '2026-12-01T04:15:00Z')];
    const t = buildTimeline(server, [q({})], 60_000);
    expect(t.map((i) => [i.type, i.status, i.source])).toEqual([
      ['check_in', 'verified', 'server'],
      ['check_out', 'pending_sync', 'queue'],
    ]);
    expect(t[1]!.at.toISOString()).toBe('2026-12-01T11:01:00.000Z');
    expect(projectState(t)).toBe('off');
    expect(projectedActions(t)).toEqual(['check_in']);
  });

  it('drops queued rows already present on the server and ignores rejected ones for state', () => {
    const server = [ev('e1', 'check_in', '2026-12-01T04:15:00Z')];
    const synced = q({ clientEventId: 'c-e1', status: 'synced' });
    const rejected = q({ clientEventId: 'q2', status: 'rejected', rejectCode: 'location_stale' });
    const t = buildTimeline(server, [synced, rejected]);
    expect(t).toHaveLength(2);
    expect(t[1]!.status).toBe('rejected');
    expect(projectState(t)).toBe('working');
  });

  it('counts worked minutes live, excluding breaks', () => {
    const t = buildTimeline(
      [ev('a', 'check_in', '2026-12-01T04:00:00Z'), ev('b', 'break_start', '2026-12-01T06:00:00Z'), ev('c', 'break_end', '2026-12-01T06:30:00Z')],
      [],
    );
    expect(workedMinutesNow(t, new Date('2026-12-01T08:00:00Z'))).toBe(210);
    expect(projectState(t)).toBe('working');
  });

  it('chooses event types and methods by working mode', () => {
    expect(eventTypeFor('check_in', 'field')).toBe('field_check_in');
    expect(eventTypeFor('check_out', 'remote')).toBe('remote_check_out');
    expect(eventTypeFor('break_start', 'office')).toBe('break_start');
    expect(methodFor('office', true, true)).toBe('gps_qr');
    expect(methodFor('office', false, true)).toBe('qr');
    expect(methodFor('office', true, false)).toBe('gps');
    expect(methodFor('remote', false, false)).toBe('web');
    const v = { allowedMethods: ['gps', 'gps_qr'], requireQr: true, fieldRequireNote: true, remoteRequireLocation: false } as VerificationInfo;
    expect(planFor('office', 'check_in', v)).toMatchObject({ requiresQr: true, locationMandatory: false });
    expect(planFor('field', 'check_in', v)).toMatchObject({ fieldNoteRequired: true, locationMandatory: true });
    expect(planFor('remote', 'check_in', v)).toMatchObject({ locationMandatory: false, qrAvailable: false });
  });
});

// --------------------------------------------------------------------------------------------- calendar + format
describe('calendar grid and formatting', () => {
  it('builds a Sunday-first BS month grid that covers exactly the BS month', () => {
    const m = monthOf('2026-12-01', 'BS');
    const bs = dateKeyToBs('2026-12-01');
    expect(m).toEqual({ calendar: 'BS', year: bs.year, month: bs.month });
    const weeks = monthGrid(m);
    const cells = weeks.flat().filter((c) => c !== null);
    const range = monthRange(m);
    expect(cells).toHaveLength(range.days);
    expect(cells[0]!.dateKey).toBe(range.start);
    expect(cells[cells.length - 1]!.dateKey).toBe(range.end);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    for (const c of cells) expect(dateKeyToBs(c.dateKey)).toMatchObject({ year: m.year, month: m.month, day: c.day });
  });

  it('navigates months across year boundaries in both calendars', () => {
    expect(shiftMonth({ calendar: 'BS', year: 2083, month: 12 }, 1)).toEqual({ calendar: 'BS', year: 2084, month: 1 });
    expect(shiftMonth({ calendar: 'AD', year: 2026, month: 1 }, -1)).toEqual({ calendar: 'AD', year: 2025, month: 12 });
    expect(isSupportedMonth({ calendar: 'BS', year: 2200, month: 1 })).toBe(false);
    const ad = monthGrid({ calendar: 'AD', year: 2026, month: 2 });
    expect(ad.flat().filter(Boolean)).toHaveLength(28);
  });

  it('formats with Devanagari digits in Nepali and respects 12/24h', () => {
    const ne = { ...DEFAULT_PREFS, locale: 'ne' as const };
    expect(numeralsFor(ne)).toBe('devanagari');
    expect(numeralsFor({ ...ne, numerals: 'latin' })).toBe('latin');
    const at = new Date('2026-12-01T04:15:00Z'); // 10:00 NPT
    expect(fmtTime(at, 'Asia/Kathmandu', { ...DEFAULT_PREFS, timeFormat: '24h' })).toBe('10:00');
    expect(fmtTime(at, 'Asia/Kathmandu', DEFAULT_PREFS)).toBe('10:00 AM');
    expect(fmtTime(at, 'Asia/Kathmandu', ne)).toBe('बिहान १०:००');
    expect(fmtDateKey('2026-12-01', { ...DEFAULT_PREFS, calendar: 'AD' })).toBe('1 December 2026');
    expect(fmtDateKey('2026-12-01', ne)).toMatch(/^[०-९]+ मंसिर [०-९]{4}$/);
    expect(fmtDuration(485, DEFAULT_PREFS)).toBe('8h 05m');
    expect(monthTitle({ calendar: 'BS', year: 2083, month: 8 }, ne)).toBe('मंसिर २०८३');
    expect(parseHmInput('09:05')).toBe(545);
    expect(parseHmInput('०९:०५')).toBe(545);
    expect(parseHmInput('25:00')).toBeNull();
  });
});

// --------------------------------------------------------------------------------------------- i18n
describe('mobile i18n extras', () => {
  it('has a non-empty Nepali value for every English key, and no collisions with core keys', () => {
    for (const k of Object.keys(extraEn) as Array<keyof typeof extraEn>) {
      expect(extraNe[k], k).toBeTruthy();
      expect(k in catalogs.en, `${k} collides with core`).toBe(false);
    }
    expect(Object.keys(extraNe).sort()).toEqual(Object.keys(extraEn).sort());
  });

  it('interpolates with Devanagari digits in Nepali and falls back to core keys', () => {
    expect(translate('ne', 'x.sync.pending', { count: 3 })).toBe('३ सिंक बाँकी');
    expect(translate('en', 'x.sync.pending', { count: 3 })).toBe('3 pending sync');
    expect(translate('ne', 'attendance.checkIn')).toBe(catalogs.ne['attendance.checkIn']);
    expect(translate('en', 'location.accuracy', { meters: 12 })).toBe('Accuracy ±12 m');
  });
});
