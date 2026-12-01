process.env.JWT_SECRET = 'test-secret';
process.env.REMINDER_HOUR_UTC = '2';

const request = require('supertest');
const { createApp } = require('../src/app');
const { buildReminders } = require('../src/reminders');
const { signUserToken } = require('../src/lib/auth');
const { ServiceUnavailableError } = require('../src/lib/errors');

const NETFLIX = { id: 1, name: 'Netflix', category: 'streaming', price: 15.49, cycle: 'monthly', trialDays: 30 };

function memoryRepo() {
  const subs = [];
  return {
    subs,
    ping: async () => {},
    list: async (userId) => subs.filter((s) => s.userId === userId),
    get: async (userId, id) => subs.find((s) => s.id === id && s.userId === userId) || null,
    create: async (s) => {
      const sub = { id: subs.length + 1, currency: 'USD', status: 'active', remindersStatus: 'none', ...s };
      subs.push(sub);
      return { ...sub };
    },
    update: async (id, fields) => {
      const sub = subs.find((s) => s.id === id);
      Object.entries(fields).forEach(([k, v]) => { if (v !== undefined) sub[k] = v; });
      return { ...sub };
    },
    setRemindersStatus: async (id, status) => { subs.find((s) => s.id === id).remindersStatus = status; },
    findPendingReminders: async () => subs.filter((s) => s.remindersStatus === 'pending').map((s) => ({ ...s })),
  };
}

const catalogUp = () => ({
  get: jest.fn(async (path) => (path.includes('Netflix') ? { status: 200, data: NETFLIX } : { status: 404, data: null })),
});
const notificationUp = () => ({
  post: jest.fn(async (path, body) => ({ status: 201, data: { scheduled: body.reminders.length } })),
});
const down = (name) => ({
  get: jest.fn(async () => { throw new ServiceUnavailableError(name, new Error('ECONNREFUSED')); }),
  post: jest.fn(async () => { throw new ServiceUnavailableError(name, new Error('ECONNREFUSED')); }),
});

const auth = (id = 42) => ({ Authorization: `Bearer ${signUserToken({ id, email: 'sok@mail.com' })}` });
const future = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

describe('buildReminders', () => {
  test('creates reminders 3 days and 1 day before the trial ends', () => {
    const now = new Date('2026-11-27T00:00:00Z');
    const reminders = buildReminders({ status: 'active', trialEndsAt: '2026-12-05' }, now);
    expect(reminders).toEqual([
      { type: 'trial_end_3d', sendAt: '2026-12-02T02:00:00.000Z' },
      { type: 'trial_end_1d', sendAt: '2026-12-04T02:00:00.000Z' },
    ]);
  });

  test('skips reminders in the past and returns none for cancelled subscriptions', () => {
    const now = new Date('2026-12-03T00:00:00Z');
    expect(buildReminders({ status: 'active', trialEndsAt: '2026-12-05' }, now)).toHaveLength(1);
    expect(buildReminders({ status: 'cancelled', trialEndsAt: '2026-12-05' }, now)).toEqual([]);
  });

  test('uses the renewal date when there is no trial', () => {
    const now = new Date('2026-11-27T00:00:00Z');
    expect(buildReminders({ status: 'active', renewsAt: '2026-12-10' }, now)[0].type).toBe('renewal_3d');
  });
});

describe('subscription-service', () => {
  let repo;

  beforeEach(() => { repo = memoryRepo(); });

  test('requests without a token are rejected', async () => {
    const app = createApp({ repo, catalogClient: catalogUp(), notificationClient: notificationUp() });
    expect((await request(app).get('/subscriptions')).status).toBe(401);
  });

  test('adding a subscription pre-fills from Catalog and registers 2 reminders', async () => {
    const catalogClient = catalogUp();
    const notificationClient = notificationUp();
    const app = createApp({ repo, catalogClient, notificationClient });

    const res = await request(app)
      .post('/subscriptions')
      .set(auth())
      .set('x-request-id', 'req-7f3a')
      .send({ name: 'Netflix', trialEndsAt: future(10) });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'Netflix', price: 15.49, category: 'streaming', userId: 42, reminders: 2, remindersStatus: 'scheduled',
    });
    expect(repo.subs[0].remindersStatus).toBe('scheduled');

    const [path, body, options] = notificationClient.post.mock.calls[0];
    expect(path).toBe('/reminders');
    expect(body).toMatchObject({ userId: 42, subscriptionId: 1, subscriptionName: 'Netflix' });
    expect(options.req.id).toBe('req-7f3a');
    expect(options.headers.authorization).toMatch(/^Bearer /);
  });

  test('startTrial uses the trial length from Catalog', async () => {
    const app = createApp({
      repo, catalogClient: catalogUp(), notificationClient: notificationUp(), today: () => '2026-11-05',
    });
    const res = await request(app).post('/subscriptions').set(auth()).send({ name: 'Netflix', startTrial: true });
    expect(res.body.trialEndsAt).toBe('2026-12-05');
  });

  test('when Notification is down the subscription is still saved, reminders pending', async () => {
    const app = createApp({ repo, catalogClient: catalogUp(), notificationClient: down('notification-service') });
    const res = await request(app).post('/subscriptions').set(auth()).send({ name: 'Netflix', trialEndsAt: future(10) });

    expect(res.status).toBe(201);
    expect(res.body.reminders).toBe('pending');
    expect(repo.subs).toHaveLength(1);
    expect(repo.subs[0].remindersStatus).toBe('pending');
  });

  test('pending reminders are registered once Notification is back', async () => {
    const notificationClient = down('notification-service');
    const app = createApp({ repo, catalogClient: catalogUp(), notificationClient });
    await request(app).post('/subscriptions').set(auth()).send({ name: 'Netflix', trialEndsAt: future(10) });

    notificationClient.post.mockImplementation(async (p, body) => ({ status: 201, data: { scheduled: body.reminders.length } }));
    const result = await app.registrar.retryPending();

    expect(result).toEqual({ pending: 1, registered: 1 });
    expect(repo.subs[0].remindersStatus).toBe('scheduled');
  });

  test('when Catalog is down the subscription is saved with the values given', async () => {
    const app = createApp({ repo, catalogClient: down('catalog-service'), notificationClient: notificationUp() });
    const res = await request(app).post('/subscriptions').set(auth()).send({ name: 'Netflix', price: 9.99 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Netflix', price: 9.99, category: 'other' });
  });

  test('invalid input returns 400', async () => {
    const app = createApp({ repo, catalogClient: catalogUp(), notificationClient: notificationUp() });
    const bad = [{}, { name: 'X', price: -1 }, { name: 'X', cycle: 'weekly' }, { name: 'X', trialEndsAt: '2026-02-31' }];
    for (const body of bad) {
      expect((await request(app).post('/subscriptions').set(auth()).send(body)).status).toBe(400);
    }
  });

  test("users only see and change their own subscriptions", async () => {
    const app = createApp({ repo, catalogClient: catalogUp(), notificationClient: notificationUp() });
    await request(app).post('/subscriptions').set(auth(42)).send({ name: 'Netflix' });

    expect((await request(app).get('/subscriptions').set(auth(7))).body).toEqual([]);
    expect((await request(app).get('/subscriptions/1').set(auth(7))).status).toBe(404);
    expect((await request(app).delete('/subscriptions/1').set(auth(7))).status).toBe(404);
  });

  test('cancelling re-registers an empty reminder list so pending reminders stop', async () => {
    const notificationClient = notificationUp();
    const app = createApp({ repo, catalogClient: catalogUp(), notificationClient });
    await request(app).post('/subscriptions').set(auth()).send({ name: 'Netflix', trialEndsAt: future(10) });

    const res = await request(app).delete('/subscriptions/1').set(auth());
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('cancelled');
    expect(notificationClient.post.mock.calls[1][1].reminders).toEqual([]);
  });

  test('a database error returns 500', async () => {
    repo.list = async () => { throw new Error('connect ECONNREFUSED subs-db:3306'); };
    const app = createApp({ repo, catalogClient: catalogUp(), notificationClient: notificationUp() });
    const res = await request(app).get('/subscriptions').set(auth());
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'internal error' });
  });
});
