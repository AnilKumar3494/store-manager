// Who is signed in on this device (dev-logins). The token is kept on the device (browsers: localStorage, phones:
// AsyncStorage) and sent with every request (lib/api.ts). A 401 from the server signs the device out.
// Roles: admin sees everything; manager does the day-to-day work (see apps/api/src/auth.ts for the rules).
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import { api, onSignedOut, setToken } from './api';
import { setDraftOwner } from './drafts';
import { colors } from './theme';
import { Btn, Txt } from './ui';

export interface User { id: number; username: string; name: string | null; role: 'admin' | 'manager'; phone?: string | null }

const KEY = 'oilstore.session';
const web = Platform.OS === 'web' && typeof window !== 'undefined' && !!window.localStorage;
const load = async () => (web ? window.localStorage.getItem(KEY) : AsyncStorage.getItem(KEY).catch(() => null));
const save = async (t: string | null) => {
  if (web) { if (t) window.localStorage.setItem(KEY, t); else window.localStorage.removeItem(KEY); return; }
  await (t ? AsyncStorage.setItem(KEY, t) : AsyncStorage.removeItem(KEY)).catch(() => {});
};

interface Auth {
  user: User | null; loading: boolean; isAdmin: boolean;
  signIn: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** set when the server signed the device out (shown on the sign-in screen) */
  notice: string;
}
const Ctx = createContext<Auth>({ user: null, loading: true, isAdmin: false, signIn: async () => {}, signOut: async () => {}, notice: '' });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');

  const become = useCallback((u: User | null) => { setUser(u); setDraftOwner(u?.id ?? null); }, []);

  // opening the app: the device's saved sign-in, checked with the server
  useEffect(() => {
    let off = false;
    (async () => {
      const t = await load();
      if (t) {
        setToken(t);
        try { const r = await api<{ user: User }>('/auth/me'); if (!off) become(r.user); } catch (e: any) {
          if (e?.status === 401) { setToken(null); await save(null); }
          else if (!off) setNotice(e?.message ?? 'Cannot reach the server.');
        }
      }
      if (!off) setLoading(false);
    })();
    return () => { off = true; };
  }, []);

  // signed out by the server (expired, password reset, made inactive, signed out elsewhere)
  useEffect(() => onSignedOut(() => {
    setToken(null); save(null); become(null); qc.clear();
    setNotice('You have been signed out. Please sign in again.');
  }), []);

  const signIn = useCallback(async (username: string, password: string) => {
    const r = await api<{ token: string; user: User }>('/auth/login', { method: 'POST', body: { username, password } });
    setToken(r.token); await save(r.token); qc.clear(); setNotice(''); become(r.user);
  }, []);

  const signOut = useCallback(async () => {
    try { await api('/auth/logout', { method: 'POST', body: {} }); } catch { /* signed out on this device anyway */ }
    setToken(null); await save(null); qc.clear(); setNotice(''); become(null);
  }, []);

  return <Ctx.Provider value={{ user, loading, isAdmin: user?.role === 'admin', signIn, signOut, notice }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

/**
 * "Save anyway" (take stock below zero): an admin gets the button; a manager is told to ask an admin, because the
 * server refuses it from a manager (403).
 */
export function SaveAnyway({ loading, onPress, label = 'Save anyway' }: { loading?: boolean; onPress: () => void; label?: string }) {
  const { isAdmin } = useAuth();
  if (isAdmin) return <Btn small kind="danger" label={label} loading={loading} onPress={onPress} />;
  return <Txt color={colors.warn}>Only an admin can save stock below zero. Change the quantities, or ask an admin to save it.</Txt>;
}
