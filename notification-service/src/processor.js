// Sends due reminders. Used by the node-cron timer and by POST
// /notifications/send-now. Safe to run twice at the same time: see claim().
const logger = require('./lib/logger');
const { signServiceToken } = require('./lib/auth');

function buildMessage(reminder) {
  const days = Number((reminder.type.match(/_(\d+)d$/) || [])[1]);
  const when = days === 1 ? 'tomorrow' : `in ${days} days`;
  const isTrial = reminder.type.startsWith('trial_end');
  const title = isTrial
    ? `${reminder.subscriptionName} trial ends ${when}`
    : `${reminder.subscriptionName} renews ${when}`;
  const date = reminder.targetDate ? ` on ${reminder.targetDate}` : '';
  const body = isTrial
    ? `Your free trial of ${reminder.subscriptionName} ends ${when}${date}. Cancel before then if you do not want to be charged.`
    : `${reminder.subscriptionName} renews ${when}${date}. Cancel before then if you no longer use it.`;
  return { title, body };
}

function createProcessor({ repo, userClient, mailer, push, maxAttempts = 3, now = () => new Date() }) {
  async function sendOne(reminder, log) {
    const { status, data: prefs } = await userClient.get(`/users/${reminder.userId}/preferences`, {
      headers: { authorization: `Bearer ${signServiceToken('notification-service')}` },
    });
    if (status !== 200) throw new Error(`user-service responded ${status}`);

    const message = buildMessage(reminder);
    const delivered = new Set(await repo.getDeliveredChannels(reminder.id));
    const errors = [];

    // Delivery record per channel: a retry only resends the channel that failed.
    if (prefs.emailOn && !delivered.has('email')) {
      if (!prefs.email) {
        errors.push('email: no email address available');
      } else {
        try {
          await mailer.send({ to: prefs.email, subject: message.title, text: message.body });
          await repo.recordDelivery(reminder.id, 'email');
          log.info({ reminderId: reminder.id, channel: 'email' }, 'reminder delivered');
        } catch (err) {
          errors.push(`email: ${err.message}`);
        }
      }
    }

    if (prefs.pushOn && push.enabled && !delivered.has('push')) {
      const targets = await repo.getPushSubscriptions(reminder.userId);
      if (targets.length) {
        try {
          const sent = await push.send(targets, message, (endpoint) => repo.deletePushSubscription(endpoint));
          if (sent > 0) {
            await repo.recordDelivery(reminder.id, 'push');
            log.info({ reminderId: reminder.id, channel: 'push' }, 'reminder delivered');
          }
        } catch (err) {
          errors.push(`push: ${err.message}`);
        }
      }
    }

    if (errors.length) throw new Error(errors.join('; '));
    await repo.markSent(reminder.id);
  }

  async function processDue({ trigger = 'timer', reqId } = {}) {
    const log = logger.child({ trigger, ...(reqId ? { reqId } : {}) });
    const summary = { due: 0, sent: 0, skipped: 0, failed: 0 };
    const due = await repo.findDue(now());
    summary.due = due.length;

    for (const reminder of due) {
      if (!(await repo.claim(reminder.id))) {
        log.info({ reminderId: reminder.id }, 'already claimed, skipping');
        summary.skipped += 1;
        continue;
      }
      try {
        await sendOne(reminder, log);
        summary.sent += 1;
      } catch (err) {
        const status = await repo.release(reminder.id, err.message, maxAttempts);
        log.error({ reminderId: reminder.id, err: err.message, status }, 'reminder send failed');
        summary.failed += 1;
      }
    }
    if (due.length) log.info(summary, 'due reminders processed');
    return summary;
  }

  return { processDue };
}

module.exports = { createProcessor, buildMessage };
