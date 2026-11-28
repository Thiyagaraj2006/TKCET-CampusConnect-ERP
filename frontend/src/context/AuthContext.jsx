import React, { useEffect, useState } from 'react';
import { apiFetch, clearLegacyTokens } from '../services/api';
import { AuthContext } from './hooks';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    clearLegacyTokens();
    const onUnauthorized = () => {
      clearLegacyTokens();
      setUser(null);
    };
    window.addEventListener('ccms:unauthorized', onUnauthorized);

    apiFetch('/auth/me', { skipUnauthorizedEvent: true })
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));

    return () => window.removeEventListener('ccms:unauthorized', onUnauthorized);
  }, []);

  async function login(identifier, password, remember = true) {
    const data = await apiFetch('/auth/login', {
      method: 'POST',
      body: { identifier, password, remember },
    });
    setUser(data.user);
    return data.user;
  }

  async function logout() {
    try {
      await apiFetch('/auth/logout', { method: 'POST', skipUnauthorizedEvent: true });
    } catch {
      // ignore
    }
    clearLegacyTokens();
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, setUser }}>
      {children}
    </AuthContext.Provider>
  );
}
