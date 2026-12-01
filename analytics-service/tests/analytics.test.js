process.env.JWT_SECRET = 'test-secret';

const request = require('supertest');
const { createApp } = require('../src/app');
const { computeSummary } = require('../src/summary');
const { signUserToken } = require('../src/lib/auth');
const { ServiceUnavailableError } = require('../src/lib/errors');

const SUBS = [
  { id: 1, name: 'Netflix', category: 'streaming', price: 15.49, cycle: 'monthly', status: 'active', trialEndsAt: '2026-11-20' },
  { id: 2, name: 'Spotify Premium', category: 'music', price: 11.99, cycle: 'monthly', status: 'active', trialEndsAt: null },
  { id: 3, name: 'Microsoft 365', category: 'productivity', price: 99.99, cycle: 'yearly', status: 'active', trialEndsAt: null },
  { id: 4, name: 'Disney+', category: 'streaming', price: 9.99, cycle: 'monthly', status: 'cancelled', trialEndsAt: null },
];
const NOW = new Date('2026-11-15T10:00:00Z');
const auth = () => ({ Authorization: `Bearer ${signUserToken({ id: 42, email: 'sok@mail.com' })}` });

function memoryRepo() {
  const rows = new Map();
  return {
    rows,
    ping: async () => {},
    getSummary: async (userId, month) => rows.get(`${userId}|${month}`) || null,
    saveSummary: async (userId, month, data, computedAt) => {
      rows.set(`${userId}|${month}`, { data, computedAt: computedAt.toISOString() });
    },
  };
}

const subscriptionUp = () => ({ get: jest.fn(async () => ({ status: 200, data: SUBS })) });
const subscriptionDown = () => ({
  get: jest.fn(async () => { throw new ServiceUnavailableError('subscription-service', new Error('timeout after 2000 ms')); }),
});

describe('computeSummary', () => {
  test('normalises yearly prices, ignores cancelled and groups by category', () => {
    const s = computeSummary(SUBS, { today: '2026-11-15' });
    expect(s.activeCount).toBe(3);
    expect(s.totalMonthly).toBeCloseTo(15.49 + 11.99 + 99.99 / 12, 2);
    expect(s.totalYearly).toBeCloseTo(s.totalMonthly * 12, 1);
    expect(s.byCategory[0].category).toBe('streaming');
  });

  test('money at risk counts trials ending within 7 days', () => {
    const s = computeSummary(SUBS, { today: '2026-11-15' });
    expect(s.moneyAtRisk).toBe(15.49);
    expect(s.trialsEndingSoon.map((t) => t.name)).toEqual(['Netflix']);
    expect(computeSummary(SUBS, { today: '2026-11-01' }).moneyAtRisk).toBe(0);
  });
});

describe('analytics-service', () => {
  test('requires a token and a valid month', async () => {
    const app = createApp({ repo: memoryRepo(), subscriptionClient: subscriptionUp(), now: () => NOW });
    expect((await request(app).get('/analytics/summary')).status).toBe(401);
    expect((await request(app).get('/analytics/summary?month=2026-13').set(auth())).status).toBe(400);
  });

  test('computes, caches and returns a fresh summary, forwarding the token and request ID', async () => {
    const repo = memoryRepo();
    const subscriptionClient = subscriptionUp();
    const app = createApp({ repo, subscriptionClient, now: () => NOW });

    const res = await request(app).get('/analytics/summary?month=2026-11').set(auth()).set('x-request-id', 'req-7f3a');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ activeCount: 3, stale: false, month: '2026-11' });
    expect(repo.rows.size).toBe(1);
    const options = subscriptionClient.get.mock.calls[0][1];
    expect(options.req.id).toBe('req-7f3a');
    expect(options.headers.authorization).toMatch(/^Bearer /);
  });

  test('a cached summary younger than 10 minutes is returned without calling Subscription', async () => {
    const repo = memoryRepo();
    await repo.saveSummary(42, '2026-11', { totalMonthly: 1 }, new Date(NOW.getTime() - 5 * 60000));
    const subscriptionClient = subscriptionUp();
    const app = createApp({ repo, subscriptionClient, now: () => NOW });

    const res = await request(app).get('/analytics/summary?month=2026-11').set(auth());
    expect(res.body).toMatchObject({ totalMonthly: 1, stale: false });
    expect(subscriptionClient.get).not.toHaveBeenCalled();
  });

  test('when Subscription is down the last cached summary is returned as stale', async () => {
    const repo = memoryRepo();
    await repo.saveSummary(42, '2026-11', { totalMonthly: 40.1 }, new Date(NOW.getTime() - 60 * 60000));
    const app = createApp({ repo, subscriptionClient: subscriptionDown(), now: () => NOW });

    const res = await request(app).get('/analytics/summary?month=2026-11').set(auth());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ totalMonthly: 40.1, stale: true });
  });

  test('when Subscription is down and nothing is cached the answer is 503', async () => {
    const app = createApp({ repo: memoryRepo(), subscriptionClient: subscriptionDown(), now: () => NOW });
    const res = await request(app).get('/analytics/summary?month=2026-11').set(auth());
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: 'subscription-service unavailable' });
  });
});
