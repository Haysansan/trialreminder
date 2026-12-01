'use client';

import { useState } from 'react';
import { api, setToken } from '../lib/api';

export default function AuthForm({ onLoggedIn }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const update = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'register') await api('/users/register', { method: 'POST', body: form });
      const { token } = await api('/users/login', {
        method: 'POST',
        body: { email: form.email, password: form.password },
      });
      setToken(token);
      onLoggedIn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card narrow">
      <p className="lead">
        Add your free trials and subscriptions. We remind you by email and push 3 days and 1 day
        before you are charged, and show what you spend each month.
      </p>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'login'} onClick={() => setMode('login')}>Log in</button>
        <button type="button" role="tab" aria-selected={mode === 'register'} onClick={() => setMode('register')}>Create account</button>
      </div>
      <form onSubmit={submit} className="stack">
        {mode === 'register' && (
          <label>Name<input value={form.name} onChange={update('name')} autoComplete="name" /></label>
        )}
        <label>Email<input type="email" required value={form.email} onChange={update('email')} autoComplete="email" /></label>
        <label>
          Password
          <input
            type="password"
            required
            minLength={8}
            value={form.password}
            onChange={update('password')}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>
          {mode === 'login' ? 'Log in' : 'Create account'}
        </button>
      </form>
    </section>
  );
}
