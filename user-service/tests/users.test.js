process.env.JWT_SECRET = 'test-secret';

const request = require('supertest');
const jwt = require('jsonwebtoken');
const { createApp } = require('../src/app');
const { signServiceToken } = require('../src/lib/auth');

function memoryRepo() {
  const users = [];
  return {
    users,
    ping: async () => {},
    findById: async (id) => users.find((u) => u.id === id) || null,
    findByEmail: async (email) => users.find((u) => u.email === email) || null,
    create: async ({ email, name, passwordHash }) => {
      if (users.some((u) => u.email === email)) return null;
      const user = { id: users.length + 1, email, name, passwordHash, emailOn: true, pushOn: true };
      users.push(user);
      return user;
    },
    updatePreferences: async (id, prefs) => {
      const user = users.find((u) => u.id === id);
      if (!user) return null;
      Object.assign(user, prefs);
      return user;
    },
  };
}

async function registerAndLogin(app, email = 'sok@mail.com') {
  await request(app).post('/users/register').send({ email, password: 'password123', name: 'Sok' });
  const res = await request(app).post('/users/login').send({ email, password: 'password123' });
  return res.body.token;
}

describe('user-service', () => {
  let repo;
  let app;

  beforeEach(() => {
    repo = memoryRepo();
    app = createApp({ repo, bcryptRounds: 4 });
  });

  test('GET /health returns ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  test('GET /metrics exposes Prometheus metrics', async () => {
    await request(app).get('/health');
    const res = await request(app).get('/metrics');
    expect(res.status).toBe(200);
    expect(res.text).toContain('http_requests_total');
  });

  test('register stores a hashed password, never the plain one', async () => {
    const res = await request(app)
      .post('/users/register')
      .send({ email: 'Sok@Mail.com', password: 'password123', name: 'Sok' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: 1, email: 'sok@mail.com', name: 'Sok' });
    expect(res.body.passwordHash).toBeUndefined();
    expect(repo.users[0].passwordHash).not.toBe('password123');
  });

  test('register rejects a short password and a duplicate email', async () => {
    const short = await request(app).post('/users/register').send({ email: 'a@b.com', password: 'short' });
    expect(short.status).toBe(400);

    await request(app).post('/users/register').send({ email: 'a@b.com', password: 'password123' });
    const dup = await request(app).post('/users/register').send({ email: 'a@b.com', password: 'password123' });
    expect(dup.status).toBe(409);
  });

  test('login returns a JWT signed with the shared secret', async () => {
    const token = await registerAndLogin(app);
    const payload = jwt.verify(token, 'test-secret');
    expect(payload.sub).toBe('1');
    expect(payload.email).toBe('sok@mail.com');
  });

  test('login with a wrong password returns 401', async () => {
    await registerAndLogin(app);
    const res = await request(app).post('/users/login').send({ email: 'sok@mail.com', password: 'wrong-password' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'invalid credentials' });
  });

  test('login with an unknown email returns 401', async () => {
    const res = await request(app).post('/users/login').send({ email: 'nobody@mail.com', password: 'password123' });
    expect(res.status).toBe(401);
  });

  test('GET /users/me requires a token', async () => {
    expect((await request(app).get('/users/me')).status).toBe(401);
    const token = await registerAndLogin(app);
    const res = await request(app).get('/users/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.email).toBe('sok@mail.com');
  });

  test('preferences can be updated and read by the Notification Service', async () => {
    const token = await registerAndLogin(app);
    const put = await request(app)
      .put('/users/me/preferences')
      .set('Authorization', `Bearer ${token}`)
      .send({ emailOn: true, pushOn: false });
    expect(put.status).toBe(200);

    const res = await request(app)
      .get('/users/1/preferences')
      .set('Authorization', `Bearer ${signServiceToken('notification-service')}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: 1, email: 'sok@mail.com', emailOn: true, pushOn: false });
  });

  test("a user cannot read another user's preferences", async () => {
    await registerAndLogin(app, 'first@mail.com');
    const token = await registerAndLogin(app, 'second@mail.com');
    const res = await request(app).get('/users/1/preferences').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  test('the request ID is passed through to the response', async () => {
    const res = await request(app).get('/health').set('x-request-id', 'req-7f3a');
    expect(res.headers['x-request-id']).toBe('req-7f3a');
  });
});
