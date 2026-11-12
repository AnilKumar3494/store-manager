import type pg from 'pg';

export class InsufficientStock extends Error {
  constructor(public itemKey: string, public available: number, public requested: number) {
    super(`Insufficient stock: available ${available}, requested ${requested}`);
  }
}

export interface LedgerEntry {
  itemKey: string;
  qty: number; // signed
  moveType: string;
  refTable?: string;
  refId?: number;
  lotId?: number | null;
  batchId?: number | null;
  note?: string | null;
  userId?: number;
  entryDate?: string | null;
}

/** Closing balance of an item = sum of its ledger rows. */
export async function balanceOf(c: pg.Pool | pg.PoolClient, itemKey: string): Promise<number> {
  const r = await c.query(`SELECT COALESCE(SUM(qty_delta),0) AS b FROM stock_ledger WHERE item_key=$1`, [itemKey]);
  return Number(r.rows[0].b);
}

/**
 * Append a ledger entry inside a transaction. A per-item advisory lock makes
 * the check-then-insert safe. Negative stock is blocked unless allowNegative.
 */
export async function postLedger(c: pg.PoolClient, e: LedgerEntry, allowNegative = false) {
  await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [e.itemKey]);
  if (e.qty < 0 && !allowNegative) {
    const bal = await balanceOf(c, e.itemKey);
    if (bal + e.qty < 0) throw new InsufficientStock(e.itemKey, bal, -e.qty);
  }
  await c.query(
    `INSERT INTO stock_ledger (entry_date, item_key, qty_delta, move_type, ref_table, ref_id, lot_id, batch_id, note, user_id)
     VALUES (COALESCE($1::date, current_date),$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [e.entryDate ?? null, e.itemKey, e.qty, e.moveType, e.refTable ?? null, e.refId ?? null,
     e.lotId ?? null, e.batchId ?? null, e.note ?? null, e.userId ?? null],
  );
}
