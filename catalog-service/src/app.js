const { createBaseApp, finishApp } = require('./lib/base');
const { HttpError } = require('./lib/errors');

function createApp({ repo }) {
  const app = createBaseApp({ health: () => repo.ping() });

  // ?name=Netflix returns one app (used by the Subscription Service to pre-fill
  // price and trial length). Without name it returns a list, filtered by
  // ?category= and ?q= (search).
  app.get('/catalog/apps', async (req, res) => {
    const { name, category, q } = req.query;
    if (typeof name === 'string' && name.trim()) {
      const found = await repo.findByName(name.trim());
      if (!found) throw new HttpError(404, 'app not found');
      req.log.info({ name: found.name }, 'app found');
      return res.json(found);
    }
    return res.json(await repo.list({
      category: typeof category === 'string' ? category : undefined,
      q: typeof q === 'string' ? q : undefined,
    }));
  });

  app.get('/catalog/categories', async (req, res) => {
    res.json(await repo.categories());
  });

  app.get('/catalog/apps/:id', async (req, res) => {
    const found = await repo.findById(Number(req.params.id));
    if (!found) throw new HttpError(404, 'app not found');
    res.json(found);
  });

  // Similar apps in the same category, cheapest first.
  app.get('/catalog/apps/:id/alternatives', async (req, res) => {
    const found = await repo.findById(Number(req.params.id));
    if (!found) throw new HttpError(404, 'app not found');
    const alternatives = await repo.findAlternatives(found);
    res.json(alternatives.map((alt) => ({ ...alt, monthlySaving: Number((found.price - alt.price).toFixed(2)) })));
  });

  return finishApp(app);
}

module.exports = { createApp };
