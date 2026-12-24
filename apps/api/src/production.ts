// Production batches (Ganuga crushing). Nothing is required; an empty batch saves.
// Stock: the input leaves raw stock, oil and oil cake enter finished goods. Wastage and damage are information only.
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { BATCH_STATUSES, batchLots, batchMinutes, fgKey, rawKey, yieldPct, cleanNumber } from '@oilstore/shared';
import { audit, insertRow, pick, pool, tx, updateRow } from './db.js';
import { whoOf } from './auth.js';
import { postLedger } from './ledger.js';
import { LOT_JOINS, LOT_NAME } from './intake.js';
import { attachFiles, fileRoutes, filesOf, type FileSpec } from './files.js';
import { afterId, limitOf, pageOf } from './paging.js';

// Photos of a batch: the moisture meter reading taken at production (its own, not the intake lot's)
export const BATCH_FILES: FileSpec = { base: '/production/files', table: 'batch_files', owner: 'batch_id', kinds: ['moisture'] };

const COLS = [
  'production_date', 'ganuga_id', 'employee_id', 'bull_id', 'lot_id', 'material_id', 'grade',
  'input_qty_kg', 'input_moisture', 'start_time', 'end_time', 'oil_product_id', 'oil_litres',
  'cake_product_id', 'cake_kg', 'wastage_kg', 'damage_qty', 'damage_reason', 'remarks',
  // the moments behind start_time / end_time, sent by the app as a date + time with its zone; stored in UTC
  'started_at', 'ended_at',
  // more source lots besides lot_id ([{ lot_id, kg }]; lot_id takes the rest of the input), and the quality check of
  // the output: Released | On hold | Rejected (empty = not checked) with a note
  'extra_lots', 'quality_status', 'quality_note',
];

// The day a batch belongs to in the date filter: its production date, else the day it was entered
export const DAY = `COALESCE(b.production_date, (b.created_at AT TIME ZONE 'Asia/Kolkata')::date)`;

/**
 * A batch's name in words, "13 Nov 2026 · Batch 2": its day, and its place among that day's batches in the
 * order they were entered. Worked out when read, never stored: batch_no stays the fixed reference.
 * For any query that has batches as b (null when there is no batch).
 */
export const BATCH_NAME = `(to_char(${DAY}, 'FMDD Mon YYYY') || ' · Batch ' ||
  (SELECT count(*) FROM batches x WHERE ${DAY.replaceAll('b.', 'x.')} = ${DAY} AND x.id <= b.id))`;

/** Where a batch stands: 'closed', 'open' or 'draft' (the rule is with BATCH_STATUSES in shared). For any query that has batches as b. */
export const BATCH_STATUS = `(CASE
  WHEN NULLIF(btrim(b.end_time), '') IS NOT NULL OR COALESCE(b.oil_litres, 0) <> 0 OR COALESCE(b.cake_kg, 0) <> 0 THEN 'closed'
  WHEN NULLIF(btrim(b.start_time), '') IS NOT NULL OR COALESCE(b.input_qty_kg, 0) <> 0 THEN 'open'
  ELSE 'draft' END)`;

/** ?status= of a request: one of the three, anything else counts as "all". */
const statusOf = (query: any) => (BATCH_STATUSES.some((s) => s.value === query?.status) ? query.status : null);

/** A product's selling price from master data (data.price, Rs per its unit), or null when it is not a plain number. */
export const PRICE = (t: string) => `(CASE WHEN ${t}.data->>'price' ~ '^\\s*[0-9]+(\\.[0-9]+)?\\s*$' THEN (${t}.data->>'price')::numeric END)`;

/**
 * Money of a batch, for any query that has batches as b. Read when asked, never stored: prices and rates are taken
 * as they are now, so changing a price changes past figures. Gives p.op / p.cp (oil / cake price), p.rate (the
 * source lot's intake rate per kg) and val.output_value (oil L x price + cake kg x price; an unpriced product adds
 * nothing), val.seed_cost (input kg x lot rate; null without a lot, a rate or an input), val.unpriced (has oil or
 * cake whose product has no price), val.uncosted (has input but no lot or no rate).
 * A batch with extra source lots (b.extra_lots): each extra lot's kg x its own rate, plus the rest of the input x the
 * main lot's rate (batchLots in shared); uncosted when any lot that gave some kg has no rate.
 */
export const VALUE_JOINS = `
    LEFT JOIN master_items vo ON vo.id=b.oil_product_id
    LEFT JOIN master_items vc ON vc.id=b.cake_product_id
    LEFT JOIN intake vi ON vi.id=b.lot_id
    CROSS JOIN LATERAL (
      SELECT count(*) AS n, SUM(x.kg) AS kg, SUM(x.kg * xi.rate_per_kg) AS cost, bool_or(x.kg <> 0 AND xi.rate_per_kg IS NULL) AS norate
        FROM (SELECT (e->>'lot_id')::int AS lot, (e->>'kg')::numeric AS kg
                FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b.extra_lots) = 'array' THEN b.extra_lots ELSE '[]'::jsonb END) e) x
        LEFT JOIN intake xi ON xi.id = x.lot
       WHERE COALESCE(x.kg, 0) <> 0) ex
    CROSS JOIN LATERAL (SELECT ${PRICE('vo')} AS op, ${PRICE('vc')} AS cp, vi.rate_per_kg AS rate,
      CASE WHEN ex.n = 0 THEN b.input_qty_kg ELSE GREATEST(COALESCE(b.input_qty_kg, 0) - ex.kg, 0) END AS main_kg) p
    CROSS JOIN LATERAL (SELECT
      COALESCE(b.oil_litres * p.op, 0) + COALESCE(b.cake_kg * p.cp, 0) AS output_value,
      CASE WHEN ex.n = 0 THEN b.input_qty_kg * p.rate
           WHEN NOT ex.norate AND (p.main_kg = 0 OR p.rate IS NOT NULL) THEN COALESCE(p.main_kg * p.rate, 0) + ex.cost END AS seed_cost,
      ((COALESCE(b.oil_litres, 0) <> 0 AND p.op IS NULL) OR (COALESCE(b.cake_kg, 0) <> 0 AND p.cp IS NULL)) AS unpriced,
      (COALESCE(b.input_qty_kg, 0) <> 0 AND (CASE WHEN ex.n = 0 THEN p.rate IS NULL
                                                  ELSE ex.norate OR (p.main_kg <> 0 AND p.rate IS NULL) END)) AS uncosted) val`;

/**
 * A batch's margin (output value - seed cost), only when both sides are known: it has output, every product it made
 * has a price, it has input and its lot has a rate (the batch Value card's rule). Null otherwise. Needs VALUE_JOINS.
 */
export const MARGIN = `(CASE WHEN (COALESCE(b.oil_litres, 0) <> 0 OR COALESCE(b.cake_kg, 0) <> 0) AND NOT val.unpriced
  AND COALESCE(b.input_qty_kg, 0) <> 0 AND NOT val.uncosted THEN val.output_value - val.seed_cost END)`;

const SELECT = `
  SELECT b.*, ${BATCH_NAME} AS batch_name, ${BATCH_STATUS} AS status,
         p.op AS oil_price, p.cp AS cake_price, p.rate AS lot_rate, val.output_value, val.seed_cost, val.unpriced, val.uncosted, g.name AS ganuga_name, e.name AS employee_name, bl.name AS bull_name, m.name AS material_name,
         o.name AS oil_product_name, ck.name AS cake_product_name, i.lot_no, ${LOT_NAME} AS lot_name
    FROM batches b
    LEFT JOIN master_items g ON g.id=b.ganuga_id
    LEFT JOIN master_items e ON e.id=b.employee_id
    LEFT JOIN master_items bl ON bl.id=b.bull_id
    LEFT JOIN master_items m ON m.id=b.material_id
    LEFT JOIN master_items o ON o.id=b.oil_product_id
    LEFT JOIN master_items ck ON ck.id=b.cake_product_id
    LEFT JOIN intake i ON i.id=b.lot_id ${LOT_JOINS} ${VALUE_JOINS}`;

const NUMBERS: Record<string, string> = {
  input_qty_kg: 'Input quantity', input_moisture: 'Production moisture', oil_litres: 'Oil output',
  cake_kg: 'Oil cake output', wastage_kg: 'Wastage', damage_qty: 'Damage quantity',
};
/**
 * These columns hold numbers. Typed extras are cleaned in place ("15%", "1,200", "₹67" -> numbers, see
 * cleanNumber); what still is not a number is refused. Returns { field, error } for the first bad one, or null.
 */
function notANumber(row: Record<string, any>): { field: string; error: string } | null {
  for (const [k, label] of Object.entries(NUMBERS)) {
    if (row[k] == null) continue;
    row[k] = cleanNumber(row[k]);
    if (typeof row[k] !== 'number') return { field: k, error: `${label} is not a number: "${row[k]}"` };
  }
  return null;
}

const MOMENTS: Record<string, string> = { started_at: 'Start', ended_at: 'End' };
const MOMENT_FIELD: Record<string, string> = { started_at: 'start_time', ended_at: 'end_time' }; // the form field it comes from
/** These columns hold a date + time, so other text cannot be stored. Returns a plain message, or null if fine. */
function notAMoment(row: Record<string, any>): { field: string; error: string } | null {
  for (const [k, label] of Object.entries(MOMENTS)) {
    if (row[k] != null && Number.isNaN(Date.parse(String(row[k])))) return { field: MOMENT_FIELD[k], error: `${label} is not a date and time: "${row[k]}"` };
  }
  return null;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * More source lots as sent ([{ lot_id, kg }]): kg cleaned like the other numbers, fully empty lines dropped, stored as
 * JSON (null when none). Refuses a kg that is not a number or a lot that is not a lot, naming the field and line.
 */
function cleanExtraLots(row: Record<string, any>): { field: string; error: string; line?: number } | null {
  if (!('extra_lots' in row)) return null;
  const list = Array.isArray(row.extra_lots) ? row.extra_lots : [];
  const out: { lot_id: number | null; kg: number | null }[] = [];
  for (let i = 0; i < list.length; i++) {
    const e = list[i] ?? {};
    const blank = (v: any) => v == null || String(v).trim() === '';
    if (blank(e.lot_id) && blank(e.kg)) continue;
    const kg = blank(e.kg) ? null : cleanNumber(e.kg);
    if (kg != null && typeof kg !== 'number') return { field: 'extra_lots', line: i, error: `Lot ${i + 2}: quantity is not a number: "${e.kg}"` };
    if (!blank(e.lot_id) && !/^\d+$/.test(String(e.lot_id))) return { field: 'extra_lots', line: i, error: `Lot ${i + 2} is not one from the list` };
    out.push({ lot_id: blank(e.lot_id) ? null : Number(e.lot_id), kg });
  }
  row.extra_lots = out.length ? JSON.stringify(out) : null; // a JS array would be sent as a Postgres array
  return null;
}

/**
 * Make the ledger agree with the batch. Works out what the batch should hold in stock
 * (minus the input of its material, plus its oil and oil cake), compares it with the ledger
 * rows already written for it, and adds a row only for each difference. Saving twice adds nothing.
 */
async function syncStock(c: pg.PoolClient, rec: any, allowNegative = false) {
  // Raw material is followed per lot (the input comes out of each source lot: batchLots in shared), so a changed lot
  // moves the stock from the old lot to the new one. Oil and oil cake are followed per product, carrying the main lot.
  const want = new Map<string, { key: string; lot: number | null; qty: number }>();
  const slot = (key: string, lot: number | null) => (key.startsWith('raw:') ? `${key}|${lot ?? ''}` : key);
  const add = (key: string, lot: number | null, qty: any) => {
    const n = Number(qty);
    if (qty == null || !n) return;
    const s = slot(key, lot);
    want.set(s, { key, lot: key.startsWith('raw:') ? lot : rec.lot_id, qty: round3((want.get(s)?.qty ?? 0) + n) });
  };
  if (rec.material_id != null) for (const l of batchLots(rec)) add(rawKey(rec.material_id), l.lot_id, -l.kg);
  if (rec.oil_product_id != null) add(fgKey(rec.oil_product_id), null, rec.oil_litres);
  if (rec.cake_product_id != null) add(fgKey(rec.cake_product_id), null, rec.cake_kg);

  const have = new Map<string, { key: string; lot: number | null; qty: number }>();
  const keysBefore = new Set<string>();
  const r = await c.query(
    `SELECT item_key, lot_id, SUM(qty_delta) AS q FROM stock_ledger WHERE ref_table='batches' AND ref_id=$1 GROUP BY item_key, lot_id`, [rec.id]);
  for (const row of r.rows) {
    keysBefore.add(row.item_key);
    const s = slot(row.item_key, row.lot_id);
    have.set(s, { key: row.item_key, lot: row.lot_id, qty: round3((have.get(s)?.qty ?? 0) + Number(row.q)) });
  }

  // removals first, so a refused one stops the save before anything is added
  const slots = [...new Set([...want.keys(), ...have.keys()])].sort();
  const diffs = slots.map((s) => ({ ...(want.get(s) ?? have.get(s))!, diff: round3((want.get(s)?.qty ?? 0) - (have.get(s)?.qty ?? 0)) }))
    .filter((d) => d.diff !== 0).sort((a, b) => a.diff - b.diff);
  for (const d of diffs) {
    const base = d.key.startsWith('raw:') ? 'issue' : 'output';
    await postLedger(c, {
      itemKey: d.key, qty: d.diff, moveType: keysBefore.has(d.key) ? `${base}_correction` : base,
      refTable: 'batches', refId: rec.id, lotId: d.key.startsWith('raw:') ? d.lot : rec.lot_id, batchId: rec.id, note: rec.batch_no,
      entryDate: rec.production_date,
    }, allowNegative);
  }
  const status = [...want.values()].some((w) => w.qty !== 0) ? 'posted' : 'none';
  return status === rec.output_status ? rec : updateRow(c, 'batches', rec.id, { output_status: status });
}

/** Today's date in India, YYYY-MM-DD. */
const todayIndia = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

export function productionRoutes(app: FastifyInstance) {
  // ?from=YYYY-MM-DD&to=YYYY-MM-DD limit by production date (batches without one: the day they were entered)
  // ?status=open|closed|draft limits by where the batch stands; status=open ignores the dates,
  // so a batch still open from an earlier day is always listed
  // ?limit= and ?after= load it a page at a time (paging.ts); without ?limit= the newest 500 as a plain list
  app.get('/production', async (req) => {
    const { from, to } = req.query as any;
    const limit = limitOf(req.query);
    const after = afterId(req.query);
    const where = `((($1::date IS NULL OR ${DAY} >= $1) AND ($2::date IS NULL OR ${DAY} <= $2)) OR $3::text = 'open')
         AND ($3::text IS NULL OR ${BATCH_STATUS} = $3)`;
    const args = [from || null, to || null, statusOf(req.query)];
    // the page's batches are picked first from batches alone, so names, lots and money are worked out for those only
    const r = await pool.query(
      `WITH page AS MATERIALIZED (
         SELECT b.id FROM batches b WHERE ${where} AND ($4::int IS NULL OR b.id < $4) ORDER BY b.id DESC LIMIT $5)
       ${SELECT} WHERE b.id IN (SELECT id FROM page) ORDER BY b.id DESC`,
      [...args, after, (limit ?? 499) + 1],
    );
    if (limit == null) return r.rows;
    const total = after == null ? Number((await pool.query(`SELECT count(*) AS n FROM batches b WHERE ${where}`, args)).rows[0].n) : null;
    return pageOf(r.rows, limit, (x: any) => String(x.id), total);
  });

  // Totals of the batches in a period (same date rule and ?status= as the list), and the oil made per oil product.
  // Money: output_value, seed_cost (see VALUE_JOINS) and margin (MARGIN: batches with both sides known, margin_batches); unpriced_batches / uncosted_batches = batches left out
  // of the value / the seed cost. Each oils row has price (null = no price set) and value.
  // Quantities are summed as entered on the batches, whether or not they are in stock. No row limit.
  // counts: how many batches of the period stand where, whatever ?status= is (for the filter chips).
  // Open batches are the exception to the dates: status=open and counts.open cover every day.
  app.get('/production/summary', async (req) => {
    const q = req.query as any;
    const [from, to] = [q?.from, q?.to].map((v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? v : null));
    const period = `(($1::date IS NULL OR ${DAY} >= $1) AND ($2::date IS NULL OR ${DAY} <= $2))`;
    const where = `(${period} OR $3::text = 'open') AND ($3::text IS NULL OR ${BATCH_STATUS} = $3)`;
    const args = [from, to, statusOf(q)];
    const counts: Record<string, number> = { all: 0, open: 0, closed: 0, draft: 0 };
    for (const c of (await pool.query(
      `SELECT ${BATCH_STATUS} AS status, count(*)::int AS n, (count(*) FILTER (WHERE ${period}))::int AS in_period
         FROM batches b WHERE ${period} OR ${BATCH_STATUS} = 'open' GROUP BY 1`, [from, to])).rows) {
      counts[c.status] = c.n;
      counts.all += c.in_period;
    }
    const t = (await pool.query(
      `SELECT count(*)::int AS batches, SUM(b.input_qty_kg) AS input_kg, SUM(b.oil_litres) AS oil_litres,
              SUM(b.cake_kg) AS cake_kg, SUM(b.wastage_kg) AS wastage_kg, SUM(b.total_minutes)::int AS total_minutes,
              COALESCE(SUM(val.output_value), 0) AS output_value, COALESCE(SUM(val.seed_cost), 0) AS seed_cost,
              COALESCE(SUM(${MARGIN}), 0) AS margin, (count(*) FILTER (WHERE ${MARGIN} IS NOT NULL))::int AS margin_batches,
              (count(*) FILTER (WHERE val.unpriced))::int AS unpriced_batches,
              (count(*) FILTER (WHERE val.uncosted))::int AS uncosted_batches
         FROM batches b ${VALUE_JOINS} WHERE ${where}`, args)).rows[0];
    const oils = await pool.query(
      `SELECT b.oil_product_id, o.name AS oil_product_name, count(*)::int AS batches,
              SUM(b.input_qty_kg) AS input_kg, SUM(b.oil_litres) AS oil_litres,
              MAX(p.op) AS price, SUM(b.oil_litres * p.op) AS value
         FROM batches b LEFT JOIN master_items o ON o.id=b.oil_product_id ${VALUE_JOINS}
        WHERE ${where} AND b.oil_litres IS NOT NULL
        GROUP BY b.oil_product_id, o.name ORDER BY o.name NULLS LAST, b.oil_product_id`, args);
    return {
      counts,
      // margin = output value - seed cost of the batches where both are known (MARGIN; margin_batches of them)
      totals: { ...t, yield_pct: yieldPct(t.oil_litres, t.input_kg) },
      oils: oils.rows.map((x) => ({ ...x, yield_pct: yieldPct(x.oil_litres, x.input_kg) })),
    };
  });

  // One batch, with the stock ledger rows it caused
  app.get('/production/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const rec = (await pool.query(`${SELECT} WHERE b.id=$1`, [id])).rows[0];
    if (!rec) return reply.code(404).send({ error: 'Batch not found' });
    const ledger = await pool.query(
      `SELECT l.id, l.ts, l.entry_date, l.item_key, l.qty_delta, l.move_type, l.lot_id, m.name AS item_name, m.data->>'unit' AS unit
         FROM stock_ledger l
         LEFT JOIN master_items m ON m.id::text = split_part(l.item_key, ':', 2)
        WHERE l.ref_table='batches' AND l.ref_id=$1 ORDER BY l.id`, [id]);
    // names of the extra source lots, for the form (a lot used up is no longer in the Stock page's list)
    const extraIds = (Array.isArray(rec.extra_lots) ? rec.extra_lots : []).map((e: any) => e?.lot_id).filter((n: any) => n != null);
    const names = extraIds.length ? (await pool.query(
      `SELECT i.id, ${LOT_NAME} AS lot_name, i.lot_no FROM intake i ${LOT_JOINS} WHERE i.id = ANY($1)`, [extraIds])).rows : [];
    return {
      ...rec, ledger: ledger.rows, files: await filesOf(BATCH_FILES, id), who: await whoOf(pool, ['batches'], id),
      extra_lot_names: Object.fromEntries(names.map((n) => [n.id, n.lot_name ?? n.lot_no ?? `Lot #${n.id}`])),
    };
  });

  // override: true lets stock go below zero; audit-logged
  app.post('/production', async (req, reply) => {
    const row = pick(req.body, COLS);
    const override = (req.body as any)?.override === true;
    const bad = notANumber(row) ?? notAMoment(row) ?? cleanExtraLots(row);
    if (bad) return reply.code(400).send(bad);
    return tx(async (c) => {
      const seq = (await c.query(`SELECT nextval('batch_seq') AS n`)).rows[0].n;
      const day = /^\d{4}-\d{2}-\d{2}/.test(String(row.production_date ?? '')) ? String(row.production_date).slice(0, 10) : todayIndia();
      row.batch_no = `B-${day.replaceAll('-', '')}-${String(seq).padStart(3, '0')}`;
      row.total_minutes = batchMinutes(row.start_time, row.end_time);
      let rec = await insertRow(c, 'batches', row);
      rec = await syncStock(c, rec, override);
      await attachFiles(c, BATCH_FILES, rec.id, req.body); // photos taken before the batch was saved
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
    const bad = notANumber(row) ?? notAMoment(row) ?? cleanExtraLots(row);
    if (bad) return reply.code(400).send(bad);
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

  // Photos: POST /production/files, GET /production/files/:id, DELETE /production/files/:id (see files.ts)
  fileRoutes(app, BATCH_FILES);
}
