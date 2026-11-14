// Production batches (Ganuga crushing). Nothing is required; an empty batch saves.
// Stock: the input leaves raw stock, oil and oil cake enter finished goods. Wastage and damage are information only.
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { batchMinutes, fgKey, rawKey } from '@oilstore/shared';
import { audit, insertRow, pick, pool, tx, updateRow } from './db.js';
import { postLedger } from './ledger.js';
import { LOT_JOINS, LOT_NAME } from './intake.js';

const COLS = [
  'production_date', 'ganuga_id', 'employee_id', 'bull_id', 'lot_id', 'material_id', 'grade',
  'input_qty_kg', 'input_moisture', 'start_time', 'end_time', 'oil_product_id', 'oil_litres',
  'cake_product_id', 'cake_kg', 'wastage_kg', 'damage_qty', 'damage_reason', 'remarks',
];

const SELECT = `
  SELECT b.*, g.name AS ganuga_name, e.name AS employee_name, bl.name AS bull_name, m.name AS material_name,
         o.name AS oil_product_name, ck.name AS cake_product_name, i.lot_no, ${LOT_NAME} AS lot_name
    FROM batches b
    LEFT JOIN master_items g ON g.id=b.ganuga_id
    LEFT JOIN master_items e ON e.id=b.employee_id
    LEFT JOIN master_items bl ON bl.id=b.bull_id
    LEFT JOIN master_items m ON m.id=b.material_id
    LEFT JOIN master_items o ON o.id=b.oil_product_id
    LEFT JOIN master_items ck ON ck.id=b.cake_product_id
    LEFT JOIN intake i ON i.id=b.lot_id ${LOT_JOINS}`;

// The day a batch belongs to in the date filter: its production date, else the day it was entered
export const DAY = `COALESCE(b.production_date, (b.created_at AT TIME ZONE 'Asia/Kolkata')::date)`;

const NUMBERS: Record<string, string> = {
  input_qty_kg: 'Input quantity', input_moisture: 'Input moisture', oil_litres: 'Oil output',
  cake_kg: 'Oil cake output', wastage_kg: 'Wastage', damage_qty: 'Damage quantity',
};
/** These columns hold numbers, so text like 'abc' cannot be stored. Returns a plain message, or null if fine. */
function notANumber(row: Record<string, any>): string | null {
  for (const [k, label] of Object.entries(NUMBERS)) {
    if (row[k] != null && !Number.isFinite(Number(row[k]))) return `${label} is not a number: "${row[k]}"`;
  }
  return null;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Make the ledger agree with the batch. Works out what the batch should hold in stock
 * (minus the input of its material, plus its oil and oil cake), compares it with the ledger
 * rows already written for it, and adds a row only for each difference. Saving twice adds nothing.
 */
async function syncStock(c: pg.PoolClient, rec: any, allowNegative = false) {
  const want = new Map<string, number>();
  const add = (key: string, qty: any) => {
    const n = Number(qty);
    if (qty != null && n) want.set(key, round3((want.get(key) ?? 0) + n));
  };
  if (rec.material_id != null && rec.input_qty_kg != null) add(rawKey(rec.material_id), -Number(rec.input_qty_kg));
  if (rec.oil_product_id != null) add(fgKey(rec.oil_product_id), rec.oil_litres);
  if (rec.cake_product_id != null) add(fgKey(rec.cake_product_id), rec.cake_kg);

  const have = new Map<string, number>();
  const r = await c.query(
    `SELECT item_key, SUM(qty_delta) AS q FROM stock_ledger WHERE ref_table='batches' AND ref_id=$1 GROUP BY item_key`, [rec.id]);
  for (const row of r.rows) have.set(row.item_key, Number(row.q));

  // removals first, so a refused one stops the save before anything is added
  const keys = [...new Set([...want.keys(), ...have.keys()])].sort();
  const diffs = keys.map((k) => ({ k, diff: round3((want.get(k) ?? 0) - (have.get(k) ?? 0)) }))
    .filter((d) => d.diff !== 0).sort((a, b) => a.diff - b.diff);
  for (const { k, diff } of diffs) {
    const base = k.startsWith('raw:') ? 'issue' : 'output';
    await postLedger(c, {
      itemKey: k, qty: diff, moveType: have.has(k) ? `${base}_correction` : base,
      refTable: 'batches', refId: rec.id, lotId: rec.lot_id, batchId: rec.id, note: rec.batch_no,
      entryDate: rec.production_date,
    }, allowNegative);
  }
  const status = [...want.values()].some((q) => q !== 0) ? 'posted' : 'none';
  return status === rec.output_status ? rec : updateRow(c, 'batches', rec.id, { output_status: status });
}

/** Today's date in India, YYYY-MM-DD. */
const todayIndia = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

export function productionRoutes(app: FastifyInstance) {
  // ?from=YYYY-MM-DD&to=YYYY-MM-DD limit by production date (batches without one: the day they were entered)
  app.get('/production', async (req) => {
    const { from, to } = req.query as any;
    const r = await pool.query(
      `${SELECT} WHERE ($1::date IS NULL OR ${DAY} >= $1) AND ($2::date IS NULL OR ${DAY} <= $2)
       ORDER BY b.id DESC LIMIT 500`,
      [from || null, to || null],
    );
    return r.rows;
  });

  // One batch, with the stock ledger rows it caused
  app.get('/production/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const rec = (await pool.query(`${SELECT} WHERE b.id=$1`, [id])).rows[0];
    if (!rec) return reply.code(404).send({ error: 'Batch not found' });
    const ledger = await pool.query(
      `SELECT l.id, l.ts, l.entry_date, l.item_key, l.qty_delta, l.move_type, m.name AS item_name, m.data->>'unit' AS unit
         FROM stock_ledger l
         LEFT JOIN master_items m ON m.id::text = split_part(l.item_key, ':', 2)
        WHERE l.ref_table='batches' AND l.ref_id=$1 ORDER BY l.id`, [id]);
    return { ...rec, ledger: ledger.rows };
  });

  // override: true lets stock go below zero; audit-logged
  app.post('/production', async (req, reply) => {
    const row = pick(req.body, COLS);
    const override = (req.body as any)?.override === true;
    const bad = notANumber(row);
    if (bad) return reply.code(400).send({ error: bad });
    return tx(async (c) => {
      const seq = (await c.query(`SELECT nextval('batch_seq') AS n`)).rows[0].n;
      const day = /^\d{4}-\d{2}-\d{2}/.test(String(row.production_date ?? '')) ? String(row.production_date).slice(0, 10) : todayIndia();
      row.batch_no = `B-${day.replaceAll('-', '')}-${String(seq).padStart(3, '0')}`;
      row.total_minutes = batchMinutes(row.start_time, row.end_time);
      let rec = await insertRow(c, 'batches', row);
      rec = await syncStock(c, rec, override);
      await audit(c, undefined, override ? 'create (override)' : 'create', 'batches', rec.id, null, rec);
      return rec;
    });
  });

  // Send only what changes. Changing quantities, material or products corrects stock with new ledger rows.
  app.put('/production/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const row = pick(req.body, COLS);
    // a correction that would take stock below zero is refused (409) unless override: true is sent; audit-logged
    const override = (req.body as any)?.override === true;
    const bad = notANumber(row);
    if (bad) return reply.code(400).send({ error: bad });
    return tx(async (c) => {
      const old = (await c.query(`SELECT * FROM batches WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!old) return reply.code(404).send({ error: 'Batch not found' });
      const now = { ...old, ...row };
      row.total_minutes = batchMinutes(now.start_time, now.end_time);
      let rec = await updateRow(c, 'batches', id, row);
      rec = await syncStock(c, rec, override);
      await audit(c, undefined, override ? 'update (override)' : 'update', 'batches', id, old, rec);
      return rec;
    });
  });
}
