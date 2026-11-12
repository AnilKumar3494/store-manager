import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

/** API address: same machine for web, the dev machine's LAN address for phones/tablets. */
export function apiBase(): string {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  if (Platform.OS === 'web') return `http://${window.location.hostname}:3000`;
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:3000`;
}

const KEY = 'oilstore_token';

export async function getToken(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') return window.localStorage.getItem(KEY);
    return await SecureStore.getItemAsync(KEY);
  } catch {
    return null;
  }
}

export async function setToken(t: string | null) {
  try {
    if (Platform.OS === 'web') {
      if (t) window.localStorage.setItem(KEY, t); else window.localStorage.removeItem(KEY);
    } else if (t) await SecureStore.setItemAsync(KEY, t);
    else await SecureStore.deleteItemAsync(KEY);
  } catch {}
}

export class ApiError extends Error {
  constructor(public status: number, public data: any) {
    super(data?.error ?? `Request failed (${status})`);
  }
}

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

export async function api<T = any>(path: string, opts: { method?: string; body?: any } = {}): Promise<T> {
  const token = await getToken();
  let res: Response;
  try {
    res = await fetch(apiBase() + path, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, { error: 'Cannot reach the server. Check your connection and try again.' });
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && path !== '/auth/login') onUnauthorized?.();
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}
