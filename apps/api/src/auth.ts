// Logins and roles (dev-logins). Every route needs a signed-in user except /health and /auth/login.
// Roles: admin = everything (approvals, users, money, sales reports, saving stock below zero, prices / GST / discounts /
// our business, making master items active or inactive); manager = the day-to-day work without those (ROLE RULES below).
// The rules are enforced here, on the server; the app only hides what a role cannot use.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ROLES, type Role } from '@oilstore/shared';
import { audit, current, pool, tx, type Db } from './db.js';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export interface AuthUser { id: number; username: string; name: string | null; role: Role; session_id: number }

export const currentUser = () => current.getStore()?.user as AuthUser | undefined;

declare module 'fastify' {
  interface FastifyRequest { user?: AuthUser }
}

const SESSION_DAYS = 30; // signed in on a device for 30 days after its last use
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** "scrypt$<salt hex>$<hash hex>" */
export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${(await scrypt(pw, salt, 64)).toString('hex')}`;
}
export async function checkPassword(pw: string, stored: string | null | undefined) {
  const [kind, salt, hash] = String(stored ?? '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const got = await scrypt(pw, Buffer.from(salt, 'hex'), 64);
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

const USER_COLS = `u.id, u.username, u.name, u.role, u.phone, u.active, u.created_at, u.last_seen_at`;
const isBlank = (v: any) => v === undefined || v === null || String(v).trim() === '';
const clean = (v: any) => (isBlank(v) ? null : String(v).trim());
export const isAdmin = (req: FastifyRequest) => req.user?.role === 'admin';

// ---- role rules ----
/** Routes only an admin may use (anything else is open to every signed-in user). */
function adminOnly(method: string, path: string, query: any) {
  if (path.startsWith('/users')) return true;
  if (path.startsWith('/activity')) return true; // the activity log (dev-activity-log)
  if (path.startsWith('/closing/') && method === 'POST') return true;
  if (path.startsWith('/notifications')) return true; // admin notifications (dev-notifications) // closing or reopening a day (dev-daily-closing)
  if (path === '/reviews' && method === 'GET' && !isBlank(query?.entity_id)) return false; // a sale's own requests
  if (path.startsWith('/reviews')) return true;
  if (path.startsWith('/reports/sales') || path === '/dashboard/sales' || path === '/reports/products') return true;
  return false;
}
/** Money a manager does not see: worked-out output value, seed cost and margin of batches and their totals. */
const MONEY = new Set(['output_value', 'seed_cost', 'margin', 'oil_price', 'cake_price', 'lot_rate', 'unpriced', 'uncosted',
  'margin_batches', 'unpriced_batches', 'uncosted_batches']);
function stripMoney(x: any, extra: Set<string> | null): any {
  if (Array.isArray(x)) return x.map((v) => stripMoney(v, extra));
  if (x && typeof x === 'object' && !(x instanceof Date)) {
    const out: any = {};
    for (const [k, v] of Object.entries(x)) if (!MONEY.has(k) && !extra?.has(k)) out[k] = stripMoney(v, extra);
    return out;
  }
  return x;
}

function clientIp(req: FastifyRequest) { return req.ip ?? null; }
function agent(req: FastifyRequest) { return String(req.headers['user-agent'] ?? '').slice(0, 300) || null; }

async function newSession(db: Db, userId: number, req: FastifyRequest) {
  const token = randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at, ip, user_agent) VALUES ($1, $2, now() + interval '${SESSION_DAYS} days', $3, $4)`,
    [userId, sha256(token), clientIp(req), agent(req)]);
  return token;
}

/** Revoke every session of a user (password reset, made inactive), except one when given. */
async function revokeAll(db: Db, userId: number, except?: number) {
  await db.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL AND id IS DISTINCT FROM $2`, [userId, except ?? null]);
}

/** Refuses to leave the app without an active admin. */
async function keepsAnAdmin(db: Db, userId: number, role: string, active: boolean) {
  if (role === 'admin' && active) return true;
  const r = await db.query(`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND active AND id <> $1`, [userId]);
  return r.rows[0].n > 0;
}

const userOut = (u: any) => (u ? { id: u.id, username: u.username, name: u.name, role: u.role, phone: u.phone ?? null, active: u.active } : null);

export function authRoutes(app: FastifyInstance) {
  // the user of each request, for audit() / insertRow() (a mutable store, filled in by the check below)
  app.addHook('onRequest', (_req, _reply, done) => { current.run({}, done); });

  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0];
    if (req.method === 'OPTIONS' || path === '/health' || path === '/auth/login') return;
    const h = String(req.headers.authorization ?? '');
    // a page opened in a new browser tab (the printable invoice) cannot send a header: ?token= instead
    const token = h.startsWith('Bearer ') ? h.slice(7).trim() : String((req.query as any)?.token ?? '');
    if (!token) return reply.code(401).send({ code: 'NOT_SIGNED_IN', error: 'Please sign in.' });
    const r = await pool.query(
      `SELECT s.id AS session_id, s.last_seen_at AS seen, u.id, u.username, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.active`, [sha256(token)]);
    const u = r.rows[0];
    if (!u) return reply.code(401).send({ code: 'NOT_SIGNED_IN', error: 'You have been signed out. Please sign in again.' });
    req.user = { id: u.id, username: u.username, name: u.name, role: u.role, session_id: u.session_id };
    const store = current.getStore();
    if (store) store.user = req.user;
    // last seen (and the 30 days) move on at most every 5 minutes
    if (Date.now() - new Date(u.seen).getTime() > 5 * 60_000) {
      await pool.query(
        `UPDATE sessions SET last_seen_at = now(), expires_at = now() + interval '${SESSION_DAYS} days', ip = $2, user_agent = $3 WHERE id = $1`,
        [u.session_id, clientIp(req), agent(req)]);
      await pool.query(`UPDATE users SET last_seen_at = now() WHERE id = $1`, [u.id]);
    }
    if (req.user.role !== 'admin' && adminOnly(req.method, path, req.query)) {
      return reply.code(403).send({ code: 'ADMIN_ONLY', error: 'Only an admin can do this.' });
    }
  });

  // a manager cannot save stock below zero ("Save anyway" is for admins)
  app.addHook('preHandler', async (req, reply) => {
    if (req.user && req.user.role !== 'admin' && (req.body as any)?.override === true) {
      return reply.code(403).send({ code: 'ADMIN_ONLY', error: 'Only an admin can save stock below zero. Ask an admin to save it.' });
    }
  });

  // money is taken out of what a manager is sent (batches, their reports and totals)
  app.addHook('preSerialization', async (req, _reply, payload: any) => {
    if (!req.user || req.user.role === 'admin' || !payload || typeof payload !== 'object') return payload;
    const path = req.url.split('?')[0];
    if (!(path.startsWith('/production') || path.startsWith('/reports/') || path.startsWith('/trace'))) return payload;
    return stripMoney(payload, path === '/production/summary' ? new Set(['price', 'value']) : null);
  });

  // ---- signing in and out ----
  app.post('/auth/login', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    const username = clean(b.username)?.toLowerCase() ?? null;
    const u = username ? (await pool.query(`SELECT * FROM users WHERE lower(username) = $1`, [username])).rows[0] : null;
    const ok = !!u && u.active && (await checkPassword(String(b.password ?? ''), u.password_hash));
    await pool.query(`INSERT INTO login_events (username, user_id, ok, ip, user_agent) VALUES ($1, $2, $3, $4, $5)`,
      [username, u?.id ?? null, ok, clientIp(req), agent(req)]);
    if (!ok) return reply.code(401).send({ error: 'Wrong username or password.' });
    const token = await newSession(pool, u.id, req);
    await pool.query(`UPDATE users SET last_seen_at = now() WHERE id = $1`, [u.id]);
    return { token, user: userOut(u) };
  });

  app.get('/auth/me', async (req) => {
    const u = (await pool.query(`SELECT ${USER_COLS} FROM users u WHERE u.id = $1`, [req.user!.id])).rows[0];
    return { user: userOut(u) };
  });

  app.post('/auth/logout', async (req) => {
    await pool.query(`UPDATE sessions SET revoked_at = now() WHERE id = $1`, [req.user!.session_id]);
    return { ok: true };
  });

  // change your own password (the current one is asked for); other devices are signed out
  app.post('/auth/password', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    const u = (await pool.query(`SELECT * FROM users WHERE id = $1`, [req.user!.id])).rows[0];
    if (!(await checkPassword(String(b.current ?? ''), u.password_hash))) {
      return reply.code(400).send({ field: 'current', error: 'The current password is not right.' });
    }
    if (isBlank(b.next)) return reply.code(400).send({ field: 'next', error: 'Type a new password.' });
    await tx(async (c) => {
      await c.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [u.id, await hashPassword(String(b.next))]);
      await revokeAll(c, u.id, req.user!.session_id);
      await audit(c, undefined, 'change password', 'users', u.id, null, null);
    });
    return { ok: true };
  });

  // ---- users (admin only, see adminOnly) ----
  app.get('/users', async () => {
    const rows = (await pool.query(
      `SELECT ${USER_COLS}, ls.ip AS last_ip, ls.user_agent AS last_device,
              (SELECT count(*)::int FROM sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > now()) AS devices
         FROM users u
         LEFT JOIN LATERAL (SELECT s.ip, s.user_agent FROM sessions s WHERE s.user_id = u.id ORDER BY s.last_seen_at DESC LIMIT 1) ls ON true
        ORDER BY u.active DESC, u.role, lower(COALESCE(u.name, u.username))`)).rows;
    return rows;
  });

  // the latest sign-in tries (all users, or one): who uses the app, when and from where
  app.get('/users/logins', async (req) => {
    const id = Number((req.query as any)?.user_id);
    return (await pool.query(
      `SELECT e.*, u.name FROM login_events e LEFT JOIN users u ON u.id = e.user_id
        WHERE ($1::int IS NULL OR e.user_id = $1) ORDER BY e.id DESC LIMIT 50`, [Number.isInteger(id) ? id : null])).rows;
  });

  app.post('/users', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    const username = clean(b.username)?.toLowerCase();
    if (!username) return reply.code(400).send({ field: 'username', error: 'A username is needed to sign in.' });
    if (isBlank(b.password)) return reply.code(400).send({ field: 'password', error: 'A first password is needed to sign in.' });
    const role = ROLES.some((r) => r.value === b.role) ? b.role : 'manager';
    if ((await pool.query(`SELECT 1 FROM users WHERE lower(username) = $1`, [username])).rows.length) {
      return reply.code(400).send({ field: 'username', error: `"${username}" is already taken.` });
    }
    return tx(async (c) => {
      const u = (await c.query(
        `INSERT INTO users (username, password_hash, name, phone, role, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [username, await hashPassword(String(b.password)), clean(b.name), clean(b.phone), role, req.user!.id])).rows[0];
      await audit(c, undefined, 'create', 'users', u.id, null, userOut(u));
      return userOut(u);
    });
  });

  // name, phone, role, active; password = reset it (every device of that user is signed out)
  app.put('/users/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const b = (req.body ?? {}) as any;
    return tx(async (c) => {
      const old = Number.isInteger(id) ? (await c.query(`SELECT * FROM users WHERE id = $1 FOR UPDATE`, [id])).rows[0] : null;
      if (!old) return reply.code(404).send({ error: 'User not found' });
      const next = {
        name: 'name' in b ? clean(b.name) : old.name,
        phone: 'phone' in b ? clean(b.phone) : old.phone,
        role: 'role' in b && ROLES.some((r) => r.value === b.role) ? b.role : old.role,
        active: 'active' in b ? b.active === true : old.active,
      };
      if (!(await keepsAnAdmin(c, id, next.role, next.active))) {
        return reply.code(409).send({ code: 'LAST_ADMIN', error: 'There must always be at least one active admin.' });
      }
      const reset = !isBlank(b.password);
      const u = (await c.query(
        `UPDATE users SET name = $2, phone = $3, role = $4, active = $5${reset ? ', password_hash = $6' : ''} WHERE id = $1 RETURNING *`,
        [id, next.name, next.phone, next.role, next.active, ...(reset ? [await hashPassword(String(b.password))] : [])])).rows[0];
      if (reset || !next.active || next.role !== old.role) await revokeAll(c, id, id === req.user!.id ? req.user!.session_id : undefined);
      const action = reset ? 'reset password' : old.active !== next.active ? (next.active ? 'make active' : 'make inactive') : 'update';
      await audit(c, undefined, action, 'users', id, userOut(old), userOut(u));
      return userOut(u);
    });
  });
}

/**
 * "Saved by": who created a record and who changed it last, read from the audit log (entity names as audit() writes
 * them; intake also under its old name 'inward'). Records saved before logins have no user: names are null.
 */
export async function whoOf(db: Db, entities: string[], id: number) {
  const r = await db.query(
    `SELECT a.ts, a.action, a.user_id, COALESCE(u.name, u.username) AS name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.entity = ANY($1) AND a.entity_id = $2 ORDER BY a.id`, [entities, id]);
  const first = r.rows[0];
  const last = r.rows[r.rows.length - 1];
  return first ? {
    created_by: first.name, created_at: first.ts, created_by_id: first.user_id,
    changed_by: r.rows.length > 1 ? last.name : null, changed_at: r.rows.length > 1 ? last.ts : null,
  } : null;
}
