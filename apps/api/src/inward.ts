// Raw material inward. Nothing is required; an empty entry saves.
// Stock: an entry counts in stock only while its quality status is Accepted.
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { inwardNet, inwardTotal, rawKey } from '@oilstore/shared';
import { audit, insertRow, pick, pool, tx, updateRow } from './db.js';
import { postLedger } from './ledger.js';

const COLS = [
  'purchase_date', 'invoice_no', 'material_id', 'material_type', 'grade', 'qty_kg', 'moisture_pct',
  'rate_per_kg', 'supplier_id', 'supplier_location', 'vehicle_no', 'gross_kg', 'tare_kg', 'net_kg',
  'quality_status', 'location_id', 'remarks',
];

const SELECT = `
  SELECT i.*, m.name AS material_name, s.name AS supplier_name, l.name AS location_name
    FROM inward i
    LEFT JOIN master_items m ON m.id=i.material_id
    LEFT JOIN master_items s ON s.id=i.supplier_id
    LEFT JOIN master_items l ON l.id=i.location_id`;

// The day an entry belongs to in the date filter: its purchase date, else the day it was entered
const DAY = `COALESCE(i.purchase_date, (i.created_at AT TIME ZONE 'Asia/Kolkata')::date)`;

const NUMBERS: Record<string, string> = {
  qty_kg: 'Quantity purchased', moisture_pct: 'Moisture %', rate_per_kg: 'Rate per kg',
  gross_kg: 'Gross weight', tare_kg: 'Tare weight', net_kg: 'Net weight',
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
 * Make the ledger agree with the entry. Works out what the entry should hold in stock
 * (net kg of its material if Accepted, else nothing), compares it with the ledger rows
 * already written for it, and adds a row only for the difference. Saving twice adds nothing.
 */
async function syncStock(c: pg.PoolClient, rec: any, allowNegative = false) {
  const want = new Map<string, number>();
  const net = inwardNet(rec);
  if (rec.quality_status === 'Accepted' && rec.material_id != null && net) want.set(rawKey(rec.material_id), net);

  const have = new Map<string, number>();
  const r = await c.query(
    `SELECT item_key, SUM(qty_delta) AS q FROM stock_ledger WHERE ref_table='inward' AND ref_id=$1 GROUP BY item_key`, [rec.id]);
  for (const row of r.rows) have.set(row.item_key, Number(row.q));

  // removals first, so a refused one stops the save before anything is added
  const keys = [...new Set([...want.keys(), ...have.keys()])].sort();
  const diffs = keys.map((k) => ({ k, diff: round3((want.get(k) ?? 0) - (have.get(k) ?? 0)) }))
    .filter((d) => d.diff !== 0).sort((a, b) => a.diff - b.diff);
  for (const { k, diff } of diffs) {
    await postLedger(c, {
      itemKey: k, qty: diff, moveType: have.has(k) ? 'inward_correction' : 'inward',
      refTable: 'inward', refId: rec.id, lotId: rec.id, note: rec.lot_no, entryDate: rec.purchase_date,
    }, allowNegative);
  }
  const posted = want.size > 0;
  return posted === rec.posted ? rec : updateRow(c, 'inward', rec.id, { posted });
}

export function inwardRoutes(app: FastifyInstance) {
  // ?from=YYYY-MM-DD&to=YYYY-MM-DD limit by purchase date (entries without one: the day they were entered)
  app.get('/inward', async (req) => {
    const { from, to } = req.query as any;
    const r = await pool.query(
      `${SELECT} WHERE ($1::date IS NULL OR ${DAY} >= $1) AND ($2::date IS NULL OR ${DAY} <= $2)
       ORDER BY i.id DESC LIMIT 500`,
      [from || null, to || null],
    );
    return r.rows;
  });

  // One entry, with the stock ledger rows it caused
  app.get('/inward/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const rec = (await pool.query(`${SELECT} WHERE i.id=$1`, [id])).rows[0];
    if (!rec) return reply.code(404).send({ error: 'Inward entry not found' });
    const ledger = await pool.query(
      `SELECT id, ts, entry_date, item_key, qty_delta, move_type FROM stock_ledger
        WHERE ref_table='inward' AND ref_id=$1 ORDER BY id`, [id]);
    return { ...rec, ledger: ledger.rows };
  });

  // override: true lets stock go below zero (only matters for a negative quantity); audit-logged
  app.post('/inward', async (req, reply) => {
    const row = pick(req.body, COLS);
    const override = (req.body as any)?.override === true;
    const bad = notANumber(row);
    if (bad) return reply.code(400).send({ error: bad });
    return tx(async (c) => {
      const seq = (await c.query(`SELECT nextval('lot_seq') AS n`)).rows[0].n;
      row.lot_no = `LOT-${String(seq).padStart(4, '0')}`;
      row.total_value = inwardTotal(row);
      let rec = await insertRow(c, 'inward', row);
      rec = await syncStock(c, rec, override);
      await audit(c, undefined, override ? 'create (override)' : 'create', 'inward', rec.id, null, rec);
      return rec;
    });
  });

  // Send only what changes. Changing quantity, material or quality status corrects stock with new ledger rows.
  app.put('/inward/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const row = pick(req.body, COLS);
    // a correction that would take stock below zero is refused (409) unless override: true is sent; audit-logged
    const override = (req.body as any)?.override === true;
    const bad = notANumber(row);
    if (bad) return reply.code(400).send({ error: bad });
    return tx(async (c) => {
      const old = (await c.query(`SELECT * FROM inward WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!old) return reply.code(404).send({ error: 'Inward entry not found' });
      row.total_value = inwardTotal({ ...old, ...row });
      let rec = await updateRow(c, 'inward', id, row);
      rec = await syncStock(c, rec, override);
      await audit(c, undefined, override ? 'update (override)' : 'update', 'inward', id, old, rec);
      return rec;
    });
  });
}
