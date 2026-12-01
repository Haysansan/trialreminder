// In-memory stand-in for repo.js with the same rules: unique key per
// (subscription, type, sendAt), claim only from pending, one delivery row per
// channel. Each step is synchronous inside an async function, so a claim is
// atomic, like the single UPDATE ... WHERE status = 'pending' in MySQL.
function memoryRepo() {
  const reminders = [];
  const deliveries = [];
  const pushSubs = [];
  let nextId = 1;
  const key = (subscriptionId, type, sendAt) => `${subscriptionId}|${type}|${new Date(sendAt).toISOString()}`;
  const tick = () => new Promise((resolve) => setImmediate(resolve));

  return {
    reminders,
    deliveries,
    pushSubs,
    ping: async () => {},

    async registerReminders({ userId, subscriptionId, subscriptionName, targetDate, reminders: list }) {
      const keep = new Set();
      for (const r of list) {
        const k = key(subscriptionId, r.type, r.sendAt);
        keep.add(k);
        const existing = reminders.find((x) => key(x.subscriptionId, x.type, x.sendAt) === k);
        if (existing) {
          Object.assign(existing, { userId, subscriptionName, targetDate });
          if (existing.status === 'cancelled') existing.status = 'pending';
        } else {
          reminders.push({
            id: nextId++, userId, subscriptionId, subscriptionName, targetDate,
            type: r.type, sendAt: new Date(r.sendAt), status: 'pending', attempts: 0, lastError: null,
          });
        }
      }
      reminders
        .filter((x) => x.subscriptionId === subscriptionId && x.status === 'pending')
        .filter((x) => !keep.has(key(x.subscriptionId, x.type, x.sendAt)))
        .forEach((x) => { x.status = 'cancelled'; });
      return list.length;
    },

    async findDue(now) {
      await tick();
      return reminders.filter((r) => r.status === 'pending' && r.sendAt <= now).map((r) => ({ ...r }));
    },

    async claim(id) {
      await tick();
      const r = reminders.find((x) => x.id === id);
      if (r.status !== 'pending') return false;
      r.status = 'sending';
      return true;
    },

    async getDeliveredChannels(id) {
      return deliveries.filter((d) => d.reminderId === id).map((d) => d.channel);
    },

    async recordDelivery(reminderId, channel) {
      if (!deliveries.some((d) => d.reminderId === reminderId && d.channel === channel)) {
        deliveries.push({ reminderId, channel });
      }
    },

    async markSent(id) {
      reminders.find((x) => x.id === id).status = 'sent';
    },

    async release(id, error, maxAttempts) {
      const r = reminders.find((x) => x.id === id);
      if (r.status !== 'sending') return r.status;
      r.attempts += 1;
      r.lastError = error;
      r.status = r.attempts >= maxAttempts ? 'failed' : 'pending';
      return r.status;
    },

    async releaseStuck() { return 0; },
    async listForUser(userId) { return reminders.filter((r) => r.userId === userId); },
    async savePushSubscription(userId, sub) { pushSubs.push({ userId, ...sub }); },
    async getPushSubscriptions(userId) { return pushSubs.filter((p) => p.userId === userId); },
    async deletePushSubscription(endpoint) {
      const i = pushSubs.findIndex((p) => p.endpoint === endpoint);
      if (i >= 0) pushSubs.splice(i, 1);
    },
  };
}

module.exports = { memoryRepo };
