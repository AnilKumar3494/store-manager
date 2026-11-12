// AUTHENTICATION IS DISABLED for now. Every request acts as the single Store Manager.
// The full login / roles / approvals version lives on the `auth-roles` git branch.
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Action, Role } from '@oilstore/shared';

export interface AuthUser { id: number; username: string; name: string | null; role: Role }

// Role 'admin' only means "every action is allowed", so entries post straight away.
export const DEFAULT_USER: AuthUser = { id: 1, username: 'store', name: 'Store Manager', role: 'admin' };

declare module 'fastify' {
  interface FastifyRequest { user: AuthUser }
}

export async function requireAuth(_req: FastifyRequest, _reply: FastifyReply) {}

export function requireCan(_action: Action) {
  return async (_req: FastifyRequest, _reply: FastifyReply) => {};
}

export const USER_NAME_SQL = (alias: string) => `COALESCE(${alias}.name, ${alias}.username)`;
