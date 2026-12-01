const { createBaseApp, finishApp } = require('./lib/base');
const { HttpError } = require('./lib/errors');
const { requireAuth, requireService } = require('./lib/auth');

const TYPE = /^(trial_end|renewal)_\d+d$/;

function createApp({ repo, processor, push }) {
  const app = createBaseApp({ health: () => repo.ping() });

  // Called by the Subscription Service (service token) when a subscription is
  // created, changed or cancelled. Not routed through Nginx.
  app.post('/reminders', requireService, async (req, res) => {
    const { userId, subscriptionId, subscriptionName, targetDate = null, reminders } = req.body || {};
    if (!Number.isInteger(userId) || !Number.isInteger(subscriptionId)) {
      throw new HttpError(400, 'userId and subscriptionId must be integers');
    }
    if (typeof subscriptionName !== 'string' || !subscriptionName) throw new HttpError(400, 'subscriptionName is required');
    if (!Array.isArray(reminders) || reminders.length > 10) throw new HttpError(400, 'reminders must be a list');
    for (const r of reminders) {
      if (!r || !TYPE.test(r.type) || Number.isNaN(new Date(r.sendAt).getTime())) {
        throw new HttpError(400, 'each reminder needs a type and a sendAt time');
      }
    }
    const scheduled = await repo.registerReminders({ userId, subscriptionId, subscriptionName, targetDate, reminders });
    req.log.info({ subscriptionId, scheduled }, 'reminders registered');
    res.status(201).json({ scheduled });
  });

  // Demo shortcut: runs the same step as the timer right now.
  app.post('/notifications/send-now', requireAuth, async (req, res) => {
    res.json(await processor.processDue({ trigger: 'send-now', reqId: req.id }));
  });

  app.get('/notifications/reminders', requireAuth, async (req, res) => {
    res.json(await repo.listForUser(Number(req.user.id)));
  });

  app.get('/notifications/vapid-public-key', (req, res) => {
    res.json({ publicKey: push.publicKey || null });
  });

  app.post('/notifications/push/subscribe', requireAuth, async (req, res) => {
    const { endpoint, keys } = req.body || {};
    if (typeof endpoint !== 'string' || !/^https:\/\//.test(endpoint) || endpoint.length > 500
      || typeof keys?.p256dh !== 'string' || typeof keys?.auth !== 'string') {
      throw new HttpError(400, 'invalid push subscription');
    }
    await repo.savePushSubscription(Number(req.user.id), { endpoint, keys });
    req.log.info({ userId: req.user.id }, 'push subscription saved');
    res.status(201).json({ ok: true });
  });

  return finishApp(app);
}

module.exports = { createApp };
