import type { FastifyReply, FastifyRequest } from 'fastify';
import { can, type Action, type Role } from '@oilstore/shared';

export interface AuthUser { id: number; username: string; name: string | null; role: Role }

declare module '@fastify/jwt' {
  interface FastifyJWT { payload: AuthUser; user: AuthUser }
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  try {
    await req.jwtVerify();
  } catch {
    return reply.code(401).send({ error: 'Not signed in' });
  }
}

export function requireCan(action: Action) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    await requireAuth(req, reply);
    if (reply.sent) return;
    if (!can(req.user.role, action)) return reply.code(403).send({ error: 'Not allowed' });
  };
}

/** SQL fragment: show super admin as plain "Admin" so that role is never visible. */
export const USER_NAME_SQL = (alias: string) =>
  `CASE WHEN ${alias}.role='super_admin' THEN 'Admin' ELSE COALESCE(${alias}.name, ${alias}.username) END`;
