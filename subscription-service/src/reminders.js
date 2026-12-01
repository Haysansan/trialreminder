// Works out when reminders should be sent for a subscription: 3 days and
// 1 day before the trial ends (or before the renewal if there is no trial).
// REMINDER_HOUR_UTC defaults to 2, which is 09:00 in Cambodia (UTC+7).
const DAYS_BEFORE = [3, 1];

function buildReminders(sub, now = new Date()) {
  if (sub.status === 'cancelled') return [];
  let kind = null;
  if (sub.trialEndsAt) kind = 'trial_end';
  else if (sub.renewsAt) kind = 'renewal';
  if (!kind) return [];

  const hour = Number(process.env.REMINDER_HOUR_UTC ?? 2);
  const target = kind === 'trial_end' ? sub.trialEndsAt : sub.renewsAt;
  const [y, m, d] = target.split('-').map(Number);

  return DAYS_BEFORE
    .map((days) => ({ type: `${kind}_${days}d`, sendAt: new Date(Date.UTC(y, m - 1, d - days, hour)) }))
    .filter((r) => r.sendAt > now)
    .map((r) => ({ type: r.type, sendAt: r.sendAt.toISOString() }));
}

module.exports = { buildReminders, DAYS_BEFORE };
