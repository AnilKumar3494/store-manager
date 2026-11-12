// AUTHENTICATION IS DISABLED for now: the app always acts as the Store Manager.
// The login / roles version lives on the `auth-roles` git branch.
import React, { createContext, useContext } from 'react';

export interface User { id: number; username: string; name: string | null; role: 'admin' | 'store_manager' }

interface Ctx {
  user: User;
  can: (a: string) => boolean;
  isAdmin: boolean; // true = every action is allowed and posts immediately
}

const user: User = { id: 1, username: 'store', name: 'Store Manager', role: 'admin' };
const value: Ctx = { user, can: () => true, isAdmin: true };

const AuthCtx = createContext<Ctx>(value);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
