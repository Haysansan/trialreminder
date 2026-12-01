const request = require('supertest');
const { createApp } = require('../src/app');
const seed = require('../src/seed');

function memoryRepo() {
  const apps = seed.map((a, i) => ({ id: i + 1, currency: 'USD', ...a }));
  return {
    ping: async () => {},
    list: async ({ category, q } = {}) => apps
      .filter((a) => !category || a.category === category)
      .filter((a) => !q || a.name.toLowerCase().includes(q.toLowerCase())),
    findByName: async (name) => apps.find((a) => a.name.toLowerCase() === name.toLowerCase()) || null,
    findById: async (id) => apps.find((a) => a.id === id) || null,
    findAlternatives: async (app) => apps
      .filter((a) => a.category === app.category && a.id !== app.id)
      .sort((x, y) => x.price - y.price),
    categories: async () => [...new Set(apps.map((a) => a.category))].sort(),
  };
}

describe('catalog-service', () => {
  let app;
  beforeEach(() => {
    delete process.env.INJECT_DELAY_MS;
    app = createApp({ repo: memoryRepo() });
  });

  test('GET /health returns ok', async () => {
    expect((await request(app).get('/health')).status).toBe(200);
  });

  test('lookup by name returns trial length and price', async () => {
    const res = await request(app).get('/catalog/apps').query({ name: 'netflix' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Netflix', trialDays: 30, price: 15.49, category: 'streaming' });
  });

  test('lookup of an unknown app returns 404', async () => {
    const res = await request(app).get('/catalog/apps').query({ name: 'Unknown App' });
    expect(res.status).toBe(404);
  });

  test('list can be filtered by category and search text', async () => {
    const music = await request(app).get('/catalog/apps').query({ category: 'music' });
    expect(music.body.length).toBeGreaterThan(0);
    expect(music.body.every((a) => a.category === 'music')).toBe(true);

    const search = await request(app).get('/catalog/apps').query({ q: 'spot' });
    expect(search.body.map((a) => a.name)).toEqual(['Spotify Premium']);
  });

  test('alternatives are in the same category, cheapest first, with the saving', async () => {
    const netflix = (await request(app).get('/catalog/apps').query({ name: 'Netflix' })).body;
    const res = await request(app).get(`/catalog/apps/${netflix.id}/alternatives`);
    expect(res.status).toBe(200);
    expect(res.body.every((a) => a.category === 'streaming' && a.name !== 'Netflix')).toBe(true);
    const prices = res.body.map((a) => a.price);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    expect(res.body[0].monthlySaving).toBeCloseTo(15.49 - res.body[0].price);
  });

  test('INJECT_DELAY_MS slows API responses but not /health', async () => {
    process.env.INJECT_DELAY_MS = '150';
    let start = Date.now();
    await request(app).get('/catalog/categories');
    expect(Date.now() - start).toBeGreaterThanOrEqual(140);

    start = Date.now();
    await request(app).get('/health');
    expect(Date.now() - start).toBeLessThan(140);
  });
});
