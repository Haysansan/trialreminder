const cron = require('node-cron');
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
    catalogClient: createClient({
      name: 'catalog-service',
      baseUrl: process.env.CATALOG_URL || 'http://catalog-service:3003',
    }),
    notificationClient: createClient({
      name: 'notification-service',
      baseUrl: process.env.NOTIFICATION_URL || 'http://notification-service:3004',
    }),
  });

  // Retry reminders that could not be registered while Notification was down.
  const task = cron.schedule(process.env.RETRY_CRON || '* * * * *', () => {
    app.registrar.retryPending().catch((err) => logger.error({ err: err.message }, 'pending reminder retry failed'));
  });

  const port = Number(process.env.PORT || 3002);
  const server = app.listen(port, () => logger.info({ port }, 'subscription-service listening'));

  const shutdown = () => {
    logger.info('shutting down');
    task.stop();
    server.close(() => pool.end().finally(() => process.exit(0)));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
