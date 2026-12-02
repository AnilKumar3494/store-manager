// Raw material intake. Nothing is required; an empty entry saves.
// Stock: an entry counts in stock only while its quality status is Accepted.
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { INTAKE_REF, intakeNet, intakeTotal, rawKey, cleanNumber } from '@oilstore/shared';
import { audit, insertRow, pick, pool, tx, updateRow } from './db.js';
import { postLedger } from './ledger.js';

const COLS = [
  'purchase_date', 'invoice_no', 'material_id', 'grade', 'qty_kg', 'rate_per_kg',
  'supplier_id', 'supplier_location', 'net_kg', 'moisture_pct', 'quality_status', 'location_id', 'remarks',
];

/**
 * A lot's readable name: "Groundnut · Grade A · 7 Nov 2026 · Sri Lakshmi Traders" (parts that are
 * not set are left out; null when none is). For any query that has intake as i and LOT_JOINS.
 */
export const LOT_NAME = `NULLIF(concat_ws(' · ', lm.name, 'Grade ' || i.grade, to_char(i.purchase_date, 'FMDD Mon YYYY'), ls.name), '')`;
export const LOT_JOINS = `
    LEFT JOIN master_items lm ON lm.id=i.material_id
    LEFT JOIN master_items ls ON ls.id=i.supplier_id`;

const SELECT = `
  SELECT i.*, lm.name AS material_name, ls.name AS supplier_name, l.name AS location_name, ${LOT_NAME} AS lot_name
    FROM intake i ${LOT_JOINS}
    LEFT JOIN master_items l ON l.id=i.location_id`;

// The day an entry belongs to in the date filter: its purchase date, else the day it was entered
const DAY = `COALESCE(i.purchase_date, (i.created_at AT TIME ZONE 'Asia/Kolkata')::date)`;

const NUMBERS: Record<string, string> = {
  qty_kg: 'Supplier weight', net_kg: 'Measured weight', rate_per_kg: 'Rate per kg', moisture_pct: 'Moisture %',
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

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Make the ledger agree with the entry. Works out what the entry should hold in stock
 * (its weight under its material if Accepted, else nothing), compares it with the ledger rows
 * already written for it, and adds a row only for the difference. Saving twice adds nothing.
 */
async function syncStock(c: pg.PoolClient, rec: any, allowNegative = false) {
  const want = new Map<string, number>();
  const net = intakeNet(rec);
  if (rec.quality_status === 'Accepted' && rec.material_id != null && net) want.set(rawKey(rec.material_id), net);

  const have = new Map<string, number>();
  const r = await c.query(
    `SELECT item_key, SUM(qty_delta) AS q FROM stock_ledger WHERE ref_table=$2 AND ref_id=$1 GROUP BY item_key`, [rec.id, INTAKE_REF]);
  for (const row of r.rows) have.set(row.item_key, Number(row.q));

  // removals first, so a refused one stops the save before anything is added
  const keys = [...new Set([...want.keys(), ...have.keys()])].sort();
  const diffs = keys.map((k) => ({ k, diff: round3((want.get(k) ?? 0) - (have.get(k) ?? 0)) }))
    .filter((d) => d.diff !== 0).sort((a, b) => a.diff - b.diff);
  for (const { k, diff } of diffs) {
    await postLedger(c, {
      itemKey: k, qty: diff, moveType: have.has(k) ? 'inward_correction' : 'inward',
      refTable: INTAKE_REF, refId: rec.id, lotId: rec.id, note: rec.lot_no, entryDate: rec.purchase_date,
    }, allowNegative);
  }
  const posted = want.size > 0;
  return posted === rec.posted ? rec : updateRow(c, 'intake', rec.id, { posted });
}

// A photo without the picture itself
const FILE_COLS = `id, intake_id, kind, file_name, mime, size_bytes, archived_at, created_at`;
// What a photo shows; anything else counts as an invoice
const FILE_KINDS = ['invoice', 'moisture'];

export function intakeRoutes(app: FastifyInstance) {
  // ?from=YYYY-MM-DD&to=YYYY-MM-DD limit by purchase date (entries without one: the day they were entered)
  app.get('/intake', async (req) => {
    const { from, to } = req.query as any;
    const r = await pool.query(
      `${SELECT} WHERE ($1::date IS NULL OR ${DAY} >= $1) AND ($2::date IS NULL OR ${DAY} <= $2)
       ORDER BY i.id DESC LIMIT 500`,
      [from || null, to || null],
    );
    return r.rows;
  });

  // One entry, with the stock ledger rows it caused and its photos, each with its kind (archived ones left out)
  app.get('/intake/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const rec = (await pool.query(`${SELECT} WHERE i.id=$1`, [id])).rows[0];
    if (!rec) return reply.code(404).send({ error: 'Intake entry not found' });
    const ledger = await pool.query(
      `SELECT id, ts, entry_date, item_key, qty_delta, move_type FROM stock_ledger
        WHERE ref_table=$2 AND ref_id=$1 ORDER BY id`, [id, INTAKE_REF]);
    const files = await pool.query(
      `SELECT ${FILE_COLS} FROM intake_files WHERE intake_id=$1 AND archived_at IS NULL ORDER BY id`, [id]);
    return { ...rec, ledger: ledger.rows, files: files.rows };
  });

  // override: true lets stock go below zero (only matters for a negative quantity); audit-logged.
  // file_ids: photos uploaded before the entry was saved; they are attached to it here.
  app.post('/intake', async (req, reply) => {
    const row = pick(req.body, COLS);
    const override = (req.body as any)?.override === true;
    const fileIds = [(req.body as any)?.file_ids].flat().map(Number).filter(Number.isInteger);
    const bad = notANumber(row);
    if (bad) return reply.code(400).send(bad);
    return tx(async (c) => {
      const seq = (await c.query(`SELECT nextval('lot_seq') AS n`)).rows[0].n;
      row.lot_no = `LOT-${String(seq).padStart(4, '0')}`;
      row.total_value = intakeTotal(row);
      let rec = await insertRow(c, 'intake', row);
      rec = await syncStock(c, rec, override);
      if (fileIds.length) {
        await c.query(`UPDATE intake_files SET intake_id=$1 WHERE id = ANY($2::int[]) AND intake_id IS NULL`, [rec.id, fileIds]);
      }
      await audit(c, undefined, override ? 'create (override)' : 'create', 'intake', rec.id, null, rec);
      return rec;
    });
  });

  // Send only what changes. Changing weight, material or quality status corrects stock with new ledger rows.
  app.put('/intake/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const row = pick(req.body, COLS);
    // a correction that would take stock below zero is refused (409) unless override: true is sent; audit-logged
    const override = (req.body as any)?.override === true;
    const bad = notANumber(row);
    if (bad) return reply.code(400).send(bad);
    return tx(async (c) => {
      const old = (await c.query(`SELECT * FROM intake WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!old) return reply.code(404).send({ error: 'Intake entry not found' });
      row.total_value = intakeTotal({ ...old, ...row });
      let rec = await updateRow(c, 'intake', id, row);
      rec = await syncStock(c, rec, override);
      await audit(c, undefined, override ? 'update (override)' : 'update', 'intake', id, old, rec);
      return rec;
    });
  });

  // Photos (invoice, moisture meter). The picture is sent as base64 text and kept in the database, saved as soon as it is picked.
  // { intake_id, kind, file_name, mime, data }: intake_id is empty while the entry is not saved yet;
  // kind is 'invoice' (also when missing or unknown) or 'moisture'. Audit-logged.
  app.post('/intake/files', { bodyLimit: 30 * 1024 * 1024 }, async (req) => {
    const b = (req.body ?? {}) as any;
    const bytes = Buffer.from(String(b.data ?? '').replace(/^data:[^,]*,/, ''), 'base64');
    const intakeId = Number.isInteger(Number(b.intake_id)) && b.intake_id !== '' && b.intake_id != null ? Number(b.intake_id) : null;
    const kind = FILE_KINDS.includes(b.kind) ? b.kind : 'invoice';
    return tx(async (c) => {
      const r = await c.query(
        `INSERT INTO intake_files (intake_id, kind, file_name, mime, size_bytes, bytes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${FILE_COLS}`,
        [intakeId, kind, b.file_name || null, b.mime || null, bytes.length, bytes]);
      await audit(c, undefined, 'upload', 'intake_files', r.rows[0].id, null, r.rows[0]);
      return r.rows[0];
    });
  });

  // The picture itself
  app.get('/intake/files/:id', async (req, reply) => {
    const r = await pool.query(`SELECT mime, bytes FROM intake_files WHERE id=$1`, [Number((req.params as any).id)]);
    if (!r.rows[0]) return reply.code(404).send({ error: 'Photo not found' });
    return reply.type(r.rows[0].mime || 'application/octet-stream').send(r.rows[0].bytes);
  });

  // "Delete" for the user: the photo is archived and no longer shown. The row and the picture stay. Audit-logged.
  app.delete('/intake/files/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    return tx(async (c) => {
      const old = (await c.query(`SELECT ${FILE_COLS} FROM intake_files WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!old) return reply.code(404).send({ error: 'Photo not found' });
      if (old.archived_at) return old;
      const r = await c.query(`UPDATE intake_files SET archived_at=now() WHERE id=$1 RETURNING ${FILE_COLS}`, [id]);
      await audit(c, undefined, 'archive', 'intake_files', id, old, r.rows[0]);
      return r.rows[0];
    });
  });
}
