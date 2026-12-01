const cron = require('node-cron');
const logger = require('./lib/logger');
const { createPool, initSchema } = require('./lib/db');
const { createClient } = require('./lib/httpClient');
const { schema, createRepo } = require('./repo');
const { createProcessor } = require('./processor');
const { createMailer, createPush } = require('./channels');
const { createApp } = require('./app');

async function main() {
  const pool = createPool();
  await initSchema(pool, schema);

  const repo = createRepo(pool);
  const push = createPush();
  const processor = createProcessor({
    repo,
    push,
    mailer: createMailer(),
    userClient: createClient({ name: 'user-service', baseUrl: process.env.USER_URL || 'http://user-service:3001' }),
  });
  const app = createApp({ repo, processor, push });

  // node-cron timer: every 5 minutes by default.
  const task = cron.schedule(process.env.REMINDER_CRON || '*/5 * * * *', async () => {
    try {
      const released = await repo.releaseStuck(10);
      if (released) logger.warn({ released }, 'released reminders stuck in sending');
      await processor.processDue({ trigger: 'timer' });
    } catch (err) {
      logger.error({ err: err.message }, 'timer run failed');
    }
  });

  const port = Number(process.env.PORT || 3004);
  const server = app.listen(port, () => logger.info({ port, push: push.enabled }, 'notification-service listening'));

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
