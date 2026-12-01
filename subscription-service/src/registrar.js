// Registers a subscription's reminders with the Notification Service.
// If that service is down, the subscription is still saved and its reminders
// are marked "pending"; a timer (server.js) retries them later.
const logger = require('./lib/logger');
const { signServiceToken } = require('./lib/auth');
const { ServiceUnavailableError } = require('./lib/errors');
const { buildReminders } = require('./reminders');

function createRegistrar({ repo, notificationClient }) {
  async function register(sub, req) {
    const log = req?.log || logger;
    const reminders = buildReminders(sub);
    try {
      const { status, data } = await notificationClient.post(
        '/reminders',
        {
          userId: sub.userId,
          subscriptionId: sub.id,
          subscriptionName: sub.name,
          targetDate: sub.trialEndsAt || sub.renewsAt,
          reminders,
        },
        { req, headers: { authorization: `Bearer ${signServiceToken('subscription-service')}` } },
      );
      if (status !== 200 && status !== 201) throw new Error(`notification-service responded ${status}`);
      await repo.setRemindersStatus(sub.id, 'scheduled');
      sub.remindersStatus = 'scheduled';
      log.info({ subscriptionId: sub.id, scheduled: data.scheduled }, 'reminders registered');
      return data.scheduled;
    } catch (err) {
      const msg = err instanceof ServiceUnavailableError
        ? 'notification-service unreachable, reminders marked pending'
        : 'could not register reminders, marked pending';
      log.error({ subscriptionId: sub.id, err: err.message }, msg);
      await repo.setRemindersStatus(sub.id, 'pending');
      sub.remindersStatus = 'pending';
      return 'pending';
    }
  }

  async function retryPending() {
    const pending = await repo.findPendingReminders(50);
    let done = 0;
    for (const sub of pending) {
      if ((await register(sub)) !== 'pending') done += 1;
    }
    if (pending.length) logger.info({ pending: pending.length, registered: done }, 'pending reminders retried');
    return { pending: pending.length, registered: done };
  }

  return { register, retryPending };
}

module.exports = { createRegistrar };
