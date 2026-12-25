// Notifications for admins (dev-notifications, 2026-12-25). In the app only: no SMS, e-mail or push.
// Worked out when read from what is already stored, so an item drops off by itself once it stops being true:
//   review    intake entries someone asked an admin to review (review_requests), while still Needs review
//   change    sale changes waiting for approval (change_requests pending)
//   override  saves that took stock below zero ("Save anyway"), last 7 days (audit_log actions "... (override)")
//   low       items at or below their minimum stock (the GET /stock rule, today's stock)
//   owed      sales unpaid or part paid, more than 30 days old (the Reports > Payments rule)
//   unclosed  past days with something recorded and not closed (Daily Closing), last 30 days
// Each item has a key, a kind, a title, one line of detail, a link to the record and a time. Done / Undo is stored per
// admin (notification_marks: the latest row of that admin and key counts), so one admin's Done does not hide it from
// another. Keys carry what makes the item new again: low stock = the item's latest stock movement, so Done hides it
// until its stock moves again; a review asked again is a new request.
//
// GET  /notifications?status=waiting|done|all&kind=   (admin) { rows, counts: { waiting, done, kinds: { <kind>: waiting } } }
// POST /notifications/done  { keys: [...] }           (admin) marks them done for this admin
// POST /notifications/undo  { keys: [...] }           (admin) back to waiting for this admin
// POST /intake/:id/review-request { note }            (anyone signed in) asks the admins to review an intake entry
import type { FastifyInstance } from 'fastify';
import { NOTIFICATION_KINDS } from '@oilstore/shared';
import { audit, insertRow, pool, tx } from './db.js';
import { LOT_JOINS, LOT_NAME } from './intake.js';
import { BATCH_NAME } from './production.js';
import { salesOf } from './salesReports.js';
import { TODAY_INDIA } from './ledger.js';
import { headline } from './closing.js';

export const OVERRIDE_DAYS = 7;
export const OWED_DAYS = 30;
export const UNCLOSED_DAYS = 30;

export interface Note { key: string; kind: string; title: string; detail: string | null; link: string | null; at: string; done?: boolean; done_at?: string | null }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayText = (v: any) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? ''));
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : String(v);
};
const num = (v: any, dp = 3) => Number(v).toLocaleString('en-IN', { maximumFractionDigits: dp });
const money = (v: any) => {
  const n = Number(v ?? 0);
  const paise = Math.abs(Math.round(n * 100)) % 100 !== 0;
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: paise ? 2 : 0, maximumFractionDigits: 2 })}`;
};
const unitShort = (u: any) => (u === 'litre' ? 'L' : u || '');
const shift = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const blank = (v: any) => v === undefined || v === null || String(v).trim() === '';
const iso = (v: any) => (v instanceof Date ? v.toISOString() : String(v));

/** Where an override save opens, and its name. */
const OVERRIDE_WHAT: Record<string, string> = { intake: 'Intake', inward: 'Intake', batches: 'Batch', sales: 'Sale', stock_ledger: 'Stock adjustment', change_requests: 'Approved change' };

/** Every notification that holds now (no Done state yet), newest first. */
export async function workOut(): Promise<Note[]> {
  const today = (await pool.query(`SELECT ${TODAY_INDIA}::text AS d`)).rows[0].d as string;
  const [reviews, changes, overrides, low, owed, closings, figs] = await Promise.all([
    // the latest request per entry, while the entry is still Needs review
    pool.query(
      `SELECT DISTINCT ON (rr.intake_id) rr.id, rr.intake_id, rr.note, rr.created_at, COALESCE(u.name, u.username) AS who,
              ${LOT_NAME} AS lot_name, i.lot_no
         FROM review_requests rr JOIN intake i ON i.id = rr.intake_id ${LOT_JOINS}
         LEFT JOIN users u ON u.id = rr.created_by
        WHERE i.quality_status = 'Needs review'
        ORDER BY rr.intake_id, rr.id DESC`),
    pool.query(
      `SELECT r.id, r.entity, r.entity_id, r.reason, r.requested_at, COALESCE(u.name, u.username) AS who,
              s.invoice_no, c.name AS customer_name
         FROM change_requests r LEFT JOIN users u ON u.id = r.requested_by
         LEFT JOIN sales s ON r.entity = 'sales' AND s.id = r.entity_id LEFT JOIN master_items c ON c.id = s.customer_id
        WHERE r.status = 'pending'`),
    pool.query(
      `SELECT a.id, a.ts, a.action, a.entity, a.entity_id, COALESCE(u.name, u.username) AS who,
              a.new_value->>'item_key' AS item_key, a.new_value->>'qty_delta' AS qty_delta, a.new_value->>'balance' AS balance,
              a.new_value->>'entity_id' AS req_entity_id,
              CASE WHEN a.entity IN ('intake', 'inward') THEN (SELECT COALESCE(${LOT_NAME}, i.lot_no) FROM intake i ${LOT_JOINS} WHERE i.id = a.entity_id)
                   WHEN a.entity = 'batches' THEN (SELECT COALESCE(${BATCH_NAME}, b.batch_no) FROM batches b WHERE b.id = a.entity_id)
                   WHEN a.entity = 'sales' THEN (SELECT concat_ws(' · ', s.invoice_no, c.name) FROM sales s LEFT JOIN master_items c ON c.id = s.customer_id WHERE s.id = a.entity_id)
                   WHEN a.entity = 'change_requests' THEN (SELECT concat_ws(' · ', s.invoice_no, c.name) FROM change_requests r
                     JOIN sales s ON r.entity = 'sales' AND s.id = r.entity_id LEFT JOIN master_items c ON c.id = s.customer_id WHERE r.id = a.entity_id)
              END AS name,
              (SELECT r.entity_id FROM change_requests r WHERE a.entity = 'change_requests' AND r.id = a.entity_id AND r.entity = 'sales') AS sale_id
         FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
        WHERE a.action LIKE '%(override)%' AND a.ts > now() - interval '${OVERRIDE_DAYS} days'`),
    // the GET /stock rule: active items with a minimum, today's stock at or below it; the item's latest movement
    pool.query(
      `WITH m AS (SELECT id, kind, name, data, CASE WHEN kind = 'material' THEN 'raw:' || id ELSE 'fg:' || id END AS item_key
                    FROM master_items WHERE kind IN ('material', 'product') AND active
                     AND COALESCE(data->>'min_stock', '') ~ '^\\s*-?[0-9]+(\\.[0-9]+)?\\s*$')
       SELECT m.item_key, m.name, m.data->>'unit' AS unit, (m.data->>'min_stock')::numeric AS min_stock,
              COALESCE((SELECT SUM(l.qty_delta) FROM stock_ledger l WHERE l.item_key = m.item_key AND l.entry_date <= ${TODAY_INDIA}), 0) AS balance,
              (SELECT max(l.id) FROM stock_ledger l WHERE l.item_key = m.item_key) AS last_row,
              (SELECT max(l.ts) FROM stock_ledger l WHERE l.item_key = m.item_key) AS last_ts
         FROM m`),
    salesOf({ to: shift(today, -(OWED_DAYS + 1)) }),
    pool.query(`SELECT DISTINCT ON (day) to_char(day, 'YYYY-MM-DD') AS day, action FROM day_closings
                 WHERE day BETWEEN $1 AND $2 ORDER BY day, id DESC`, [shift(today, -UNCLOSED_DAYS), shift(today, -1)]),
    headline(pool, shift(today, -UNCLOSED_DAYS), shift(today, -1)),
  ]);
  const out: Note[] = [];

  for (const r of reviews.rows) {
    out.push({
      key: `review:${r.id}`, kind: 'review', title: `Review asked: ${r.lot_name ?? r.lot_no ?? `Intake #${r.intake_id}`}`,
      detail: [r.who ? `By ${r.who}` : '', blank(r.note) ? '' : String(r.note)].filter(Boolean).join(' · ') || null,
      link: `/intake/${r.intake_id}`, at: iso(r.created_at),
    });
  }
  for (const r of changes.rows) {
    const name = r.entity === 'sales' ? [r.invoice_no ?? `Sale #${r.entity_id}`, r.customer_name].filter(Boolean).join(' · ') : `${r.entity} #${r.entity_id}`;
    out.push({
      key: `change:${r.id}`, kind: 'change', title: `Change waiting: ${name}`,
      detail: [r.who ? `By ${r.who}` : '', blank(r.reason) ? '' : `Reason: ${r.reason}`].filter(Boolean).join(' · ') || null,
      link: '/approvals', at: iso(r.requested_at),
    });
  }
  for (const r of overrides.rows) {
    const what = OVERRIDE_WHAT[r.entity] ?? r.entity;
    let link: string | null = null;
    let name = r.name as string | null;
    if (r.entity === 'intake' || r.entity === 'inward') link = `/intake/${r.entity_id}`;
    else if (r.entity === 'batches') link = `/production/${r.entity_id}`;
    else if (r.entity === 'sales') link = `/sales/${r.entity_id}`;
    else if (r.entity === 'change_requests') link = r.sale_id ? `/sales/${r.sale_id}` : '/approvals';
    else if (r.entity === 'stock_ledger' && r.item_key) {
      link = `/stock/ledger?item_key=${encodeURIComponent(r.item_key)}`;
      name = (await itemName(r.item_key)) ?? r.item_key;
    }
    const after = r.entity === 'stock_ledger' && !blank(r.balance) ? Number(r.balance) : null; // the stock after the save
    out.push({
      key: `override:${r.id}`, kind: 'override', title: `Stock below zero: ${what}${name ? ` ${name}` : ''}`,
      detail: [r.who ? `Saved anyway by ${r.who}` : 'Saved anyway', after != null && after < 0 ? `now ${num(after)}` : ''].filter(Boolean).join(' · '),
      link, at: iso(r.ts),
    });
  }
  for (const r of low.rows) {
    const bal = Number(r.balance), min = Number(r.min_stock);
    if (!(bal <= min)) continue;
    const unit = unitShort(r.unit) || (String(r.item_key).startsWith('raw:') ? 'kg' : '');
    out.push({
      key: `low:${r.item_key}:${r.last_row ?? 0}`, kind: 'low', title: `${bal < 0 ? 'Below zero' : 'Low stock'}: ${r.name ?? r.item_key}`,
      detail: `${num(bal)}${unit ? ` ${unit}` : ''} in stock · minimum ${num(min)}${unit ? ` ${unit}` : ''}`,
      link: `/stock/ledger?item_key=${encodeURIComponent(r.item_key)}`, at: r.last_ts ? iso(r.last_ts) : `${today}T00:00:00+05:30`,
    });
  }
  for (const s of owed.filter((x: any) => Number(x.not_paid) > 0)) {
    out.push({
      key: `owed:${s.id}`, kind: 'owed', title: `Not paid: ${[s.invoice_no ?? `Sale #${s.id}`, s.customer_name].filter(Boolean).join(' · ')}`,
      detail: `${money(s.not_paid)} due · ${s.payment_status ?? 'Unpaid'} · ${s.age_days} days since ${dayText(s.day)}`,
      link: `/sales/${s.id}`, at: `${s.day}T00:00:00+05:30`,
    });
  }
  const closed = new Map(closings.rows.map((c) => [c.day, c.action]));
  for (const [day, f] of figs) {
    if (closed.get(day) === 'close') continue;
    const any = Object.values(f).some((v) => Number(v) !== 0);
    if (!any) continue;
    out.push({
      key: `unclosed:${day}`, kind: 'unclosed', title: `Day not closed: ${dayText(day)}`,
      detail: [closed.get(day) === 'reopen' ? 'Reopened' : '', f.sales ? `${f.sales} sale${f.sales === 1 ? '' : 's'} · ${money(f.total_value)}` : '',
        f.cash_expected ? `cash expected ${money(f.cash_expected)}` : '', f.batches ? `${f.batches} batch${f.batches === 1 ? '' : 'es'}` : '',
        f.intake_entries ? `${f.intake_entries} intake` : ''].filter(Boolean).join(' · ') || 'Stock moved',
      link: `/closing/${day}`, at: `${day}T23:59:00+05:30`,
    });
  }
  const order = NOTIFICATION_KINDS.map((k) => k.value);
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : order.indexOf(a.kind) - order.indexOf(b.kind)));
}

async function itemName(key: string) {
  const id = Number(String(key).split(':')[1]);
  if (!Number.isInteger(id)) return null;
  return ((await pool.query(`SELECT name FROM master_items WHERE id = $1`, [id])).rows[0]?.name as string) ?? null;
}

/** The keys this admin has marked done (latest row per key = done), with when. */
async function doneOf(userId: number) {
  const r = await pool.query(
    `SELECT DISTINCT ON (key) key, action, created_at FROM notification_marks WHERE user_id = $1 ORDER BY key, id DESC`, [userId]);
  return new Map(r.rows.filter((x) => x.action === 'done').map((x) => [x.key as string, iso(x.created_at)]));
}

const keysOf = (b: any) => (Array.isArray(b?.keys) ? b.keys : [b?.key]).filter((k: any) => typeof k === 'string' && k.trim()).map((k: string) => k.trim()).slice(0, 500);

export function notificationRoutes(app: FastifyInstance) {
  app.get('/notifications', async (req) => {
    const q = (req.query ?? {}) as any;
    const status = q.status === 'done' || q.status === 'all' ? q.status : 'waiting';
    const kind = NOTIFICATION_KINDS.some((k) => k.value === q.kind) ? q.kind : null;
    const [all, done] = await Promise.all([workOut(), doneOf(req.user!.id)]);
    const marked = all.map((n) => ({ ...n, done: done.has(n.key), done_at: done.get(n.key) ?? null }));
    const kinds: Record<string, number> = Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k.value, 0]));
    const doneKinds: Record<string, number> = { ...kinds };
    for (const n of marked) (n.done ? doneKinds : kinds)[n.kind] += 1;
    const rows = marked.filter((n) => (status === 'all' || (status === 'done') === n.done) && (!kind || n.kind === kind));
    return {
      rows,
      counts: { waiting: marked.filter((n) => !n.done).length, done: marked.filter((n) => n.done).length, kinds, done_kinds: doneKinds },
    };
  });

  const mark = (action: 'done' | 'undo') => async (req: any) => {
    const keys = keysOf(req.body);
    if (!keys.length) return { saved: 0 };
    await tx(async (c) => {
      for (const key of keys) await c.query(`INSERT INTO notification_marks (user_id, key, action) VALUES ($1, $2, $3)`, [req.user!.id, key, action]);
    });
    return { saved: keys.length };
  };
  app.post('/notifications/done', mark('done'));
  app.post('/notifications/undo', mark('undo'));

  // Anyone signed in: ask the admins to review an intake entry. { note } optional. Audit-logged (shown in the Activity log).
  app.post('/intake/:id/review-request', async (req, reply) => {
    const raw = (req.params as any).id;
    const id = /^\d+$/.test(String(raw)) && Number(raw) <= 2147483647 ? Number(raw) : null;
    const entry = id == null ? null : (await pool.query(`SELECT id, quality_status FROM intake WHERE id = $1`, [id])).rows[0];
    if (!entry) return reply.code(404).send({ error: 'Intake entry not found' });
    const b = (req.body ?? {}) as any;
    const note = blank(b.note) ? null : String(b.note).trim();
    return tx(async (c) => {
      const rec = await insertRow(c, 'review_requests', { intake_id: id, note });
      await audit(c, undefined, 'request review', 'review_requests', rec.id, null,
        { intake_id: id, note, quality_status: entry.quality_status });
      return { ...rec, who: req.user?.name ?? req.user?.username ?? null };
    });
  });
}

