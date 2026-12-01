process.env.JWT_SECRET = 'test-secret';

const request = require('supertest');
const { createApp } = require('../src/app');
const { createProcessor, buildMessage } = require('../src/processor');
const { signServiceToken, signUserToken } = require('../src/lib/auth');
const { ServiceUnavailableError } = require('../src/lib/errors');
const { memoryRepo } = require('./memoryRepo');

const NOW = new Date('2026-12-02T03:00:00Z');
const PAST = '2026-12-02T02:00:00.000Z';
const FUTURE = '2026-12-04T02:00:00.000Z';

const serviceAuth = () => ({ Authorization: `Bearer ${signServiceToken('subscription-service')}` });
const userAuth = (id = 42) => ({ Authorization: `Bearer ${signUserToken({ id, email: 'sok@mail.com' })}` });

function setup({ prefs = { email: 'sok@mail.com', emailOn: true, pushOn: true }, pushEnabled = false } = {}) {
  const repo = memoryRepo();
  const mailer = { send: jest.fn(async () => ({})) };
  const push = { enabled: pushEnabled, publicKey: pushEnabled ? 'test-public-key' : null, send: jest.fn(async (targets) => targets.length) };
  const userClient = { get: jest.fn(async () => ({ status: 200, data: prefs })) };
  const processor = createProcessor({ repo, mailer, push, userClient, now: () => NOW });
  const app = createApp({ repo, processor, push });
  return { repo, mailer, push, userClient, processor, app };
}

function registration(reminders = [{ type: 'trial_end_3d', sendAt: PAST }, { type: 'trial_end_1d', sendAt: FUTURE }]) {
  return { userId: 42, subscriptionId: 981, subscriptionName: 'Netflix', targetDate: '2026-12-05', reminders };
}

describe('reminder registration', () => {
  test('only other services can register reminders', async () => {
    const { app } = setup();
    expect((await request(app).post('/reminders').send(registration())).status).toBe(401);
    expect((await request(app).post('/reminders').set(userAuth()).send(registration())).status).toBe(403);
  });

  test('registering twice updates the same rows instead of creating new ones', async () => {
    const { app, repo } = setup();
    const first = await request(app).post('/reminders').set(serviceAuth()).send(registration());
    const second = await request(app).post('/reminders').set(serviceAuth()).send(registration());

    expect(first.status).toBe(201);
    expect(first.body).toEqual({ scheduled: 2 });
    expect(second.status).toBe(201);
    expect(repo.reminders).toHaveLength(2);
  });

  test('re-registering with a new date cancels the old pending reminders', async () => {
    const { app, repo } = setup();
    await request(app).post('/reminders').set(serviceAuth()).send(registration());
    await request(app).post('/reminders').set(serviceAuth())
      .send(registration([{ type: 'trial_end_1d', sendAt: '2026-12-09T02:00:00.000Z' }]));

    expect(repo.reminders.filter((r) => r.status === 'pending')).toHaveLength(1);
    expect(repo.reminders.filter((r) => r.status === 'cancelled')).toHaveLength(2);
  });

  test('invalid registrations return 400', async () => {
    const { app } = setup();
    const res = await request(app).post('/reminders').set(serviceAuth())
      .send(registration([{ type: 'bogus', sendAt: 'not-a-date' }]));
    expect(res.status).toBe(400);
  });
});

describe('sending reminders', () => {
  test('a due reminder is emailed once and marked sent; future ones wait', async () => {
    const { repo, mailer, processor } = setup();
    await repo.registerReminders(registration());

    const summary = await processor.processDue();

    expect(summary).toEqual({ due: 1, sent: 1, skipped: 0, failed: 0 });
    expect(mailer.send).toHaveBeenCalledTimes(1);
    expect(mailer.send.mock.calls[0][0]).toMatchObject({ to: 'sok@mail.com', subject: 'Netflix trial ends in 3 days' });
    expect(repo.reminders.map((r) => r.status)).toEqual(['sent', 'pending']);
  });

  test('two timer passes at the same time send exactly one email', async () => {
    const { repo, mailer, processor } = setup();
    await repo.registerReminders(registration());

    const [a, b] = await Promise.all([
      processor.processDue({ trigger: 'timer' }),
      processor.processDue({ trigger: 'send-now' }),
    ]);

    expect(mailer.send).toHaveBeenCalledTimes(1);
    expect(a.sent + b.sent).toBe(1);
    expect(a.skipped + b.skipped).toBe(1);
  });

  test('a second run after sending finds nothing to send', async () => {
    const { repo, mailer, processor } = setup();
    await repo.registerReminders(registration());
    await processor.processDue();
    const second = await processor.processDue();

    expect(second.due).toBe(0);
    expect(mailer.send).toHaveBeenCalledTimes(1);
  });

  test('a retry only resends the channel that failed', async () => {
    const { repo, mailer, push, processor } = setup({ pushEnabled: true });
    await repo.registerReminders(registration());
    await repo.savePushSubscription(42, { endpoint: 'https://push.example/1', keys: { p256dh: 'k', auth: 'a' } });
    push.send.mockRejectedValueOnce(new Error('push service 500'));

    const first = await processor.processDue();
    expect(first.failed).toBe(1);
    expect(repo.reminders[0]).toMatchObject({ status: 'pending', attempts: 1 });

    const second = await processor.processDue();
    expect(second.sent).toBe(1);
    expect(mailer.send).toHaveBeenCalledTimes(1);
    expect(push.send).toHaveBeenCalledTimes(2);
    expect(repo.deliveries.map((d) => d.channel).sort()).toEqual(['email', 'push']);
  });

  test('when User Service is down the reminder goes back to pending', async () => {
    const { repo, mailer, userClient, processor } = setup();
    userClient.get.mockRejectedValue(new ServiceUnavailableError('user-service', new Error('timeout after 2000 ms')));
    await repo.registerReminders(registration());

    const summary = await processor.processDue();

    expect(summary.failed).toBe(1);
    expect(mailer.send).not.toHaveBeenCalled();
    expect(repo.reminders[0]).toMatchObject({ status: 'pending', attempts: 1 });
  });

  test('a reminder becomes failed after 3 attempts', async () => {
    const { repo, mailer, processor } = setup();
    mailer.send.mockRejectedValue(new Error('SMTP connection refused'));
    await repo.registerReminders(registration());

    await processor.processDue();
    await processor.processDue();
    await processor.processDue();

    expect(repo.reminders[0]).toMatchObject({ status: 'failed', attempts: 3 });
    expect((await processor.processDue()).due).toBe(0);
  });

  test('no email address: the reminder is not sent and is retried', async () => {
    const { repo, mailer, processor } = setup({ prefs: { email: null, emailOn: true, pushOn: false } });
    await repo.registerReminders(registration());
    await processor.processDue();
    expect(mailer.send).not.toHaveBeenCalled();
    expect(repo.reminders[0].status).toBe('pending');
  });

  test('POST /notifications/send-now runs the same step as the timer', async () => {
    const { repo, mailer, app } = setup();
    await repo.registerReminders(registration());

    expect((await request(app).post('/notifications/send-now')).status).toBe(401);
    const res = await request(app).post('/notifications/send-now').set(userAuth());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ due: 1, sent: 1, skipped: 0, failed: 0 });
    expect(mailer.send).toHaveBeenCalledTimes(1);
  });
});

describe('other endpoints', () => {
  test('push subscriptions are validated and stored', async () => {
    const { app, repo } = setup({ pushEnabled: true });
    const bad = await request(app).post('/notifications/push/subscribe').set(userAuth()).send({ endpoint: 'x' });
    expect(bad.status).toBe(400);

    const ok = await request(app).post('/notifications/push/subscribe').set(userAuth())
      .send({ endpoint: 'https://push.example/1', keys: { p256dh: 'k', auth: 'a' } });
    expect(ok.status).toBe(201);
    expect(repo.pushSubs).toHaveLength(1);
  });

  test('the VAPID public key is available to the browser', async () => {
    const { app } = setup({ pushEnabled: true });
    expect((await request(app).get('/notifications/vapid-public-key')).body).toEqual({ publicKey: 'test-public-key' });
  });

  test('message text for trial and renewal reminders', () => {
    expect(buildMessage({ type: 'trial_end_1d', subscriptionName: 'Netflix', targetDate: '2026-12-05' }).title)
      .toBe('Netflix trial ends tomorrow');
    expect(buildMessage({ type: 'renewal_3d', subscriptionName: 'Spotify', targetDate: null }).title)
      .toBe('Spotify renews in 3 days');
  });
});
