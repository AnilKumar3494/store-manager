// Sales reports. Read only: everything comes from sales and sale_lines as the server stored them; nothing is written.
// Every route takes ?from=YYYY-MM-DD&to=YYYY-MM-DD (both optional, anything else = no limit) and ?final=yes|no
// (final sales only / not final only, anything else = all) and returns { rows, totals }. No row limit.
// The day of a sale is its sale date, else the day it was entered (India time): DAY in sales.ts.
// A sale counts as it is saved now; a change waiting for review counts only once it is approved (it is applied then).
// Totals are added up from the rows. Quantities stay in the product's unit: litres and kg are never added together.
import type { FastifyInstance } from 'fastify';
import { pool } from './db.js';
import { DAY, LINE_SUMMARY } from './sales.js';

const ymdOrNull = (v: any) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? v : null);
const finalOf = (v: any) => (v === 'yes' || v === 'no' ? v : null);
const args = (q: any) => [ymdOrNull(q?.from), ymdOrNull(q?.to), finalOf(q?.final)];

// $1 from, $2 to, $3 final (yes | no | null)
const WHERE = `($1::date IS NULL OR ${DAY} >= $1) AND ($2::date IS NULL OR ${DAY} <= $2)
   AND ($3::text IS NULL OR ($3 = 'yes') = (s.finalized_at IS NOT NULL))`;

// What is still owed on a sale: the /sales/summary rule (Paid 0, Partial its balance never below 0, else the whole total)
const NOT_PAID = `(CASE WHEN s.payment_status = 'Paid' THEN 0
                       WHEN s.payment_status = 'Partial' THEN GREATEST(COALESCE(s.total_value, 0) - COALESCE(s.amount_paid, 0), 0)
                       ELSE COALESCE(s.total_value, 0) END)`;

/** Every sale of the period with its money, what is paid and owed, and its litres / kg. Newest first. */
export const salesOf = async (q: any) => (await pool.query(
  `SELECT s.id, s.invoice_no, to_char(${DAY}, 'YYYY-MM-DD') AS day, s.customer_id, c.name AS customer_name,
          s.channel, s.payment_status, s.payment_mode, s.subtotal, s.discount_total, s.gst_total, s.round_off,
          s.extra_discount, s.total_value, s.amount_paid, s.finalized_at,
          ${NOT_PAID} AS not_paid, COALESCE(s.total_value, 0) - ${NOT_PAID} AS paid,
          (now() AT TIME ZONE 'Asia/Kolkata')::date - ${DAY} AS age_days,
          (SELECT max(r.id) FROM change_requests r WHERE r.entity = 'sales' AND r.entity_id = s.id AND r.status = 'pending') AS pending_review,
          li.line_count, li.products, li.litres, li.kg
     FROM sales s LEFT JOIN master_items c ON c.id = s.customer_id ${LINE_SUMMARY}
    WHERE ${WHERE}
    ORDER BY ${DAY} DESC, s.id DESC`, args(q))).rows;

/** Every line of the period's sales, with its product and what it needs of its sale. */
export const linesOf = async (q: any) => (await pool.query(
  `SELECT sl.id, sl.sale_id, sl.product_id, p.name AS product_name, p.data->>'unit' AS unit, p.data->>'product_type' AS product_type,
          sl.packaging_size, sl.qty, sl.rate, sl.discount, sl.extra_share, sl.taxable, sl.gst_pct, sl.gst_amount, sl.amount,
          s.customer_id, s.channel
     FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id LEFT JOIN master_items p ON p.id = sl.product_id
    WHERE ${WHERE}
    ORDER BY sl.sale_id, sl.line_no, sl.id`, args(q))).rows;

const num = (v: any) => (v == null || v === '' ? null : Number(v));
const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** Sum of a column (money: to paise; qty: 3 places). Null when no row has a value, so "-" can be shown. */
export const add = (rows: any[], key: string, places: 2 | 3 = 2) => {
  const vals = rows.map((r) => num(r[key])).filter((v): v is number => v != null);
  return vals.length ? (places === 2 ? r2 : r3)(vals.reduce((a, b) => a + b, 0)) : null;
};
/** The same, but 0 when nothing (for money figures that are always shown). */
export const add0 = (rows: any[], key: string) => add(rows, key) ?? 0;
const pctOf = (part: any, whole: any) => (num(whole) ? Math.round((Number(part ?? 0) / Number(whole)) * 1000) / 10 : null);
const distinct = (rows: any[], key: string) => new Set(rows.map((r) => r[key]).filter((v) => v != null)).size;
/** Group rows by a key (null kept as its own group). */
export function groupBy<T>(rows: T[], keyOf: (r: T) => any) {
  const m = new Map<any, T[]>();
  for (const r of rows) { const k = keyOf(r) ?? null; m.set(k, [...(m.get(k) ?? []), r]); }
  return m;
}
/** Litres and kg of some lines, by their product's unit (other units are left out of both). */
const perUnit = (lines: any[]) => ({
  litres: add(lines.filter((l) => l.unit === 'litre'), 'qty', 3),
  kg: add(lines.filter((l) => l.unit === 'kg'), 'qty', 3),
});

/** Per product of some lines: name, unit and quantity, biggest quantity first (for "Groundnut oil 40 L" lines). */
const productQty = (lines: any[]) => [...groupBy(lines.filter((l) => num(l.qty)), (l) => l.product_id)].map(([id, ls]) => ({
  id, name: ls[0].product_name ?? null, unit: ls[0].unit ?? null, qty: add(ls, 'qty', 3),
})).sort((a, b) => (b.qty ?? 0) - (a.qty ?? 0));

/**
 * The money received per payment type: the payments (not removed) recorded against the period's sales, whatever day
 * they were paid, in the order Cash, Card, UPI, other types, no type. Reports > Payments and the Dashboard use it.
 */
export const receivedByMode = async (q: any) => {
  const received = (await pool.query(
    `SELECT sp.mode AS value, count(DISTINCT sp.sale_id)::int AS sales, count(*)::int AS payments, COALESCE(SUM(sp.amount), 0) AS paid
       FROM sale_payments sp JOIN sales s ON s.id = sp.sale_id
      WHERE sp.removed_at IS NULL AND sp.amount IS NOT NULL AND ${WHERE}
      GROUP BY sp.mode`, args(q))).rows;
  const MODE_ORDER = ['Cash', 'Card', 'UPI'];
  const at = (v: any) => (v == null ? 99 : MODE_ORDER.indexOf(v) < 0 ? 98 : MODE_ORDER.indexOf(v));
  return received.map((r) => ({ value: r.value as string | null, sales: r.sales as number, payments: r.payments as number, paid: num(r.paid) ?? 0 }))
    .sort((a, b) => at(a.value) - at(b.value));
};

const AGEING = [
  { label: '0–30 days', from: 0, to: 30 },
  { label: '31–60 days', from: 31, to: 60 },
  { label: '61–90 days', from: 61, to: 90 },
  { label: 'Over 90 days', from: 91, to: null as number | null },
];

export function salesReportRoutes(app: FastifyInstance) {
  // Overview: one row per day that has a sale, newest first; totals of the period (they match /sales/summary)
  app.get('/reports/sales/overview', async (req) => {
    const sales = await salesOf(req.query);
    const rows = [...groupBy(sales, (s) => s.day)].map(([day, ss]) => ({
      day, sales: ss.length, customers: distinct(ss, 'customer_id'),
      subtotal: add0(ss, 'subtotal'), discount_total: add0(ss, 'discount_total'), gst_total: add0(ss, 'gst_total'),
      round_off: add0(ss, 'round_off'), total_value: add0(ss, 'total_value'), paid: add0(ss, 'paid'), not_paid: add0(ss, 'not_paid'),
      litres: add(ss, 'litres', 3), kg: add(ss, 'kg', 3),
    }));
    const total = add0(rows, 'total_value');
    return {
      rows,
      totals: {
        days: rows.length, sales: sales.length, customers: distinct(sales, 'customer_id'),
        subtotal: add0(rows, 'subtotal'), discount_total: add0(rows, 'discount_total'), gst_total: add0(rows, 'gst_total'),
        round_off: add0(rows, 'round_off'), total_value: total, paid: add0(rows, 'paid'), not_paid: add0(rows, 'not_paid'),
        litres: add(rows, 'litres', 3), kg: add(rows, 'kg', 3),
        avg_sale: sales.length ? r2(total / sales.length) : null,
        final: sales.filter((s) => s.finalized_at).length,
        pending_review: sales.filter((s) => s.pending_review).length,
      },
    };
  });

  // Customer-wise: one row per customer (no customer = one "Not set" row), biggest value first
  app.get('/reports/sales/customers', async (req) => {
    const [sales, lines] = await Promise.all([salesOf(req.query), linesOf(req.query)]);
    const linesBy = groupBy(lines, (l) => l.customer_id);
    const all = add0(sales, 'total_value');
    const rows = [...groupBy(sales, (s) => s.customer_id)].map(([id, ss]) => {
      const ls = linesBy.get(id) ?? [];
      return {
        id, name: ss[0].customer_name ?? null, sales: ss.length,
        total_value: add0(ss, 'total_value'), gst_total: add0(ss, 'gst_total'), paid: add0(ss, 'paid'), balance_due: add0(ss, 'not_paid'),
        unpaid_sales: ss.filter((s) => Number(s.not_paid) > 0).length,
        litres: add(ss, 'litres', 3), kg: add(ss, 'kg', 3),
        first_day: ss[ss.length - 1].day, last_day: ss[0].day,
        products: productQty(ls),
        share_pct: pctOf(add0(ss, 'total_value'), all),
      };
    }).sort((a, b) => b.total_value - a.total_value || String(a.name ?? '~').localeCompare(String(b.name ?? '~')));
    return {
      rows,
      totals: {
        customers: rows.filter((r) => r.id != null).length, sales: sales.length,
        total_value: add0(rows, 'total_value'), paid: add0(rows, 'paid'), balance_due: add0(rows, 'balance_due'),
        litres: add(rows, 'litres', 3), kg: add(rows, 'kg', 3),
      },
    };
  });

  // Product-wise: one row per product on the period's lines, biggest taxable value first.
  // gross = qty x rate; discount = gross - taxable (the line's own discount plus its share of the bill discount);
  // avg_rate = gross / qty (the rate charged), net_rate = taxable / qty (after every discount, before GST).
  // A sale's round-off belongs to no line: products add up to the total value minus the round-off (totals.round_off).
  app.get('/reports/sales/products', async (req) => {
    const [sales, lines] = await Promise.all([salesOf(req.query), linesOf(req.query)]);
    const priced = (ls: any[]) => ls.filter((l) => l.amount != null);
    const gross = (ls: any[]) => r2(priced(ls).reduce((a, l) => a + Number(l.qty) * Number(l.rate), 0));
    const allTaxable = add0(lines, 'taxable');
    const rows = [...groupBy(lines, (l) => l.product_id)].map(([id, ls]) => {
      const p = priced(ls), qty = add(ls, 'qty', 3), pricedQty = add(p, 'qty', 3);
      const g = gross(ls), taxable = add0(ls, 'taxable');
      return {
        id, name: ls[0].product_name ?? null, unit: ls[0].unit ?? null, product_type: ls[0].product_type ?? null,
        qty, lines: ls.length, sales: distinct(ls, 'sale_id'), customers: distinct(ls, 'customer_id'),
        gross: g, discount: r2(g - add0(p, 'taxable')), taxable, gst_amount: add0(ls, 'gst_amount'), amount: add0(ls, 'amount'),
        avg_rate: pricedQty ? r2(g / pricedQty) : null,
        net_rate: pricedQty ? r2(add0(p, 'taxable') / pricedQty) : null,
        unpriced_lines: ls.length - p.length,
        packs: [...new Set(ls.map((l) => l.packaging_size).filter(Boolean))],
        share_pct: pctOf(taxable, allTaxable),
      };
    }).sort((a, b) => b.taxable - a.taxable || (b.qty ?? 0) - (a.qty ?? 0));
    return {
      rows,
      totals: {
        products: rows.filter((r) => r.id != null).length, lines: lines.length, ...perUnit(lines),
        gross: add0(rows, 'gross'), discount: add0(rows, 'discount'), taxable: add0(rows, 'taxable'),
        gst_amount: add0(rows, 'gst_amount'), amount: add0(rows, 'amount'),
        round_off: add0(sales, 'round_off'), total_value: add0(sales, 'total_value'),
      },
    };
  });

  // Channel-wise (Online / Offline / Wholesale, no channel = "Not set"): sales, value, quantities and what was sold
  app.get('/reports/sales/channels', async (req) => {
    const [sales, lines] = await Promise.all([salesOf(req.query), linesOf(req.query)]);
    const linesBy = groupBy(lines, (l) => l.channel);
    const all = add0(sales, 'total_value');
    const rows = [...groupBy(sales, (s) => s.channel)].map(([channel, ss]) => ({
      channel, sales: ss.length, customers: distinct(ss, 'customer_id'),
      total_value: add0(ss, 'total_value'), gst_total: add0(ss, 'gst_total'), not_paid: add0(ss, 'not_paid'),
      litres: add(ss, 'litres', 3), kg: add(ss, 'kg', 3),
      products: productQty(linesBy.get(channel) ?? []),
      share_pct: pctOf(add0(ss, 'total_value'), all),
    })).sort((a, b) => b.total_value - a.total_value || (a.channel == null ? 1 : b.channel == null ? -1 : 0));
    return {
      rows,
      totals: {
        channels: rows.filter((r) => r.channel != null).length, sales: sales.length,
        total_value: add0(rows, 'total_value'), not_paid: add0(rows, 'not_paid'),
        litres: add(rows, 'litres', 3), kg: add(rows, 'kg', 3),
      },
    };
  });

  // Payments: rows = the sales still owed something, oldest first, with their age (days since the sale's day, today in
  // India). Totals: per payment status, per payment type (the money actually received of each type: the payments, not
  // removed, recorded against the period's sales, whatever day they were paid), the age buckets.
  app.get('/reports/sales/payments', async (req) => {
    const sales = await salesOf(req.query);
    const byMode = await receivedByMode(req.query);
    const rows = sales.filter((s) => Number(s.not_paid) > 0).reverse().map((s) => ({
      id: s.id, invoice_no: s.invoice_no, day: s.day, customer_id: s.customer_id, customer_name: s.customer_name,
      payment_status: s.payment_status, payment_mode: s.payment_mode, channel: s.channel,
      total_value: num(s.total_value), paid: num(s.paid), balance_due: num(s.not_paid), age_days: num(s.age_days),
      finalized_at: s.finalized_at, pending_review: s.pending_review,
    }));
    const by = (key: string, order: string[]) => [...groupBy(sales, (s) => s[key])]
      .map(([value, ss]) => ({ value, sales: ss.length, total_value: add0(ss, 'total_value'), paid: add0(ss, 'paid'), balance_due: add0(ss, 'not_paid') }))
      .sort((a, b) => (a.value == null ? 99 : order.indexOf(a.value)) - (b.value == null ? 99 : order.indexOf(b.value)));
    const ageing = AGEING.map((b) => {
      const inIt = rows.filter((r) => (r.age_days ?? 0) >= b.from && (b.to == null || (r.age_days ?? 0) <= b.to));
      return { ...b, sales: inIt.length, balance_due: add0(inIt, 'balance_due') };
    });
    return {
      rows,
      totals: {
        sales: sales.length, total_value: add0(sales, 'total_value'), paid: add0(sales, 'paid'),
        outstanding: rows.length, balance_due: add0(rows, 'balance_due'),
        oldest_days: rows.length ? Math.max(...rows.map((r) => r.age_days ?? 0)) : null,
        by_status: by('payment_status', ['Paid', 'Partial', 'Unpaid']),
        by_mode: byMode,
        ageing,
      },
    };
  });

  // GST summary: per GST rate (no rate and 0% together as "No GST"), the taxable value and GST of the priced lines.
  // One GST figure; no CGST / SGST / IGST split. Round-off is not taxed and is not in here.
  app.get('/reports/sales/gst', async (req) => {
    const lines = (await linesOf(req.query)).filter((l) => l.amount != null);
    const allGst = add0(lines, 'gst_amount');
    const rows = [...groupBy(lines, (l) => num(l.gst_pct) || 0)].map(([rate, ls]) => ({
      rate, lines: ls.length, sales: distinct(ls, 'sale_id'),
      taxable: add0(ls, 'taxable'), gst_amount: add0(ls, 'gst_amount'), amount: add0(ls, 'amount'),
      products: productQty(ls).map((p) => p.name ?? 'Not set'),
      share_pct: pctOf(add0(ls, 'gst_amount'), allGst),
    })).sort((a, b) => a.rate - b.rate);
    return {
      rows,
      totals: {
        rates: rows.length, lines: lines.length, sales: distinct(lines, 'sale_id'),
        taxable: add0(rows, 'taxable'), gst_amount: add0(rows, 'gst_amount'), amount: add0(rows, 'amount'),
      },
    };
  });
}
