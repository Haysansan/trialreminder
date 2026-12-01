'use client';

import { useEffect, useState } from 'react';
import { getToken, setToken } from '../lib/api';
import AuthForm from '../components/AuthForm';
import Dashboard from '../components/Dashboard';

export default function Home() {
  const [loggedIn, setLoggedIn] = useState(null);

  useEffect(() => {
    setLoggedIn(Boolean(getToken()));
  }, []);

  if (loggedIn === null) return null;

  return (
    <main>
      <header className="top">
        <h1>TrialReminder</h1>
        {loggedIn && (
          <button type="button" className="link" onClick={() => { setToken(null); setLoggedIn(false); }}>
            Log out
          </button>
        )}
      </header>
      {loggedIn
        ? <Dashboard onLoggedOut={() => setLoggedIn(false)} />
        : <AuthForm onLoggedIn={() => setLoggedIn(true)} />}
    </main>
  );
}
