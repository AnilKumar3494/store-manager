import 'dotenv/config';
import pg from 'pg';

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

export async function insertRow(db: Db, table: string, row: Record<string, any>) {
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

export async function updateRow(db: Db, table: string, id: number, row: Record<string, any>) {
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
    [userId ?? null, action, entity, entityId, oldValue ?? null, newValue ?? null],
  );
}
