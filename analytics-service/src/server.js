const logger = require('./lib/logger');
const { createPool, initSchema } = require('./lib/db');
const { createClient } = require('./lib/httpClient');
const { schema, createRepo } = require('./repo');
const { createApp } = require('./app');

async function main() {
  const pool = createPool();
  await initSchema(pool, schema);

  const app = createApp({
    repo: createRepo(pool),
    subscriptionClient: createClient({
      name: 'subscription-service',
      baseUrl: process.env.SUBSCRIPTION_URL || 'http://subscription-service:3002',
    }),
    ttlMinutes: Number(process.env.SUMMARY_TTL_MINUTES || 10),
  });

  const port = Number(process.env.PORT || 3005);
  const server = app.listen(port, () => logger.info({ port }, 'analytics-service listening'));

  const shutdown = () => {
    logger.info('shutting down');
    server.close(() => pool.end().finally(() => process.exit(0)));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
