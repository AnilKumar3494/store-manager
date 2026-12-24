import { Platform } from 'react-native';
import Constants from 'expo-constants';

/** API address: same machine for web, the dev machine's LAN address for phones/tablets. */
export function apiBase(): string {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  if (Platform.OS === 'web') return `http://${window.location.hostname}:3000`;
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:3000`;
}

// The signed-in device's token (lib/auth.tsx keeps it on the device and sets it here). Sent with every request.
let token: string | null = null;
export const setToken = (t: string | null) => { token = t; };
export const getToken = () => token;
/** A link opened outside api() (a picture, the printable invoice in a new tab) carries the token in the address. */
export const withToken = (url: string) => (token ? `${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}` : url);
// lib/auth.tsx listens: a 401 means the device is signed out (expired, signed out elsewhere, password reset)
const signedOut = new Set<() => void>();
export const onSignedOut = (f: () => void) => { signedOut.add(f); return () => { signedOut.delete(f); }; };

export class ApiError extends Error {
  constructor(public status: number, public data: any) {
    super(data?.error ?? `Request failed (${status})`);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiBase() + path, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers: { // no body, no content type (the server refuses an empty JSON body)
        ...(opts.body ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, { error: 'Cannot reach the server. Check your connection and try again.' });
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && token && !path.startsWith('/auth/login')) signedOut.forEach((f) => f());
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}
