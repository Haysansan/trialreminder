const bcrypt = require('bcryptjs');
const { createBaseApp, finishApp } = require('./lib/base');
const { HttpError } = require('./lib/errors');
const { requireAuth, signUserToken } = require('./lib/auth');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    emailOn: user.emailOn,
    pushOn: user.pushOn,
  };
}

function createApp({ repo, bcryptRounds = 10 }) {
  const app = createBaseApp({ health: () => repo.ping() });
  // Compared against when the email is unknown, so both cases take the same time.
  const dummyHash = bcrypt.hashSync('not-a-real-password', bcryptRounds);

  app.post('/users/register', async (req, res) => {
    const { email, password, name = '' } = req.body || {};
    if (typeof email !== 'string' || !EMAIL.test(email)) throw new HttpError(400, 'a valid email is required');
    if (typeof password !== 'string' || password.length < 8) {
      throw new HttpError(400, 'password must be at least 8 characters');
    }
    if (typeof name !== 'string' || name.length > 100) throw new HttpError(400, 'name is too long');

    const passwordHash = await bcrypt.hash(password, bcryptRounds);
    const user = await repo.create({ email: email.trim().toLowerCase(), name: name.trim(), passwordHash });
    if (!user) throw new HttpError(409, 'email already registered');

    req.log.info({ userId: user.id }, 'user registered');
    res.status(201).json(publicUser(user));
  });

  app.post('/users/login', async (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      throw new HttpError(400, 'email and password are required');
    }
    const user = await repo.findByEmail(email.trim().toLowerCase());
    const ok = await bcrypt.compare(password, user ? user.passwordHash : dummyHash);
    if (!user || !ok) {
      req.log.warn({ userId: user?.id }, 'login failed');
      throw new HttpError(401, 'invalid credentials');
    }
    req.log.info({ userId: user.id }, 'login ok, token issued');
    res.json({ token: signUserToken(user), expiresIn: '1h', user: publicUser(user) });
  });

  app.get('/users/me', requireAuth, async (req, res) => {
    const user = await repo.findById(Number(req.user.id));
    if (!user) throw new HttpError(404, 'user not found');
    res.json(publicUser(user));
  });

  app.put('/users/me/preferences', requireAuth, async (req, res) => {
    const { emailOn, pushOn } = req.body || {};
    if (typeof emailOn !== 'boolean' || typeof pushOn !== 'boolean') {
      throw new HttpError(400, 'emailOn and pushOn must be true or false');
    }
    const user = await repo.updatePreferences(Number(req.user.id), { emailOn, pushOn });
    if (!user) throw new HttpError(404, 'user not found');
    res.json(publicUser(user));
  });

  // Used by the Notification Service (service token) to know where to send a reminder.
  app.get('/users/:id/preferences', requireAuth, async (req, res) => {
    if (req.user.role !== 'service' && String(req.user.id) !== req.params.id) {
      throw new HttpError(403, 'forbidden');
    }
    const user = await repo.findById(Number(req.params.id));
    if (!user) throw new HttpError(404, 'user not found');
    res.json({ userId: user.id, email: user.email, emailOn: user.emailOn, pushOn: user.pushOn });
  });

  return finishApp(app);
}

module.exports = { createApp };
