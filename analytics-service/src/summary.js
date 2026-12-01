// Spending summary from a user's subscriptions. Billing cycles are
// normalised to monthly. "Money at risk" is what active trials ending within
// the next 7 days will charge if they are not cancelled.
const RISK_WINDOW_DAYS = 7;
const round = (n) => Math.round(n * 100) / 100;

function monthlyCost(sub) {
  return sub.cycle === 'yearly' ? sub.price / 12 : sub.price;
}

function computeSummary(subscriptions, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const active = subscriptions.filter((s) => s.status !== 'cancelled');
  const riskEnd = new Date(`${today}T00:00:00Z`);
  riskEnd.setUTCDate(riskEnd.getUTCDate() + RISK_WINDOW_DAYS);
  const riskEndDate = riskEnd.toISOString().slice(0, 10);

  const byCategory = {};
  let totalMonthly = 0;
  for (const sub of active) {
    const cost = monthlyCost(sub);
    totalMonthly += cost;
    byCategory[sub.category] = (byCategory[sub.category] || 0) + cost;
  }

  const trialsEndingSoon = active
    .filter((s) => s.trialEndsAt && s.trialEndsAt >= today && s.trialEndsAt <= riskEndDate)
    .map((s) => ({ id: s.id, name: s.name, trialEndsAt: s.trialEndsAt, price: s.price }))
    .sort((a, b) => a.trialEndsAt.localeCompare(b.trialEndsAt));

  return {
    totalMonthly: round(totalMonthly),
    totalYearly: round(totalMonthly * 12),
    activeCount: active.length,
    moneyAtRisk: round(trialsEndingSoon.reduce((sum, t) => sum + t.price, 0)),
    trialsEndingSoon,
    byCategory: Object.entries(byCategory)
      .map(([category, monthly]) => ({ category, monthly: round(monthly) }))
      .sort((a, b) => b.monthly - a.monthly),
  };
}

module.exports = { computeSummary, monthlyCost };
