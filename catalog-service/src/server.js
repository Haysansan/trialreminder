const logger = require('./lib/logger');
const { createPool, initSchema } = require('./lib/db');
const { schema, createRepo } = require('./repo');
const { createApp } = require('./app');

async function main() {
  const pool = createPool();
  await initSchema(pool, schema);
  const repo = createRepo(pool);
  await repo.seed();

  const app = createApp({ repo });
  const port = Number(process.env.PORT || 3003);
  const server = app.listen(port, () => {
    logger.info({ port, injectDelayMs: Number(process.env.INJECT_DELAY_MS || 0) }, 'catalog-service listening');
  });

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
