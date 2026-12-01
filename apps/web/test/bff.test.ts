import { describe, expect, it } from 'vitest';
import { csrfViolation, deviceName, isMutating, proxiedPath, upstreamHeaders } from '../src/lib/bff';

const h = (o: Record<string, string>) => new Headers(o);

describe('CSRF check', () => {
  it('allows safe methods without the header', () => {
    expect(csrfViolation('GET', h({}), 'app.test')).toBeNull();
    expect(isMutating('HEAD')).toBe(false);
  });
  it('rejects mutating requests without the custom header', () => {
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(csrfViolation(m, h({}), 'app.test')).toBe('missing_csrf_header');
    expect(csrfViolation('POST', h({ 'x-samay-csrf': 'yes' }), 'app.test')).toBe('missing_csrf_header');
  });
  it('accepts the header from the same origin or without Origin', () => {
    expect(csrfViolation('POST', h({ 'x-samay-csrf': '1' }), 'app.test')).toBeNull();
    expect(csrfViolation('POST', h({ 'x-samay-csrf': '1', origin: 'https://app.test' }), 'app.test')).toBeNull();
  });
  it('rejects a cross-origin request even with the header', () => {
    expect(csrfViolation('POST', h({ 'x-samay-csrf': '1', origin: 'https://evil.example' }), 'app.test')).toBe('cross_origin');
    expect(csrfViolation('DELETE', h({ 'x-samay-csrf': '1', origin: 'not a url' }), 'app.test')).toBe('bad_origin');
  });
});

describe('proxied paths', () => {
  it('only forwards /v1 paths', () => {
    expect(proxiedPath(['v1', 'employees'])).toBe('v1/employees');
    expect(proxiedPath(['v1', 'employees', 'export.csv'])).toBe('v1/employees/export.csv');
    expect(proxiedPath(['health'])).toBeNull();
    expect(proxiedPath([])).toBeNull();
  });
  it('blocks traversal and token-issuing endpoints', () => {
    expect(proxiedPath(['v1', '..', 'admin'])).toBeNull();
    expect(proxiedPath(['v1', 'auth', 'login'])).toBeNull();
    expect(proxiedPath(['v1', 'auth', 'register'])).toBeNull();
    expect(proxiedPath(['v1', 'auth', 'otp', 'verify'])).toBeNull();
    expect(proxiedPath(['v1', 'auth', 'oauth', 'google'])).toBeNull();
    expect(proxiedPath(['v1', 'auth', 'otp', 'request'])).toBe('v1/auth/otp/request');
  });
  it('re-encodes segments so they cannot smuggle extra path parts', () => {
    expect(proxiedPath(['v1', 'invitations', 'a/b'])).toBe('v1/invitations/a%2Fb');
  });
});

describe('upstream headers', () => {
  it('takes Authorization only from the session cookie', () => {
    const out = upstreamHeaders(h({ authorization: 'Bearer attacker', 'content-type': 'application/json' }), 'cookie-token', undefined);
    expect(out.get('authorization')).toBe('Bearer cookie-token');
    expect(out.get('content-type')).toBe('application/json');
    expect(upstreamHeaders(h({ authorization: 'Bearer attacker' }), undefined, undefined).get('authorization')).toBeNull();
  });
  it('passes a valid org id from header or cookie, never garbage', () => {
    const id = '0f8b6a0e-1d2c-4b3a-9e8f-7a6b5c4d3e2f';
    expect(upstreamHeaders(h({ 'x-org-id': id }), 't', undefined).get('x-org-id')).toBe(id);
    expect(upstreamHeaders(h({}), 't', id).get('x-org-id')).toBe(id);
    expect(upstreamHeaders(h({ 'x-org-id': "1' OR 1=1" }), 't', undefined).get('x-org-id')).toBeNull();
  });
  it('labels devices', () => {
    expect(deviceName('Mozilla/5.0 (Linux; Android 14) AppleWebKit Chrome/130 Safari/537')).toBe('Chrome on Android');
    expect(deviceName(null)).toBe('Browser');
  });
});
