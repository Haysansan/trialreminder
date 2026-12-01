const { createBaseApp, finishApp } = require('./lib/base');
const { HttpError, ServiceUnavailableError } = require('./lib/errors');
const { requireAuth } = require('./lib/auth');
const { computeSummary } = require('./summary');

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function createApp({ repo, subscriptionClient, ttlMinutes = 10, now = () => new Date() }) {
  const app = createBaseApp({ health: () => repo.ping() });

  app.get('/analytics/summary', requireAuth, async (req, res) => {
    const userId = Number(req.user.id);
    const month = req.query.month || now().toISOString().slice(0, 7);
    if (typeof month !== 'string' || !MONTH.test(month)) throw new HttpError(400, 'month must look like 2026-11');
    req.log.info({ userId, month }, 'summary requested');

    // Cache: a summary newer than ttlMinutes is returned without calling Subscription.
    let cached = null;
    try {
      cached = await repo.getSummary(userId, month);
    } catch (err) {
      req.log.warn({ err: err.code || err.message }, 'summary cache unavailable');
    }
    const fresh = cached && now() - new Date(cached.computedAt) < ttlMinutes * 60000;
    if (fresh) return res.json({ ...cached.data, month, stale: false, computedAt: cached.computedAt });

    try {
      const { status, data } = await subscriptionClient.get('/subscriptions', {
        req,
        headers: { authorization: `Bearer ${req.token}` },
      });
      if (status !== 200 || !Array.isArray(data)) throw new ServiceUnavailableError('subscription-service');

      const summary = computeSummary(data, { today: now().toISOString().slice(0, 10) });
      const computedAt = now().toISOString();
      try {
        await repo.saveSummary(userId, month, summary, new Date(computedAt));
      } catch (err) {
        req.log.warn({ err: err.code || err.message }, 'could not cache summary');
      }
      return res.json({ ...summary, month, stale: false, computedAt });
    } catch (err) {
      if (!(err instanceof ServiceUnavailableError)) throw err;
      // Fallback: Subscription is down, return the last cached summary marked stale.
      if (cached) {
        req.log.warn({ computedAt: cached.computedAt }, 'subscription-service unavailable, serving stale summary');
        return res.json({ ...cached.data, month, stale: true, computedAt: cached.computedAt });
      }
      req.log.error('subscription-service unavailable and no cached summary');
      throw err;
    }
  });

  return finishApp(app);
}

module.exports = { createApp };
