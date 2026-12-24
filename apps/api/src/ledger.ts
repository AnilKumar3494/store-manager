// The stock ledger. Rows are only ever added; closing stock of an item = sum of its rows.
import type pg from 'pg';
import type { Db } from './db.js';

export class InsufficientStock extends Error {
  constructor(public itemKey: string, public available: number, public requested: number) {
    super(`Not enough stock: ${available} available, ${requested} needed`);
  }
}

export interface LedgerEntry {
  itemKey: string;
  qty: number; // signed: plus adds stock, minus removes it
  moveType: string;
  refTable?: string;
  refId?: number;
  lotId?: number | null;
  batchId?: number | null;
  note?: string | null;
  userId?: number;
  entryDate?: string | null;
}

/** Today in India as a SQL date. The database runs on UTC, so current_date would give the wrong day before 5:30 AM IST. */
export const TODAY_INDIA = `(now() AT TIME ZONE 'Asia/Kolkata')::date`;

/**
 * Balance of an item = sum of its rows dated up to a day: today in India when no day is given.
 * Rows dated after that day (typed with a later date) do not count yet.
 */
export async function balanceOf(db: Db, itemKey: string, asOf?: string | null): Promise<number> {
  const r = await db.query(
    `SELECT COALESCE(SUM(qty_delta),0) AS b FROM stock_ledger WHERE item_key=$1 AND entry_date <= COALESCE($2::date, ${TODAY_INDIA})`,
    [itemKey, asOf ?? null]);
  return Number(r.rows[0].b);
}

/**
 * Add one ledger row, inside the caller's transaction. A row with no date gets today's date in India. A per-item lock makes the
 * check-then-insert safe. Stock may not go below zero unless allowNegative: a removal is checked against the stock dated up
 * to the later of today and its own date, so a row dated today or earlier cannot use stock that is dated later, and a
 * row dated later may use what is dated before it. Returns the new row.
 */
export async function postLedger(c: pg.PoolClient, e: LedgerEntry, allowNegative = false) {
  await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [e.itemKey]);
  if (e.qty < 0 && !allowNegative) {
    const r = await c.query(
      `SELECT COALESCE(SUM(qty_delta),0) AS b FROM stock_ledger
        WHERE item_key=$1 AND entry_date <= GREATEST(COALESCE($2::date, ${TODAY_INDIA}), ${TODAY_INDIA})`,
      [e.itemKey, e.entryDate ?? null]);
    const bal = Number(r.rows[0].b);
    if (bal + e.qty < 0) throw new InsufficientStock(e.itemKey, bal, -e.qty);
  }
  const r = await c.query(
    `INSERT INTO stock_ledger (entry_date, item_key, qty_delta, move_type, ref_table, ref_id, lot_id, batch_id, note, user_id)
     VALUES (COALESCE($1::date, ${TODAY_INDIA}),$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [e.entryDate ?? null, e.itemKey, e.qty, e.moveType, e.refTable ?? null, e.refId ?? null,
     e.lotId ?? null, e.batchId ?? null, e.note ?? null, e.userId ?? null],
  );
  return r.rows[0];
}
