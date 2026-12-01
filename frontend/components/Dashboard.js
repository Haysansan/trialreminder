'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, money } from '../lib/api';
import { enablePush } from '../lib/push';

const EMPTY_FORM = { name: '', price: '', cycle: 'monthly', trialEndsAt: '', renewsAt: '', startTrial: false };

function daysUntil(date) {
  if (!date) return null;
  const ms = new Date(`${date}T00:00:00Z`) - new Date(new Date().toISOString().slice(0, 10));
  return Math.round(ms / 86400000);
}

export default function Dashboard({ onLoggedOut }) {
  const [subs, setSubs] = useState([]);
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState('');
  const [catalog, setCatalog] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [prefs, setPrefs] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [alternatives, setAlternatives] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handle = useCallback((err) => {
    if (err.status === 401) return onLoggedOut();
    setError(err.requestId ? `${err.message} (request ${err.requestId})` : err.message);
  }, [onLoggedOut]);

  const load = useCallback(async () => {
    setError('');
    try {
      setSubs(await api('/subscriptions'));
    } catch (err) {
      handle(err);
    }
    try {
      setSummary(await api('/analytics/summary'));
      setSummaryError('');
    } catch (err) {
      setSummaryError(err.message);
    }
    api('/notifications/reminders').then(setReminders).catch(() => setReminders([]));
  }, [handle]);

  useEffect(() => {
    load();
    api('/catalog/apps').then(setCatalog).catch(() => setCatalog([]));
    api('/users/me').then(setPrefs).catch(handle);
  }, [load, handle]);

  const catalogMatch = catalog.find((a) => a.name.toLowerCase() === form.name.trim().toLowerCase());

  async function addSubscription(e) {
    e.preventDefault();
    setMessage('');
    const body = { name: form.name, cycle: form.cycle, startTrial: form.startTrial };
    if (form.price !== '') body.price = Number(form.price);
    if (form.trialEndsAt) body.trialEndsAt = form.trialEndsAt;
    if (form.renewsAt) body.renewsAt = form.renewsAt;
    try {
      const created = await api('/subscriptions', { method: 'POST', body });
      setMessage(created.reminders === 'pending'
        ? `${created.name} saved. Reminders will be scheduled when the notification service is back.`
        : `${created.name} saved with ${created.reminders} reminder(s).`);
      setForm(EMPTY_FORM);
      load();
    } catch (err) {
      handle(err);
    }
  }

  async function cancel(sub) {
    if (!window.confirm(`Mark ${sub.name} as cancelled? Its reminders will stop.`)) return;
    try {
      await api(`/subscriptions/${sub.id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      handle(err);
    }
  }

  async function showAlternatives(sub) {
    const app = catalog.find((a) => a.id === sub.catalogAppId || a.name === sub.name);
    if (!app) {
      setAlternatives({ for: sub.name, list: [] });
      return;
    }
    try {
      setAlternatives({ for: sub.name, list: await api(`/catalog/apps/${app.id}/alternatives`) });
    } catch (err) {
      handle(err);
    }
  }

  async function savePrefs(next) {
    try {
      setPrefs(await api('/users/me/preferences', { method: 'PUT', body: next }));
    } catch (err) {
      handle(err);
    }
  }

  async function turnOnPush() {
    try {
      await enablePush();
      setMessage('Push notifications are on for this browser.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function sendNow() {
    try {
      const r = await api('/notifications/send-now', { method: 'POST' });
      setMessage(`Send now: ${r.due} due, ${r.sent} sent, ${r.skipped} skipped, ${r.failed} failed.`);
      load();
    } catch (err) {
      handle(err);
    }
  }

  const active = subs.filter((s) => s.status !== 'cancelled');
  const cancelled = subs.filter((s) => s.status === 'cancelled');

  return (
    <>
      {error && <p className="error banner" role="alert">{error}</p>}
      {message && <p className="ok banner">{message}</p>}

      <section className="grid stats" aria-label="Spending summary">
        {summary ? (
          <>
            <div className="card stat"><span>Per month</span><strong>{money(summary.totalMonthly)}</strong></div>
            <div className="card stat"><span>Per year</span><strong>{money(summary.totalYearly)}</strong></div>
            <div className="card stat"><span>Active</span><strong>{summary.activeCount}</strong></div>
            <div className={`card stat ${summary.moneyAtRisk > 0 ? 'risk' : ''}`}>
              <span>Money at risk (trials ending in 7 days)</span><strong>{money(summary.moneyAtRisk)}</strong>
            </div>
            {summary.stale && (
              <p className="muted full">Showing saved figures from {new Date(summary.computedAt).toLocaleString()}; live data is unavailable.</p>
            )}
          </>
        ) : (
          <p className="muted full">{summaryError ? `Spending summary unavailable: ${summaryError}` : 'Loading summary…'}</p>
        )}
      </section>

      {summary?.byCategory?.length > 0 && (
        <section className="card">
          <h2>Spending by category (per month)</h2>
          <ul className="bars">
            {summary.byCategory.map((c) => (
              <li key={c.category}>
                <span className="bar-label">{c.category}</span>
                <span className="bar" style={{ width: `${Math.max(4, (c.monthly / summary.totalMonthly) * 100)}%` }} />
                <span className="bar-value">{money(c.monthly)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h2>Add a subscription or free trial</h2>
        <form onSubmit={addSubscription} className="form-grid">
          <label>
            App
            <input list="catalog" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Netflix" />
            <datalist id="catalog">{catalog.map((a) => <option key={a.id} value={a.name} />)}</datalist>
          </label>
          <label>
            Price (USD)
            <input type="number" min="0" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })}
              placeholder={catalogMatch ? String(catalogMatch.price) : '0.00'} />
          </label>
          <label>
            Billing
            <select value={form.cycle} onChange={(e) => setForm({ ...form, cycle: e.target.value })}>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </label>
          <label>
            Trial ends
            <input type="date" value={form.trialEndsAt} onChange={(e) => setForm({ ...form, trialEndsAt: e.target.value })} />
          </label>
          <label>
            Next renewal
            <input type="date" value={form.renewsAt} onChange={(e) => setForm({ ...form, renewsAt: e.target.value })} />
          </label>
          {catalogMatch?.trialDays > 0 && !form.trialEndsAt && (
            <label className="check">
              <input type="checkbox" checked={form.startTrial} onChange={(e) => setForm({ ...form, startTrial: e.target.checked })} />
              Starting the {catalogMatch.trialDays}-day free trial today
            </label>
          )}
          <button type="submit" className="primary">Add</button>
        </form>
        {catalogMatch && (
          <p className="muted">From the catalog: {catalogMatch.category}, {money(catalogMatch.price)} {catalogMatch.cycle}
            {catalogMatch.trialDays ? `, ${catalogMatch.trialDays}-day trial` : ', no free trial'}.</p>
        )}
      </section>

      <section className="card">
        <h2>Your subscriptions</h2>
        {active.length === 0 ? <p className="muted">Nothing yet. Add your first one above.</p> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>App</th><th>Price</th><th>Trial ends</th><th>Renews</th><th>Reminders</th><th /></tr>
              </thead>
              <tbody>
                {active.map((s) => {
                  const d = daysUntil(s.trialEndsAt);
                  return (
                    <tr key={s.id}>
                      <td><strong>{s.name}</strong><br /><span className="muted">{s.category}</span></td>
                      <td>{money(s.price)}<span className="muted">/{s.cycle === 'yearly' ? 'yr' : 'mo'}</span></td>
                      <td>{s.trialEndsAt ? <>{s.trialEndsAt}{d !== null && d >= 0 && <span className={d <= 3 ? 'tag warn' : 'tag'}>{d === 0 ? 'today' : `${d} d`}</span>}</> : '—'}</td>
                      <td>{s.renewsAt || '—'}</td>
                      <td>{s.remindersStatus === 'pending' ? <span className="tag warn">pending</span> : s.remindersStatus}</td>
                      <td className="actions">
                        <button type="button" onClick={() => showAlternatives(s)}>Cheaper options</button>
                        <button type="button" onClick={() => cancel(s)}>Cancelled it</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {cancelled.length > 0 && <p className="muted">Cancelled: {cancelled.map((s) => s.name).join(', ')}</p>}
      </section>

      {alternatives && (
        <section className="card">
          <h2>Alternatives to {alternatives.for}</h2>
          {alternatives.list.length === 0 ? <p className="muted">No similar apps in the catalog.</p> : (
            <ul className="plain">
              {alternatives.list.map((a) => (
                <li key={a.id}>
                  <strong>{a.name}</strong> {money(a.price)}/{a.cycle === 'yearly' ? 'yr' : 'mo'}
                  {a.monthlySaving > 0 && <span className="tag good">save {money(a.monthlySaving)}/mo</span>}
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="link" onClick={() => setAlternatives(null)}>Close</button>
        </section>
      )}

      <section className="grid two">
        <div className="card">
          <h2>Notifications</h2>
          {prefs && (
            <div className="stack">
              <label className="check">
                <input type="checkbox" checked={prefs.emailOn} onChange={(e) => savePrefs({ emailOn: e.target.checked, pushOn: prefs.pushOn })} />
                Email reminders to {prefs.email}
              </label>
              <label className="check">
                <input type="checkbox" checked={prefs.pushOn} onChange={(e) => savePrefs({ emailOn: prefs.emailOn, pushOn: e.target.checked })} />
                Push reminders
              </label>
              <button type="button" onClick={turnOnPush}>Turn on push in this browser</button>
              <button type="button" onClick={sendNow}>Send due reminders now (demo)</button>
            </div>
          )}
        </div>
        <div className="card">
          <h2>Upcoming reminders</h2>
          {reminders.length === 0 ? <p className="muted">No reminders yet.</p> : (
            <ul className="plain">
              {reminders.slice(0, 8).map((r) => (
                <li key={r.id}>
                  {r.subscriptionName}: {new Date(r.sendAt).toLocaleString()} <span className="tag">{r.status}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}
