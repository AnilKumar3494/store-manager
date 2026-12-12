// Production reports. Read only: everything comes from the batches table and nothing is written.
// Every route takes ?from=YYYY-MM-DD&to=YYYY-MM-DD (both optional) and returns { rows, totals }.
// Draft batches (nothing entered: no start time, no input, no output) are left out of every report.
// Quantities are summed as entered on the batches, whether or not they are in stock. No row limit.
// Money (Batch report, Ganuga-wise, Bull-wise, Product-wise) comes from VALUE_JOINS / MARGIN in production.ts: selling
// prices and lot rates as they are now, never stored. Output value = oil L x price + cake kg x price (an unpriced
// product adds nothing); seed cost = input kg x the source lot's rate; margin only for batches where both are known.
// Their totals are added up from the rows and match /production/summary for the same dates.
import type { FastifyInstance } from 'fastify';
import { yieldPct } from '@oilstore/shared';
import { pool } from './db.js';
import { BATCH_NAME, BATCH_STATUS, DAY, MARGIN, VALUE_JOINS } from './production.js';
import { LOT_JOINS, LOT_NAME } from './intake.js';

const PERIOD = `($1::date IS NULL OR ${DAY} >= $1) AND ($2::date IS NULL OR ${DAY} <= $2) AND ${BATCH_STATUS} <> 'draft'`;
const NEWEST = `ORDER BY ${DAY} DESC, b.id DESC`;
const YMD = (sql: string) => `to_char(${sql}, 'YYYY-MM-DD')`;

/** from / to of the request; anything that is not a date counts as "no limit". */
const period = (query: any) =>
  [query?.from, query?.to].map((v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? v : null));

const n = (v: any) => (v == null || v === '' ? null : Number(v));
const round = (v: number | null, d = 1) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);

/** Sum of one column over the rows; empty values count as nothing. */
const sum = (rows: any[], key: string) =>
  Math.round(rows.reduce((t, r) => t + (Number(r[key]) || 0), 0) * 1000) / 1000;

/** kg crushed per hour run, from the input of the batches that have a time only. */
const perHour = (kg: any, minutes: any) => (Number(minutes) > 0 && kg != null ? round(Number(kg) / (Number(minutes) / 60)) : null);

/** Names of the people / animals / Ganugas in a group, without empty ones. */
const NAMES = (alias: string) => `COALESCE(array_agg(DISTINCT ${alias}.name) FILTER (WHERE ${alias}.name IS NOT NULL), '{}')`;

/** Money of a group of batches (needs VALUE_JOINS): see the note at the top. */
const MONEY_SUMS = `
  COALESCE(SUM(val.output_value), 0) AS output_value, SUM(val.seed_cost) AS seed_cost, SUM(${MARGIN}) AS margin,
  (count(*) FILTER (WHERE ${MARGIN} IS NOT NULL))::int AS margin_batches,
  (count(*) FILTER (WHERE val.unpriced))::int AS unpriced_batches, (count(*) FILTER (WHERE val.uncosted))::int AS uncosted_batches`;
const MONEY_KEYS = ['output_value', 'seed_cost', 'margin', 'margin_batches', 'unpriced_batches', 'uncosted_batches'];
/** Money totals added up from the rows (money to paise). */
const moneyTotals = (rows: any[]) => Object.fromEntries(MONEY_KEYS.map((k) => [k, k.endsWith('_batches')
  ? rows.reduce((t, r) => t + (Number(r[k]) || 0), 0) : Math.round(rows.reduce((t, r) => t + (Number(r[k]) || 0), 0) * 100) / 100]));

/** Grouped figures (Ganuga-wise, Bull-wise) for one master column, with the names of the other two. */
const GROUP_FIGURES = `
  count(*)::int AS batches, count(DISTINCT ${DAY})::int AS days_worked,
  SUM(b.input_qty_kg) AS input_kg, SUM(b.oil_litres) AS oil_litres, SUM(b.cake_kg) AS cake_kg, SUM(b.wastage_kg) AS wastage_kg,
  COALESCE(SUM(b.total_minutes), 0)::int AS total_minutes,
  (count(*) FILTER (WHERE b.total_minutes > 0))::int AS timed_batches,
  MAX(b.total_minutes)::int AS longest_minutes,
  SUM(b.input_qty_kg) FILTER (WHERE b.total_minutes > 0) AS timed_input_kg,
  ${YMD(`MIN(${DAY})`)} AS first_day, ${YMD(`MAX(${DAY})`)} AS last_day,
  ${MONEY_SUMS}`;

const JOINS = `
  LEFT JOIN master_items g ON g.id=b.ganuga_id
  LEFT JOIN master_items e ON e.id=b.employee_id
  LEFT JOIN master_items bl ON bl.id=b.bull_id`;

/** The worked-out figures of a group row, and the totals over all groups. */
function grouped(raw: any[]) {
  const all = sum(raw, 'total_minutes');
  const rows = raw.map((x) => ({
    ...x,
    yield_pct: yieldPct(x.oil_litres, x.input_kg),
    kg_per_hour: perHour(x.timed_input_kg, x.total_minutes),
    avg_minutes: x.timed_batches ? Math.round(x.total_minutes / x.timed_batches) : null, // per batch with a time
    minutes_per_day: x.days_worked && x.total_minutes ? Math.round(x.total_minutes / x.days_worked) : null,
    time_share_pct: all ? round((x.total_minutes / all) * 100) : null, // share of all hours run in the period
  }));
  const totals: Record<string, any> = {};
  for (const k of ['batches', 'input_kg', 'oil_litres', 'cake_kg', 'wastage_kg', 'total_minutes', 'timed_batches', 'timed_input_kg']) totals[k] = sum(rows, k);
  totals.yield_pct = yieldPct(totals.oil_litres, totals.input_kg);
  totals.kg_per_hour = perHour(totals.timed_input_kg, totals.total_minutes);
  totals.avg_minutes = totals.timed_batches ? Math.round(totals.total_minutes / totals.timed_batches) : null;
  totals.groups = rows.length;
  Object.assign(totals, moneyTotals(rows));
  return { rows, totals };
}

export function reportRoutes(app: FastifyInstance) {
  // Batch report: what went in and what came out of each batch, newest first.
  // material_avg_yield: the period's oil yield of all batches of the same material (only when 2 or more have one),
  // so a batch can be compared with its own kind.
  app.get('/reports/batches', async (req) => {
    const { rows: raw } = await pool.query(
      `SELECT b.id, ${YMD(DAY)} AS day, b.batch_no, ${BATCH_NAME} AS batch_name, ${BATCH_STATUS} AS status,
              g.name AS ganuga_name, e.name AS employee_name, bl.name AS bull_name,
              b.material_id, m.name AS material_name, b.grade, i.lot_no, ${LOT_NAME} AS lot_name,
              b.input_qty_kg, b.input_moisture, b.start_time, b.end_time, b.total_minutes,
              o.name AS oil_product_name, b.oil_litres, ck.name AS cake_product_name, b.cake_kg, b.wastage_kg,
              b.lot_id, p.op AS oil_price, p.cp AS cake_price, p.rate AS lot_rate,
              val.output_value, val.seed_cost, val.unpriced, val.uncosted, ${MARGIN} AS margin,
              (${MARGIN} IS NOT NULL)::int AS margin_batches, val.unpriced::int AS unpriced_batches, val.uncosted::int AS uncosted_batches
         FROM batches b ${JOINS}
         LEFT JOIN master_items m ON m.id=b.material_id
         LEFT JOIN master_items o ON o.id=b.oil_product_id
         LEFT JOIN master_items ck ON ck.id=b.cake_product_id
         LEFT JOIN intake i ON i.id=b.lot_id ${LOT_JOINS} ${VALUE_JOINS}
        WHERE ${PERIOD} ${NEWEST}`, period(req.query));
    const hasYield = (r: any) => n(r.input_qty_kg) && n(r.oil_litres) != null;
    const byMaterial = new Map<string, { input: number; oil: number; count: number }>();
    for (const r of raw.filter(hasYield)) {
      const k = String(r.material_id ?? '');
      const t = byMaterial.get(k) ?? { input: 0, oil: 0, count: 0 };
      t.input += Number(r.input_qty_kg); t.oil += Number(r.oil_litres); t.count += 1;
      byMaterial.set(k, t);
    }
    const rows = raw.map((r) => {
      const m = byMaterial.get(String(r.material_id ?? ''));
      return {
        ...r,
        yield_pct: yieldPct(r.oil_litres, r.input_qty_kg),
        cake_pct: yieldPct(r.cake_kg, r.input_qty_kg),
        kg_per_hour: perHour(r.input_qty_kg, r.total_minutes),
        material_avg_yield: m && m.count >= 2 ? yieldPct(m.oil, m.input) : null,
      };
    });
    const timed = rows.filter((r) => Number(r.total_minutes) > 0);
    const oil = sum(rows, 'oil_litres'), input = sum(rows, 'input_qty_kg');
    return {
      rows,
      totals: {
        batches: rows.length, input_kg: input, oil_litres: oil, cake_kg: sum(rows, 'cake_kg'), wastage_kg: sum(rows, 'wastage_kg'),
        total_minutes: sum(rows, 'total_minutes'), yield_pct: yieldPct(oil, input),
        kg_per_hour: perHour(sum(timed, 'input_qty_kg'), sum(timed, 'total_minutes')),
        open: rows.filter((r) => r.status === 'open').length,
        ...moneyTotals(rows),
      },
    };
  });

  // Ganuga-wise: one row per Ganuga, with who worked it (employees) and which bulls turned it
  app.get('/reports/ganuga', async (req) => {
    const r = await pool.query(
      `SELECT b.ganuga_id AS id, g.name, ${GROUP_FIGURES}, ${NAMES('e')} AS employees, ${NAMES('bl')} AS bulls
         FROM batches b ${JOINS} ${VALUE_JOINS}
        WHERE ${PERIOD}
        GROUP BY b.ganuga_id, g.name
        ORDER BY SUM(b.oil_litres) DESC NULLS LAST, g.name NULLS LAST`, period(req.query));
    return grouped(r.rows);
  });

  // Bull-wise: one row per bull, with its working time (hours run, per batch, per working day, longest batch),
  // what it crushed, and on which Ganugas and with whom. Most hours first.
  app.get('/reports/bulls', async (req) => {
    const r = await pool.query(
      `SELECT b.bull_id AS id, bl.name, ${GROUP_FIGURES}, ${NAMES('g')} AS ganugas, ${NAMES('e')} AS employees
         FROM batches b ${JOINS} ${VALUE_JOINS}
        WHERE ${PERIOD}
        GROUP BY b.bull_id, bl.name
        ORDER BY COALESCE(SUM(b.total_minutes), 0) DESC, bl.name NULLS LAST`, period(req.query));
    return grouped(r.rows);
  });

  // Product-wise: what the batches made, one row per oil or oil cake product (part = oil | cake; a batch with no
  // product picked = a row with id null), with the quantity (oil in litres, cake in kg), its selling price now and
  // the value. Rows without a price have value null and count in unpriced_batches. Biggest value first.
  // The values add up to the output value of the Batch report and /production/summary.
  app.get('/reports/products', async (req) => {
    const { rows: raw } = await pool.query(
      `WITH v AS (
         SELECT b.oil_product_id AS product_id, 'oil' AS part, b.oil_litres AS qty, p.op AS price
           FROM batches b ${VALUE_JOINS} WHERE ${PERIOD} AND COALESCE(b.oil_litres, 0) <> 0
         UNION ALL
         SELECT b.cake_product_id, 'cake', b.cake_kg, p.cp
           FROM batches b ${VALUE_JOINS} WHERE ${PERIOD} AND COALESCE(b.cake_kg, 0) <> 0)
       SELECT v.product_id AS id, m.name, v.part, count(*)::int AS batches, SUM(v.qty) AS qty, MAX(v.price) AS price,
              SUM(v.qty * v.price) AS value, (count(*) FILTER (WHERE v.price IS NULL))::int AS unpriced_batches
         FROM v LEFT JOIN master_items m ON m.id=v.product_id
        GROUP BY v.product_id, m.name, v.part
        ORDER BY SUM(v.qty * v.price) DESC NULLS LAST, v.part DESC, m.name NULLS LAST`, period(req.query));
    const total = Math.round(raw.reduce((t, r) => t + (Number(r.value) || 0), 0) * 100) / 100;
    const rows = raw.map((r) => ({ ...r, share_pct: total && r.value != null ? round((Number(r.value) / total) * 100) : null }));
    const part = (x: string) => rows.filter((r) => r.part === x);
    return {
      rows,
      totals: {
        products: rows.filter((r) => r.id != null).length, output_value: total,
        oil_litres: sum(part('oil'), 'qty'), cake_kg: sum(part('cake'), 'qty'),
        unpriced_products: rows.filter((r) => r.price == null).length,
      },
    };
  });

  // Wastage and damage entered on batches: only batches that have a figure or a reason
  app.get('/reports/wastage', async (req) => {
    const { rows: raw } = await pool.query(
      `SELECT b.id, ${YMD(DAY)} AS day, b.batch_no, ${BATCH_NAME} AS batch_name, g.name AS ganuga_name, m.name AS material_name,
              b.input_qty_kg, b.wastage_kg, b.damage_qty, b.damage_reason
         FROM batches b
         LEFT JOIN master_items g ON g.id=b.ganuga_id
         LEFT JOIN master_items m ON m.id=b.material_id
        WHERE ${PERIOD}
          AND (COALESCE(b.wastage_kg, 0) <> 0 OR COALESCE(b.damage_qty, 0) <> 0 OR COALESCE(btrim(b.damage_reason), '') <> '')
        ${NEWEST}`, period(req.query));
    const rows = raw.map((r) => ({ ...r, wastage_pct: yieldPct(r.wastage_kg, r.input_qty_kg) }));
    const withInput = rows.filter((r) => n(r.wastage_kg) != null && n(r.input_qty_kg));
    return {
      rows,
      totals: {
        batches: rows.length, wastage_kg: sum(rows, 'wastage_kg'), damage_qty: sum(rows, 'damage_qty'),
        wastage_pct: yieldPct(sum(withInput, 'wastage_kg'), sum(withInput, 'input_qty_kg')),
      },
    };
  });
}
