// Make a login from the command line (the first admin on a new database, or when every admin is locked out).
//   npx tsx src/scripts/users.ts <username> <admin|manager> ["Full name"] [password]
// With no password a random one is made and printed once. An existing username gets the new password, role and name
// and is made active again; its other devices are signed out. Audit-logged as done by no one (the command line).
import { randomBytes } from 'node:crypto';
import { audit, pool, tx } from '../db.js';
import { hashPassword } from '../auth.js';

const [username, role = 'manager', name, given] = process.argv.slice(2);
if (!username || !['admin', 'manager'].includes(role)) {
  console.error('Usage: npx tsx src/scripts/users.ts <username> <admin|manager> ["Full name"] [password]');
  process.exit(1);
}
const password = given || randomBytes(9).toString('base64url').replace(/[-_]/g, 'x');
await tx(async (c) => {
  const hash = await hashPassword(password);
  const old = (await c.query(`SELECT * FROM users WHERE lower(username) = lower($1)`, [username])).rows[0];
  const u = old
    ? (await c.query(`UPDATE users SET password_hash = $2, role = $3, name = COALESCE($4, name), active = true WHERE id = $1 RETURNING *`,
        [old.id, hash, role, name ?? null])).rows[0]
    : (await c.query(`INSERT INTO users (username, password_hash, role, name) VALUES (lower($1), $2, $3, $4) RETURNING *`,
        [username, hash, role, name ?? null])).rows[0];
  if (old) await c.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [u.id]);
  await audit(c, undefined, old ? 'reset password' : 'create', 'users', u.id, null, { username: u.username, role: u.role, name: u.name });
  console.log(`${old ? 'Updated' : 'Created'} ${u.role} "${u.username}"${u.name ? ` (${u.name})` : ''}. Password: ${password}`);
});
await pool.end();
