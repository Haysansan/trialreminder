const { createBaseApp, finishApp } = require('./lib/base');
const { HttpError, ServiceUnavailableError } = require('./lib/errors');
const { requireAuth } = require('./lib/auth');
const { createRegistrar } = require('./registrar');

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CYCLES = ['monthly', 'yearly'];

function isDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Validates only the fields that are present. Dates may be null to clear them.
function readFields(body) {
  const out = {};
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 100) {
      throw new HttpError(400, 'name is required (max 100 characters)');
    }
    out.name = body.name.trim();
  }
  if (body.price !== undefined) {
    const price = Number(body.price);
    if (!Number.isFinite(price) || price < 0 || price > 100000) throw new HttpError(400, 'price must be a positive number');
    out.price = Math.round(price * 100) / 100;
  }
  if (body.cycle !== undefined) {
    if (!CYCLES.includes(body.cycle)) throw new HttpError(400, 'cycle must be monthly or yearly');
    out.cycle = body.cycle;
  }
  if (body.category !== undefined) {
    if (typeof body.category !== 'string' || body.category.length > 50) throw new HttpError(400, 'invalid category');
    out.category = body.category.trim().toLowerCase() || 'other';
  }
  for (const key of ['trialEndsAt', 'renewsAt']) {
    if (body[key] !== undefined) {
      if (body[key] !== null && body[key] !== '' && !isDate(body[key])) {
        throw new HttpError(400, `${key} must be a date like 2026-12-05`);
      }
      out[key] = body[key] || null;
    }
  }
  return out;
}

function createApp({ repo, catalogClient, notificationClient, today = () => new Date().toISOString().slice(0, 10) }) {
  const app = createBaseApp({ health: () => repo.ping() });
  const registrar = createRegistrar({ repo, notificationClient });

  async function lookupCatalog(name, req) {
    try {
      const { status, data } = await catalogClient.get(`/catalog/apps?name=${encodeURIComponent(name)}`, { req });
      return status === 200 ? data : null;
    } catch (err) {
      if (!(err instanceof ServiceUnavailableError)) throw err;
      req.log.warn('catalog-service unavailable, saving without pre-fill');
      return null;
    }
  }

  async function findOwn(req) {
    const sub = await repo.get(Number(req.user.id), Number(req.params.id));
    if (!sub) throw new HttpError(404, 'subscription not found');
    return sub;
  }

  app.use('/subscriptions', requireAuth);

  app.get('/subscriptions', async (req, res) => {
    res.json(await repo.list(Number(req.user.id)));
  });

  app.get('/subscriptions/:id', async (req, res) => {
    res.json(await findOwn(req));
  });

  app.post('/subscriptions', async (req, res) => {
    const body = req.body || {};
    if (body.name === undefined) throw new HttpError(400, 'name is required');
    const fields = readFields(body);
    const catalogApp = await lookupCatalog(fields.name, req);

    let trialEndsAt = fields.trialEndsAt ?? null;
    if (!trialEndsAt && body.startTrial === true && catalogApp?.trialDays > 0) {
      trialEndsAt = addDays(today(), catalogApp.trialDays);
    }

    const sub = await repo.create({
      userId: Number(req.user.id),
      name: catalogApp?.name ?? fields.name,
      category: fields.category ?? catalogApp?.category ?? 'other',
      price: fields.price ?? catalogApp?.price ?? 0,
      cycle: fields.cycle ?? catalogApp?.cycle ?? 'monthly',
      trialEndsAt,
      renewsAt: fields.renewsAt ?? null,
      catalogAppId: catalogApp?.id ?? null,
    });
    req.log.info({ subscriptionId: sub.id, userId: sub.userId }, 'subscription saved');

    const reminders = await registrar.register(sub, req);
    res.status(201).json({ ...sub, reminders });
  });

  app.put('/subscriptions/:id', async (req, res) => {
    const existing = await findOwn(req);
    if (existing.status === 'cancelled') throw new HttpError(409, 'subscription is cancelled');
    const sub = await repo.update(existing.id, readFields(req.body || {}));
    req.log.info({ subscriptionId: sub.id }, 'subscription updated');
    const reminders = await registrar.register(sub, req);
    res.json({ ...sub, reminders });
  });

  // Cancelling keeps the row (for history) and cancels its pending reminders.
  app.delete('/subscriptions/:id', async (req, res) => {
    const existing = await findOwn(req);
    const sub = await repo.update(existing.id, { status: 'cancelled' });
    req.log.info({ subscriptionId: sub.id }, 'subscription cancelled');
    const reminders = await registrar.register(sub, req);
    res.json({ ...sub, reminders });
  });

  app.registrar = registrar;
  return finishApp(app);
}

module.exports = { createApp };
