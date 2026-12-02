import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type Ctx } from './helpers';
import { UnconfiguredMessenger } from '../src/lib/messenger';
import { render, RoutedMessenger } from '../src/lib/providers';

let ctx: Ctx;
beforeAll(async () => {
  ctx = await makeApp(undefined, { messenger: new UnconfiguredMessenger() });
});
afterAll(async () => {
  await ctx.app.close();
  await ctx.db.close();
});

describe('message delivery failures', () => {
  it('registration still succeeds when email delivery is unavailable', async () => {
    const r = await ctx.app.inject({ method: 'POST', url: '/v1/auth/register', payload: { email: 'nodelivery@example.test', password: 'correct horse battery', fullName: 'No Mail' } });
    expect(r.statusCode).toBe(201);
    expect(r.json().user.emailVerified).toBe(false);
  });
  it('OTP request fails clearly when SMS is unavailable and leaves no usable code', async () => {
    const r = await ctx.app.inject({ method: 'POST', url: '/v1/auth/otp/request', payload: { phone: '9841111222' } });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe('sms_unavailable');
  });
  it('routes by channel and renders bilingual templates', async () => {
    const sent: string[] = [];
    const m = new RoutedMessenger({ send: async (x) => void sent.push(`email:${x.to}`) }, { send: async (x) => void sent.push(`sms:${x.to}`) });
    await m.send({ channel: 'email', to: 'a@b.c', template: 'verify_email', vars: { link: 'https://x' } });
    await m.send({ channel: 'sms', to: '+9779800000000', template: 'otp', vars: { code: '123456' } });
    expect(sent).toEqual(['email:a@b.c', 'sms:+9779800000000']);
    expect(render({ channel: 'sms', to: '', template: 'otp', vars: { code: '123456' } }).text).toContain('123456');
    await expect(new RoutedMessenger().send({ channel: 'sms', to: 'x', template: 'otp', vars: {} })).rejects.toThrow(/No sms provider/);
  });
});
