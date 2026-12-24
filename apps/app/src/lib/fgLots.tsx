// Finished goods by batch in the app: the quality check of a batch, picking the batch a sale line is taken from,
// and the trace cards (a sale back to its batches, lots and suppliers; a batch or a seed lot forward to its customers).
// The figures come from the server (GET /stock item.batches, GET /sales/:id lines[].batches, GET /trace/...).
import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { OUTPUT_QUALITY, qualityHeld, takeFromBatches } from '@oilstore/shared';
import { api } from './api';
import { ListField, type Choice } from './form';
import { colors, font, styles } from './theme';
import { Badge, Banner, BatchName, Btn, Card, Collapsible, DataList, GoTo, KV, Stat, Txt, errText, fmt, statusTone, type Col, type Tone } from './ui';

/** The quality check of a batch's output, as chips: Released (green), On hold (yellow), Rejected (red). */
export const QUALITY_CHOICES: Choice[] = OUTPUT_QUALITY.map((q) => ({ value: q, label: q, tone: statusTone(q) }));

const qty = (n: any, unit?: string | null) => `${fmt(n, 3)}${unit ? ` ${unit}` : ''}`;
/** "13 Nov 2026" from YYYY-MM-DD. */
const day = (v: any) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '-');
const join = (parts: any[]) => parts.filter((x) => x !== null && x !== undefined && x !== false && x !== '').join(' · ');

/** "Grade A · Sri Lakshmi Traders · +1 more lot": what a batch of finished goods came from, in a few words. */
export const batchFrom = (b: any) => join([
  b.grade ? `Grade ${b.grade}` : '', b.supplier_name ?? (b.lot_id == null ? 'No lot' : ''),
  b.more_lots ? `+${b.more_lots} more ${b.more_lots === 1 ? 'lot' : 'lots'}` : '',
]);

/** A batch's quality check as a badge; nothing while it is not checked. */
export function QualityBadge({ status }: { status?: string | null }) {
  return status ? <Badge label={status} tone={statusTone(status)} /> : null;
}

/** The pill at the right of a batch line: what is left, yellow when on hold or rejected, red when none. */
const batchDetail = (b: any, unit: string): { detail: string; detailTone: Tone } => (qualityHeld(b.quality_status)
  ? { detail: `${b.quality_status} · ${qty(b.balance, unit)}`, detailTone: 'warn' }
  : { detail: `${qty(b.balance, unit)} left`, detailTone: Number(b.balance) > 0 ? 'ok' : 'bad' });

/** The oldest batch of a finished good that holds some and is not on hold or rejected (picked by itself), or ''. */
export const firstBatch = (item: any) => (item?.batches ?? []).find((b: any) => b.balance > 0 && !qualityHeld(b.quality_status))?.batch_id ?? '';

const SHOWN = 5; // batch lines shown before "Show all"

/**
 * The batch a sale line (or an adjustment) is taken from: the product's batches that hold some, oldest first, each
 * with what is left. The first five and the picked one show; "Show all" lists the rest. Tapping the picked one again
 * picks none. `item` = the product from GET /stock; `picked` = { name } of a picked batch that is no longer listed.
 */
export function BatchField({ item, value, onChange, hint, error, label = 'From Batch', picked }: {
  item: any; value: any; onChange: (v: any) => void; hint?: React.ReactNode; error?: string; label?: string;
  picked?: { name?: string | null } | null;
}) {
  const [all, setAll] = useState(false);
  const unit = item?.unit ?? '';
  const choices: Choice[] = (item?.batches ?? []).map((b: any) => ({
    value: b.batch_id, label: join([b.batch_name ?? b.batch_no ?? `Batch #${b.batch_id}`, batchFrom(b)]), ...batchDetail(b, unit),
  }));
  const on = (c: Choice) => String(c.value) === String(value ?? '');
  let shown = all ? choices : choices.slice(0, SHOWN);
  const pick = choices.find(on);
  if (pick && !shown.includes(pick)) shown = [...shown, pick];
  if (value !== '' && value != null && !pick) {
    shown = [...shown, { value, label: picked?.name ?? `Batch #${value}`, detail: 'None left', detailTone: 'bad' }];
  }
  return (
    <View style={styles.formGrid}>
      <ListField label={label} hint={hint} value={value} onChange={onChange} choices={shown} error={error} />
      {choices.length > SHOWN ? (
        <Btn small kind="ghost" label={all ? 'Show fewer' : `Show all ${choices.length} batches`} onPress={() => setAll(!all)} />
      ) : null}
    </View>
  );
}

/** Where each line of a sale will take its quantity from, worked out like the server does (takeFromBatches). */
export interface LinePlan { item: any; before: { batches: any[]; loose: number }; parts: { batch_id: number | null; qty: number }[] }

/**
 * Each product's stock as this sale sees it: a saved sale's own batches come from GET /sales/:id batch_stock (its own
 * stock rows left out, as the server does on a re-save), anything else from GET /stock.
 */
export function stockBefore(stock: any[] | undefined, saved: any) {
  return (key: string) => {
    const item = stock?.find((i) => i.item_key === key);
    const own = saved?.batch_stock?.[key];
    return own ? { ...(item ?? { item_key: key }), batches: own.batches, batch_unassigned: own.unassigned } : item;
  };
}

/**
 * The plan of every line of a sale, in order: per line its product's stock, what its batches hold before this line
 * (the lines above taken off) and the parts it takes (the server's rule, takeFromBatches).
 */
export function planSale(itemOf: (key: string) => any, lines: any[], keyOf: (productId: any) => string, num: (v: any) => number): (LinePlan | null)[] {
  const avail = new Map<string, { batches: any[]; loose: number }>();
  return lines.map((l) => {
    if (l.product_id === '' || l.product_id == null) return null;
    const key = keyOf(l.product_id);
    const item = itemOf(key);
    if (!item) return null;
    if (!avail.has(key)) avail.set(key, { batches: (item.batches ?? []).map((b: any) => ({ ...b })), loose: item.batch_unassigned ?? 0 });
    const a = avail.get(key)!;
    const before = { batches: a.batches.map((b) => ({ ...b })), loose: a.loose };
    const n = num(l.qty);
    const parts = Number.isFinite(n) && n > 0 ? takeFromBatches(n, a.batches, a.loose, l.batch_id === '' ? null : l.batch_id) : [];
    for (const p of parts) {
      if (p.batch_id == null) a.loose -= p.qty;
      else { const b = a.batches.find((x) => x.batch_id === p.batch_id); if (b) b.balance -= p.qty; }
    }
    return { item, before, parts };
  });
}

/** The hint under a sale line's batch: where its quantity comes from, and a warning for a batch on hold or rejected. */
export function batchHint(plan: LinePlan | null, line: Record<string, any>) {
  if (!plan) return undefined;
  const { item, before, parts } = plan;
  const unit = item?.unit ?? '';
  const name = (id: number | null) => (id == null ? 'stock not tied to a batch'
    : before.batches.find((b) => b.batch_id === id)?.batch_name ?? `batch #${id}`);
  const picked = before.batches.find((b) => String(b.batch_id) === String(line.batch_id ?? ''));
  const out: { text: string; warn?: boolean }[] = [];
  if (picked && qualityHeld(picked.quality_status)) {
    out.push({ text: `This batch is ${picked.quality_status}${picked.quality_note ? `: ${picked.quality_note}` : ''}. It still saves.`, warn: true });
  }
  if (parts.length > 1 || (parts.length === 1 && String(parts[0].batch_id ?? '') !== String(line.batch_id ?? ''))) {
    out.push({ text: `Taken from: ${parts.map((p) => `${qty(p.qty, unit)} from ${name(p.batch_id)}`).join(', then ')}` });
  }
  // what is still missing after every batch that is not on hold shows on the last batch, below zero
  const last = parts[parts.length - 1];
  const had = last ? (last.batch_id == null ? before.loose : before.batches.find((b) => b.batch_id === last.batch_id)?.balance ?? 0) : 0;
  const taken = last ? parts.filter((p) => p.batch_id === last.batch_id).reduce((s, p) => s + p.qty, 0) : 0;
  if (last && taken > Math.max(had, 0) + 1e-9) {
    out.push({ text: `${qty(Math.round((taken - Math.max(had, 0)) * 1000) / 1000, unit)} more than the batches that are not on hold have.`, warn: true });
  }
  if (line.batch_id === '' || line.batch_id == null) {
    out.push({ text: before.batches.length ? 'No batch picked: taken from the oldest batches when saved.' : 'No batch of this product holds any stock.' });
  }
  if (!out.length) return 'The oldest batch is picked for you. Tap another to change it.';
  return <>{out.map((l, i) => <Txt key={i} size={font.xs} color={l.warn ? colors.warn : undefined} muted={!l.warn}>{i ? '\n' : ''}{l.text}</Txt>)}</>;
}

// ---- trace cards ----

/** A seed lot under a batch: name (opens the intake entry), kg it gave, supplier, grade, intake quality, moisture, rate. */
function LotLines({ lots }: { lots?: any[] }) {
  if (!lots?.length) return <Txt muted size={font.xs}>No source lot recorded on this batch.</Txt>;
  return (
    <View style={styles.traceIndent}>
      {lots.map((l, i) => (
        <View key={i}>
          {l.lot_id != null ? <GoTo href={`/intake/${l.lot_id}`}>{l.lot_name ?? l.lot_no ?? `Lot #${l.lot_id}`}</GoTo> : <Txt>No lot</Txt>}
          <Txt muted size={font.xs}>{join([
            `${qty(l.kg, 'kg')} into this batch`, l.supplier_name ? `Supplier ${l.supplier_name}` : 'No supplier',
            l.grade && `Grade ${l.grade}`, l.quality_status && `Intake ${l.quality_status}`,
            l.moisture_pct != null && `Moisture ${fmt(l.moisture_pct)}%`, l.rate_per_kg != null && `₹${fmt(l.rate_per_kg)} per kg`,
          ])}</Txt>
        </View>
      ))}
    </View>
  );
}

/** A batch in a trace: its name (opens it), the quantity, its quality, who made it and from what, then its lots. */
function BatchBlock({ b, unit }: { b: any; unit?: string }) {
  if (b.batch_id == null) {
    return (
      <View style={styles.traceIndent}>
        <Txt>{qty(b.qty, unit)} from stock not tied to a batch</Txt>
        <Txt muted size={font.xs}>Saved before sales were followed by batch, or more than the batches held.</Txt>
      </View>
    );
  }
  return (
    <View style={styles.traceIndent}>
      <View style={styles.traceHead}>
        <GoTo href={`/production/${b.batch_id}`}>{b.batch_name ?? b.batch_no ?? `Batch #${b.batch_id}`}</GoTo>
        <Txt bold>{qty(b.qty, unit)}</Txt>
        <QualityBadge status={b.quality_status} />
      </View>
      <Txt muted size={font.xs}>{join([
        b.batch_no, b.ganuga_name, b.bull_name && `Bull ${b.bull_name}`, b.employee_name,
        b.input_qty_kg != null && `${qty(b.input_qty_kg, 'kg')} in`, b.oil_litres != null && `${qty(b.oil_litres, 'L')} oil`,
        b.cake_kg != null && `${qty(b.cake_kg, 'kg')} cake`, b.input_moisture != null && `Moisture ${fmt(b.input_moisture)}%`,
      ])}</Txt>
      {b.quality_note ? <Txt muted size={font.xs}>Quality note: {b.quality_note}</Txt> : null}
      <LotLines lots={b.lots} />
    </View>
  );
}

/** Sale detail: each item, the batches it was taken from, and the seed lots and suppliers of those batches. */
export function SaleTrace({ lines }: { lines: any[] }) {
  const rows = (lines ?? []).filter((l) => (l.batches ?? []).length);
  return (
    <Card style={styles.formCard}>
      <Txt bold>Where It Came From</Txt>
      <Txt muted>Each item, the production batch it was taken from, and the seed lot and supplier of that batch. Tap a batch or a lot to open it.</Txt>
      {rows.length ? rows.map((l) => (
        <View key={l.id ?? l.line_no} style={styles.traceBlock}>
          <Txt bold>{join([l.product_name ?? 'No product', qty(l.qty, l.unit)])}</Txt>
          {l.batches.map((b: any, i: number) => <BatchBlock key={i} b={b} unit={l.unit} />)}
        </View>
      )) : <Txt muted>Nothing taken from stock yet. Once saved with a product and a quantity, each item shows its batch here.</Txt>}
    </Card>
  );
}

/** Per product: made, sold, adjusted, taken by older sales, left; the lines that are not zero. */
function ProductFigures({ p }: { p: any }) {
  return (
    <View style={styles.traceBlock}>
      <Txt bold>{p.name ?? p.item_key}</Txt>
      <KV label="Made" value={qty(p.made, p.unit)} />
      <KV label="Sold (Linked to a Sale)" value={qty(p.sold, p.unit)} />
      {p.adjusted ? <KV label="Adjusted" value={qty(p.adjusted, p.unit)} /> : null}
      {p.older ? <KV label="Taken by Older Sales (Not Linked)" value={qty(p.older, p.unit)} /> : null}
      <KV label="Left in Stock" value={<Txt bold color={p.balance < 0 ? colors.danger : undefined}>{qty(p.balance, p.unit)}</Txt>} />
    </View>
  );
}

const saleCols: Col[] = [
  { key: 'invoice_no', label: 'Invoice', primary: true, render: (r) => <Txt bold color={colors.primary}>{r.invoice_no ?? `Sale #${r.sale_id}`}</Txt> },
  { key: 'customer_name', label: 'Customer', flex: 2, render: (r) => <Txt>{r.customer_name ?? 'No customer'}</Txt> },
  { key: 'day', label: 'Date', render: (r) => <Txt>{day(r.day)}</Txt> },
  { key: 'product_name', label: 'Product', flex: 2, render: (r) => <Txt>{r.product_name ?? '-'}</Txt> },
  { key: 'qty', label: 'Quantity', align: 'right', render: (r) => <Txt bold>{qty(r.qty, r.unit)}</Txt> },
];

const OLDER_NOTE = 'Sales saved before sales were followed by batch are not linked to a batch: they are counted against the oldest batches first, as "taken by older sales".';

/** Batch detail: what the batch made and where it went (each sale that took some of it). */
export function BatchTrace({ id }: { id: string | number }) {
  const { data, error } = useQuery({ queryKey: ['trace', 'batch', String(id)], queryFn: () => api<any>(`/trace/batch/${id}`), staleTime: 0 });
  return (
    <Card style={styles.formCard}>
      <Txt bold>Where It Went</Txt>
      <Txt muted>What this batch made and the sales that took it. {OLDER_NOTE}</Txt>
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      {data?.products?.length ? data.products.map((p: any) => <ProductFigures key={p.item_key} p={p} />)
        : data ? <Txt muted>Nothing made yet: no oil or oil cake in stock from this batch.</Txt> : <Txt muted>Loading…</Txt>}
      {data?.sales?.length ? (
        <Collapsible title="Sales From This Batch" summary={`${new Set(data.sales.map((s: any) => s.sale_id)).size} sales`} initiallyOpen>
          <DataList rows={data.sales} cols={saleCols} onPress={(r) => router.navigate(`/sales/${r.sale_id}` as any)} />
        </Collapsible>
      ) : null}
    </Card>
  );
}

const lotBatchCols: Col[] = [
  { key: 'batch_name', label: 'Batch', flex: 2, primary: true, render: (r) => <BatchName r={r} /> },
  { key: 'kg_from_lot', label: 'From This Lot', align: 'right', render: (r) => (
    <Txt bold>{qty(r.kg_from_lot, 'kg')}{r.share_pct != null && r.share_pct !== 100 ? <Txt muted size={font.xs}> ({fmt(r.share_pct, 1)}% of input)</Txt> : null}</Txt>) },
  { key: 'oil_litres', label: 'Oil', align: 'right', render: (r) => <Txt>{r.oil_litres == null ? '-' : qty(r.oil_litres, 'L')}</Txt> },
  { key: 'cake_kg', label: 'Oil Cake', align: 'right', render: (r) => <Txt>{r.cake_kg == null ? '-' : qty(r.cake_kg, 'kg')}</Txt> },
  { key: 'quality_status', label: 'Quality', render: (r) => (r.quality_status ? <QualityBadge status={r.quality_status} /> : <Txt muted>Not checked</Txt>) },
];

const customerCols: Col[] = [
  { key: 'customer_name', label: 'Customer', flex: 2, primary: true, render: (r) => <Txt bold>{r.customer_name ?? 'No customer'}</Txt> },
  { key: 'products', label: 'What They Got', flex: 3, render: (r) => <Txt>{r.products.map((p: any) => `${qty(p.qty, p.unit)} ${p.name ?? ''}`.trim()).join(' · ')}</Txt> },
  { key: 'sales', label: 'Sales', align: 'right', render: (r) => <Txt>{r.sales}</Txt> },
];

/**
 * Intake detail: where a seed lot went. Its stock (received, used, left), the batches it was crushed in (with its share
 * when a batch also used other lots), the customers who got their oil and oil cake, and each of those sales.
 */
export function LotTrace({ id }: { id: string | number }) {
  const { data, error } = useQuery({ queryKey: ['trace', 'lot', String(id)], queryFn: () => api<any>(`/trace/lot/${id}`), staleTime: 0 });
  const raw = data?.raw;
  return (
    <Card style={styles.formCard}>
      <Txt bold>Where It Went</Txt>
      <Txt muted>The batches this lot was crushed in, and the customers who got their oil and oil cake (a recall list). A batch that also used other lots shows how much came from this one. {OLDER_NOTE}</Txt>
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      {raw ? (
        <View style={styles.statRow}>
          <Stat label="Received" value={fmt(raw.received, 3)} unit="kg" />
          <Stat label="Used in Batches" value={fmt(raw.used, 3)} unit="kg" />
          {raw.adjusted ? <Stat label="Adjusted" value={fmt(raw.adjusted, 3)} unit="kg" /> : null}
          <Stat label="Left" value={fmt(raw.balance, 3)} unit="kg" tone={raw.balance < 0 ? 'bad' : undefined} />
        </View>
      ) : !error ? <Txt muted>Loading…</Txt> : null}
      {data ? (
        <>
          <Collapsible title="Batches" summary={data.batches.length ? `${data.batches.length} ${data.batches.length === 1 ? 'batch' : 'batches'}` : 'None yet'}>
            <DataList rows={data.batches} cols={lotBatchCols} onPress={(r) => router.navigate(`/production/${r.id}` as any)}
              empty="Not used in any batch yet." />
          </Collapsible>
          {data.products.map((p: any) => <ProductFigures key={p.item_key} p={p} />)}
          <Collapsible title="Customers Who Got It" summary={data.customers.length ? `${data.customers.length} ${data.customers.length === 1 ? 'customer' : 'customers'}` : 'None linked yet'}>
            <DataList rows={data.customers} cols={customerCols} empty="No sale is linked to these batches yet."
              onPress={(r) => { if (r.customer_id != null) router.navigate(`/sales?customer_id=${r.customer_id}` as any); }} />
          </Collapsible>
          <Collapsible title="Sales" summary={data.sales.length ? `${new Set(data.sales.map((s: any) => s.sale_id)).size} sales` : 'None linked yet'}>
            <DataList rows={data.sales} cols={saleCols} empty="No sale is linked to these batches yet."
              onPress={(r) => router.navigate(`/sales/${r.sale_id}` as any)} />
          </Collapsible>
        </>
      ) : null}
    </Card>
  );
}
