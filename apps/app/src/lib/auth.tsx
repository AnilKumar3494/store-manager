import React, { createContext, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { can, type Action } from '@oilstore/shared';
import { api, getToken, setToken, setUnauthorizedHandler } from './api';

export interface User { id: number; username: string; name: string | null; role: 'admin' | 'store_manager' }

interface Ctx {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  can: (a: Action) => boolean;
  isAdmin: boolean;
}

const AuthCtx = createContext<Ctx>(null as any);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  const logout = async () => {
    await setToken(null);
    setUser(null);
    qc.clear();
  };

  useEffect(() => {
    setUnauthorizedHandler(() => { logout(); });
    (async () => {
      if (await getToken()) {
        try { setUser(await api('/auth/me')); } catch { await setToken(null); }
      }
      setLoading(false);
    })();
  }, []);

  const login = async (username: string, password: string) => {
    const r = await api('/auth/login', { body: { username, password } });
    await setToken(r.token);
    setUser(r.user);
  };

  return (
    <AuthCtx.Provider value={{
      user, loading, login, logout,
      can: (a) => can(user?.role, a),
      isAdmin: user?.role === 'admin',
    }}>
      {children}
    </AuthCtx.Provider>
  );
}
