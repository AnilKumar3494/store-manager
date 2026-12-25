import 'dotenv/config';
import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';

/** The signed-in user of the request being handled (auth.ts fills it in); audit() and insertRow() read it. */
export const current = new AsyncLocalStorage<{ user?: { id: number; role: string } }>();
const currentId = () => current.getStore()?.user?.id;
/** Who made a row, per table: filled in by insertRow / updateRow when the row does not say. */
const BY_ON_INSERT: Record<string, string> = {
  intake: 'created_by', batches: 'created_by', sales: 'created_by', intake_files: 'created_by', batch_files: 'created_by',
  sale_payments: 'created_by', change_requests: 'requested_by', day_closings: 'created_by', review_requests: 'created_by',
};
function stamp(table: string, row: Record<string, any>, insert: boolean) {
  const id = currentId();
  if (id == null) return row;
  const out = { ...row };
  const by = insert ? BY_ON_INSERT[table] : undefined;
  if (by && out[by] == null) out[by] = id;
  if (table === 'sales' && out.finalized_at && out.finalized_by == null) out.finalized_by = id;
  if (table === 'change_requests' && out.decided_at && out.decided_by == null) out.decided_by = id;
  return out;
}

pg.types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)) as any); // numeric -> number
pg.types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)) as any); // bigint -> number
pg.types.setTypeParser(1082, (v) => v); // date -> 'YYYY-MM-DD' string, no timezone shifts

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
});

export type Db = pg.Pool | pg.PoolClient;

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** Keep only allowed columns; '' becomes null. */
export function pick(body: any, cols: string[]): Record<string, any> {
  const out: Record<string, any> = {};
  for (const c of cols) {
    if (body && c in body) {
      const v = body[c];
      out[c] = v === '' || v === undefined ? null : v;
    }
  }
  return out;
}

export async function insertRow(db: Db, table: string, given: Record<string, any>) {
  const row = stamp(table, given, true);
  const keys = Object.keys(row);
  if (!keys.length) {
    const r = await db.query(`INSERT INTO ${table} DEFAULT VALUES RETURNING *`);
    return r.rows[0];
  }
  const r = await db.query(
    `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`,
    keys.map((k) => row[k]),
  );
  return r.rows[0];
}

export async function updateRow(db: Db, table: string, id: number, given: Record<string, any>) {
  const row = stamp(table, given, false);
  const keys = Object.keys(row);
  if (!keys.length) return (await db.query(`SELECT * FROM ${table} WHERE id=$1`, [id])).rows[0];
  const r = await db.query(
    `UPDATE ${table} SET ${keys.map((k, i) => `${k}=$${i + 1}`).join(',')} WHERE id=$${keys.length + 1} RETURNING *`,
    [...keys.map((k) => row[k]), id],
  );
  return r.rows[0];
}

export async function audit(
  db: Db, userId: number | undefined, action: string, entity: string,
  entityId: number | null, oldValue: any, newValue: any,
) {
  await db.query(
    `INSERT INTO audit_log (user_id, action, entity, entity_id, old_value, new_value) VALUES ($1,$2,$3,$4,$5,$6)`,
    [userId ?? currentId() ?? null, action, entity, entityId, oldValue ?? null, newValue ?? null],
  );
}
