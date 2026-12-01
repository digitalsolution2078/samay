import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { client, makeApp, register, type Ctx } from './helpers';

let ctx: Ctx;
beforeAll(async () => {
  ctx = await makeApp(undefined, { rateLimit: true });
});
afterAll(async () => {
  await ctx.app.close();
  await ctx.db.close();
});

describe('rate limiting', () => {
  it('users sharing one office IP get separate budgets; anonymous traffic is limited per IP', async () => {
    const a = await register(ctx);
    const b = await register(ctx);
    const results: number[] = [];
    for (let i = 0; i < 200; i++) {
      results.push((await client(ctx, a.token).get('/v1/me')).statusCode);
      results.push((await client(ctx, b.token).get('/v1/me')).statusCode);
    }
    expect(results.filter((s) => s === 429)).toHaveLength(0);
    let limited = 0;
    for (let i = 0; i < 305; i++) if ((await ctx.app.inject({ method: 'GET', url: '/v1/plans' })).statusCode === 429) limited++;
    expect(limited).toBeGreaterThan(0);
  });
});
