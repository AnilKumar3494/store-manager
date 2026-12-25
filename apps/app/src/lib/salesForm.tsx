// Shared by the new-sale and detail screens of Sales. Nothing is required.
// A sale = header (customer, dates, channel, payment) + lines (product, quantity, rate, discount, GST %).
import React, { useContext, useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { DEFAULT_GST_PCT, PACK_SIZES, SALES_CHANNELS, chargeFor, cleanNumber, fgKey, saleCompute, saleLine } from '@oilstore/shared';
import { api } from './api';
import { BadFieldContext, ChipField, FormFields, useMasters, type FieldDef } from './form';
import { colors, font, styles } from './theme';
import { NewPayments, SalePayments, type PayRow } from './salePayments';
import { BatchField, batchHint, firstBatch, planSale, stockBefore } from './fgLots';
import { Badge, Btn, Collapsible, Input, Stat, Txt, fmt, money, stockLevel, titleCase, withLink } from './ui';

const choice = (a: string[]) => a.map((x) => ({ value: x, label: x }));

export const saleFields: FieldDef[] = [
  { key: 'sale_date', label: 'Sale date', type: 'date' },
  { key: 'invoice_no', label: 'Invoice number', hint: 'Left empty: SI-number given when saved' },
  { key: 'customer_id', label: 'Customer', type: 'master', master: 'customer', hint: 'Fills the channel, payment type and rates from their last sale' },
  { key: 'channel', label: 'Sales channel', type: 'chips', choices: choice(SALES_CHANNELS) },
];

export const dispatchFields: FieldDef[] = [
  { key: 'dispatch_date', label: 'Dispatch date', type: 'date', hint: 'The day the goods leave. Empty = the sale date.' },
  { key: 'delivery_details', label: 'Delivery details', type: 'multiline', placeholder: 'Transport, vehicle number, reference' },
];
// always in view, under the folded dispatch section
const remarksFields: FieldDef[] = [{ key: 'remarks', label: 'Remarks', type: 'multiline' }];

// one line: the product and its pack, quantity and rate, then the discount and GST
const productFields: FieldDef[] = [
  { key: 'product_id', label: 'Product', type: 'master', master: 'product' },
  { key: 'packaging_size', label: 'Pack size', type: 'chips', choices: choice(PACK_SIZES) },
];
const numberFields: FieldDef[] = [
  { key: 'qty', label: 'Quantity', type: 'number' },
  { key: 'rate', label: 'Rate (₹)', type: 'number' },
];
// discount_pick is the form's own: which quick chip is lit (5%, 10%, or a discount from Master data)
const discountFields: FieldDef[] = [{ key: 'discount_pick', label: 'Discount', type: 'chips' }];
const amountFields: FieldDef[] = [
  { key: 'discount_pct', label: 'Discount %', type: 'number', hint: 'Of quantity x rate' },
  { key: 'discount', label: 'Or discount (₹)', type: 'number', hint: 'Off this line, in rupees' },
];
// gst_pick is the form's own, like discount_pick: which GST chip is lit (the one matching GST %)
const gstFields: FieldDef[] = [
  { key: 'gst_pick', label: 'GST', type: 'chips' },
  { key: 'gst_pct', label: 'GST %', type: 'number' },
];
// the line fields inside its folded Discount and GST section (opened when a refused save names one)
const LINE_EXTRAS = ['discount_pct', 'discount', 'discount_id', 'gst_pct'];
// batch_id: the production batch the line is taken from first (the oldest one is picked by itself with the product)
export const LINE_KEYS = ['product_id', 'packaging_size', 'qty', 'rate', 'discount_pct', 'discount', 'discount_id', 'gst_pct', 'batch_id'];
// extra_discount / round_off come from the Total to Charge box, not typed as fields. Payment status, amount paid and
// payment type are not fields: the server works them out from the payments (salePayments.tsx).
const HEADER_KEYS = [...saleFields, ...dispatchFields, ...remarksFields].map((f) => f.key).concat(['extra_discount', 'round_off']);

/** A line in the form. `k` keeps it apart from the others; `auto` = what the form filled in by itself, with where from. */
export interface SaleLine { k: string; auto?: Record<string, { value: any; from: React.ReactNode }>; [field: string]: any }

let next = 0;
export const newLine = (rec: any = {}): SaleLine => ({
  k: `l${++next}`, ...Object.fromEntries(LINE_KEYS.map((key) => [key, rec[key] ?? ''])),
  // a saved % discount keeps its ₹ in discount; the form shows only the % (the ₹ box is for a ₹ discount)
  ...(rec.discount_pct != null ? { discount: '' } : {}),
});

/** Form values from a saved sale (empty text where nothing is set). */
export const saleValues = (rec: any = {}) => Object.fromEntries(HEADER_KEYS.map((k) => [k, rec[k] ?? ''])) as Record<string, any>;
/** The form's lines from a saved sale; at least one empty line. */
export const saleLines = (rec: any = {}): SaleLine[] => (rec.lines?.length ? rec.lines.map(newLine) : [newLine()]);

/** What is sent to the server: the header values and the lines, without the form's own bookkeeping. */
export const saleBody = (v: Record<string, any>, lines: SaleLine[]) =>
  ({ ...v, lines: lines.map((l) => Object.fromEntries(LINE_KEYS.map((k) => [k, l[k]]))) });

const set = (v: any) => v !== '' && v != null;
const same = (a: any, b: any) => set(a) && String(a) === String(b);
const day = (v: any) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '');

/**
 * The sale form: Sale details, Items (one card per line, add / remove), live totals, Dispatch and payment.
 * Picking a customer fills the channel from their last sale; picking a product fills its rate (this customer's last
 * rate for it, else the selling price in Master data, else its last rate to anyone), GST % and pack size. Only fields
 * that are empty or still hold what the form filled in are changed.
 * `saved` is the sale as stored (detail screen): its own stock rows are added back for the stock hints.
 */
export function SalesForm({ values, onChange, lines, onLines, saved, payments, onPayments }: {
  values: Record<string, any>; onChange: (key: string, v: any) => void;
  lines: SaleLine[]; onLines: (lines: SaleLine[]) => void; saved?: any;
  // a new sale's payment lines, saved with it (a saved sale records its payments straight away instead)
  payments?: PayRow[]; onPayments?: (rows: PayRow[]) => void;
}) {
  const bad = useContext(BadFieldContext); // a refused save may name a line: { field, line, text }
  const { data: products } = useMasters('product', true);
  const { data: stock } = useQuery({ queryKey: ['stock'], queryFn: () => api<any[]>('/stock'), staleTime: 0 });
  const itemOf = stockBefore(stock, saved); // each product's stock before this sale (its batches too)
  const { data: recent } = useQuery({ queryKey: ['sales', 'recent'], queryFn: () => api<any>('/sales/recent'), staleTime: 0 });

  const autoChannel = React.useRef<string>(''); // the channel the form filled in from the customer's last sale
  const { data: discounts } = useMasters('discount');
  const { data: gstRates } = useMasters('gst');
  // the GST rate filled in when nothing else gives one: the rate marked default in Master data, else 5% (edible oils)
  const gstDefault = gstRates?.find((g) => g.data?.default === 'yes' && typeof cleanNumber(g.data?.pct) === 'number');
  const product = (id: any) => products?.find((p) => same(p.id, id));
  const unitOf = (id: any) => product(id)?.data?.unit || '';

  /** The values a product brings to a line, with where each came from. */
  const suggest = (productId: any, customerId: any): Record<string, { value: any; from: React.ReactNode }> => {
    const out: Record<string, { value: any; from: React.ReactNode }> = {};
    if (!set(productId)) return out;
    const mine = recent?.customer_lines?.find((r: any) => same(r.customer_id, customerId) && same(r.product_id, productId));
    const any = recent?.product_lines?.find((r: any) => same(r.product_id, productId));
    const d = product(productId)?.data ?? {};
    const price = cleanNumber(d.price);
    if (mine?.rate != null) out.rate = { value: String(mine.rate), from: `This customer's last rate (${[mine.invoice_no, day(mine.day)].filter(Boolean).join(', ')})` };
    else if (typeof price === 'number') out.rate = { value: String(price), from: withLink('Selling price of this product', 'Change it in Master data > Products', '/masters?kind=product') };
    else if (any?.rate != null) out.rate = { value: String(any.rate), from: 'Last rate for this product' };
    const gst = cleanNumber(d.gst_pct);
    if (typeof gst === 'number') out.gst_pct = { value: String(gst), from: withLink('GST % of this product', 'Change it in Master data > Products', '/masters?kind=product') };
    else if ((mine ?? any)?.gst_pct != null) out.gst_pct = { value: String((mine ?? any).gst_pct), from: 'As on the last sale' };
    else {
      out.gst_pct = gstDefault
        ? { value: String(cleanNumber(gstDefault.data.pct)), from: withLink(`Default GST rate (${gstDefault.name ?? 'Master data'})`, 'Change it in Master data > Sales', '/masters?kind=gst') }
        : { value: String(DEFAULT_GST_PCT), from: withLink('Default GST rate for edible oils', 'Change it in Master data > Sales', '/masters?kind=gst') };
    }
    const pack = mine?.packaging_size ?? any?.packaging_size;
    if (pack) out.packaging_size = { value: pack, from: 'As on the last sale' };
    return out;
  };

  /** Apply suggestions to a line: only fields that are empty or still hold an earlier suggestion change. */
  const fill = (l: SaleLine, customerId: any): SaleLine => {
    const s = suggest(l.product_id, customerId);
    const out: SaleLine = { ...l, auto: {} };
    for (const key of ['rate', 'gst_pct', 'packaging_size']) {
      const was = l.auto?.[key];
      const free = !set(l[key]) || (was && String(was.value) === String(l[key]));
      if (!free) continue;
      if (s[key]) { out[key] = s[key].value; out.auto![key] = s[key]; } else if (was) out[key] = '';
    }
    return out;
  };

  const changeLine = (i: number, key: string, v: any) => {
    let l: SaleLine = { ...lines[i], [key]: v };
    // the discount is one of: a quick chip, a % typed, or ₹ typed; setting one clears the others
    if (key === 'discount_pick') {
      delete l.discount_pick;
      const d = String(v).startsWith('m:') ? discounts?.find((x) => same(x.id, String(v).slice(2))) : null;
      const pct = d ? cleanNumber(d.data?.pct) : v === 'p5' ? 5 : v === 'p10' ? 10 : null;
      const amount = d && typeof pct !== 'number' ? cleanNumber(d.data?.amount) : null;
      l = { ...l, discount_id: d ? d.id : '', discount_pct: typeof pct === 'number' ? String(pct) : '', discount: typeof amount === 'number' ? String(amount) : '' };
    }
    if (key === 'gst_pick') { delete l.gst_pick; l = { ...l, gst_pct: v === '' ? '' : String(v) }; }
    if (key === 'discount_pct') l = { ...l, discount: '', discount_id: '' };
    if (key === 'discount') l = { ...l, discount_pct: '', discount_id: '' };
    if (key === 'product_id') {
      l = fill(l, values.customer_id);
      // the oldest batch of the product that holds some and is not on hold (none: picked by the server when saved)
      l.batch_id = set(v) ? firstBatch(itemOf(fgKey(v))) : '';
    }
    onLines(lines.map((x, j) => (j === i ? l : x)));
  };

  const changeHeader = (key: string, v: any) => {
    onChange(key, v);
    if (key !== 'customer_id') return;
    // the channel of this customer's last sale, while the channel is empty or was filled in by the form
    const last = recent?.channels?.find((c: any) => same(c.customer_id, v))?.channel;
    if (last && (!set(values.channel) || values.channel === autoChannel.current)) { onChange('channel', last); autoChannel.current = last; }
    // rates follow the customer
    onLines(lines.map((l) => fill(l, v)));
  };

  /** Stock of a product before this sale (its own earlier postings added back) and after every line of it here, as a pill. */
  const stockHint = (l: SaleLine): Partial<FieldDef> | null => {
    if (!stock || !set(l.product_id)) return null;
    const unit = unitOf(l.product_id);
    const key = fgKey(l.product_id);
    const own = -(saved?.ledger ?? []).filter((r: any) => r.item_key === key).reduce((s: number, r: any) => s + Number(r.qty_delta), 0);
    const before = Math.round(((stock.find((i) => i.item_key === key)?.balance ?? 0) + own) * 1000) / 1000;
    const here = lines.filter((x) => same(x.product_id, l.product_id))
      .reduce((s, x) => s + (Number(cleanNumber(x.qty)) || 0), 0);
    const others = lines.filter((x) => x !== l && same(x.product_id, l.product_id)).length;
    return { stock: stockLevel(before, here, unit, 'in stock', others ? 'after these lines' : 'after this sale'), hint: 'Taken out of finished goods stock' };
  };

  const lineFields = (l: SaleLine, list: FieldDef[]) => list.map((f): FieldDef => {
    const from = l.auto?.[f.key] && String(l.auto[f.key].value) === String(l[f.key]) ? l.auto[f.key].from : null;
    if (f.key === 'qty') return { ...f, label: `Quantity${unitOf(l.product_id) ? ` (${unitOf(l.product_id)})` : ''}`, ...(stockHint(l) ?? { hint: 'Taken out of finished goods stock' }) };
    if (f.key === 'rate') return { ...f, label: `Rate (₹${unitOf(l.product_id) ? ` per ${unitOf(l.product_id)}` : ''})`, hint: from ?? undefined };
    if (f.key === 'gst_pct' || f.key === 'packaging_size') return from ? { ...f, hint: from } : f;
    if (f.key === 'gst_pick') return { ...f, choices: gstChoices, hint: withLink('Tap one, or type the % beside it.', 'Add rates in Master data > Sales', '/masters?kind=gst') };
    if (f.key === 'discount_pick') return { ...f, choices: discountChoices, hint: withLink('Tap one, or type a % or ₹ below.', 'Add your own in Master data > Discounts', '/masters?kind=discount') };
    if (f.key === 'discount' && set(l.discount_pct)) {
      const m = saleLine(l);
      return { ...f, hint: m.discount != null ? `${fmt(cleanNumber(l.discount_pct))}% = ${money(m.discount)}` : 'Worked out from the %' };
    }
    return f;
  });

  // quick discount chips: 5%, 10%, then the discounts in Master data (a % or a fixed ₹)
  const discountChoices = [
    { value: 'p5', label: '5%' }, { value: 'p10', label: '10%' },
    ...(discounts ?? []).map((d) => {
      const pct = cleanNumber(d.data?.pct), amount = cleanNumber(d.data?.amount);
      const what = typeof pct === 'number' ? `${fmt(pct)}%` : typeof amount === 'number' ? money(amount) : '';
      return { value: `m:${d.id}`, label: [d.name ?? `#${d.id}`, what].filter(Boolean).join(' · ') };
    }),
  ];
  // GST chips: 5% (edible oils) unless a rate in Master data has it, then each active GST rate in Master data
  const gstChoices = [
    ...((gstRates ?? []).some((g) => cleanNumber(g.data?.pct) === DEFAULT_GST_PCT) ? [] : [{ value: String(DEFAULT_GST_PCT), label: `${DEFAULT_GST_PCT}%` }]),
    ...(gstRates ?? []).filter((g) => typeof cleanNumber(g.data?.pct) === 'number').map((g) => {
      const pct = `${fmt(cleanNumber(g.data.pct))}%`;
      return { value: String(cleanNumber(g.data.pct)), label: !g.name ? pct : String(g.name).includes(pct) ? g.name : `${g.name} · ${pct}` };
    }),
  ].filter((c, i, a) => a.findIndex((x) => x.value === c.value) === i);
  /** The GST chip lit for a line: the one whose % is the line's GST %. */
  const gstPickOf = (l: SaleLine) => (set(l.gst_pct) ? gstChoices.find((c) => Number(c.value) === Number(cleanNumber(l.gst_pct)))?.value ?? '' : '');

  /** "Groundnut oil · 10 L · ₹2,625", a folded item; with "Short by 5 L" when stock does not cover it. */
  const lineSummary = (l: SaleLine, m: any) => {
    if (!set(l.product_id) && !set(l.qty)) return 'Empty';
    const unit = unitOf(l.product_id);
    const level = stockHint(l)?.stock;
    return [product(l.product_id)?.name, set(l.qty) ? `${fmt(cleanNumber(l.qty), 3)}${unit ? ` ${unit}` : ''}` : '',
      m?.amount != null ? money(m.amount) : '', level && level.tone !== 'ok' ? level.label : ''].filter(Boolean).join(' · ');
  };

  /** "Festival · 7% off · GST 5%", what the folded discount and GST section of a line holds. */
  const extrasSummary = (l: SaleLine) => {
    const d = set(l.discount_id) ? discounts?.find((x) => same(x.id, l.discount_id))?.name : null;
    const off = set(l.discount_pct) ? `${fmt(cleanNumber(l.discount_pct))}% off` : set(l.discount) ? `${money(cleanNumber(l.discount))} off` : 'No discount';
    return [d, off, set(l.gst_pct) ? `GST ${fmt(cleanNumber(l.gst_pct))}%` : 'No GST'].filter(Boolean).join(' · ');
  };

  /** Which quick chip is lit for a line: its Master data discount, else 5% / 10%, else none. */
  const pickOf = (l: SaleLine) => (set(l.discount_id) ? `m:${l.discount_id}`
    : Number(cleanNumber(l.discount_pct)) === 5 && set(l.discount_pct) ? 'p5' : Number(cleanNumber(l.discount_pct)) === 10 ? 'p10' : '');

  const all = saleCompute(lines, values); // with the sale's extra discount and round-off
  // where each line's quantity comes from (the batches), worked out like the server will
  const plans = planSale(itemOf, lines, fgKey, (x) => Number(cleanNumber(x)));
  const t = all.totals;
  const headerBad = bad?.line == null ? bad : {};
  const dispatchSummary = [set(values.dispatch_date) ? `Leaves ${day(values.dispatch_date)}` : '',
    set(values.delivery_details) ? String(values.delivery_details).trim().split('\n')[0] : ''].filter(Boolean).join(' · ') || 'Not added';

  // a new payment's type: the customer's usual one (their last sale's)
  const defaultMode = recent?.modes?.find((c: any) => same(c.customer_id, values.customer_id))?.payment_mode;

  return (
    <>
      <BadFieldContext.Provider value={headerBad}>
        <Txt bold color={colors.primary}>Sale Details</Txt>
        <FormFields fields={saleFields} values={values} onChange={changeHeader} pairs />
      </BadFieldContext.Provider>

      <Txt bold color={colors.primary} style={styles.sectionTitle}>Items</Txt>
      {lines.map((l, i) => {
        const m = all.lines[i];
        return (
          <View key={l.k} style={styles.saleLine}>
            {/* folds to one line ("Groundnut oil · 10 L · ₹2,625"); a new, empty item starts open */}
            <Collapsible title={`Item ${i + 1}`} summary={lineSummary(l, m)} initiallyOpen={!set(l.product_id)} forceOpen={bad?.line === i}
              right={<Btn small kind="ghost" label="Remove" onPress={() => onLines(lines.length > 1 ? lines.filter((_, j) => j !== i) : [newLine()])} />}>
            <BadFieldContext.Provider value={bad?.line === i ? bad : {}}>
              <FormFields fields={lineFields(l, productFields)} values={l} onChange={(k, v) => changeLine(i, k, v)} pairs />
              {set(l.product_id) ? (
                <BatchField item={itemOf(fgKey(l.product_id))} value={l.batch_id}
                  onChange={(v) => changeLine(i, 'batch_id', v)} hint={batchHint(plans[i], l)}
                  error={bad?.line === i && bad?.field === 'batch_id' ? bad.text : undefined}
                  picked={{ name: saved?.lines?.find((x: any) => same(x.batch_id, l.batch_id))?.batch_name }} />
              ) : null}
              <FormFields fields={lineFields(l, numberFields)} values={l} onChange={(k, v) => changeLine(i, k, v)} pairs />
              {/* folded by default: closed, its title row says what is set */}
              <Collapsible title="Adjust Discounts and GST" summary={extrasSummary(l)}
                forceOpen={bad?.line === i && LINE_EXTRAS.includes(bad?.field ?? '')}>
                <FormFields fields={lineFields(l, discountFields)} values={{ discount_pick: pickOf(l) }} onChange={(k, v) => changeLine(i, k, v)} />
                <FormFields fields={lineFields(l, amountFields)} values={l} onChange={(k, v) => changeLine(i, k, v)} pairs />
                <FormFields fields={lineFields(l, gstFields)} values={{ ...l, gst_pick: gstPickOf(l) }} onChange={(k, v) => changeLine(i, k, v)} pairs />
              </Collapsible>
            </BadFieldContext.Provider>
            <Txt bold>
              Amount {money(m.amount)}
              {m.amount != null && (m.gross !== m.taxable || m.gst_amount) ? (
                <Txt muted>  ({money(m.gross)}{m.gross !== m.taxable ? ` - ${money(m.gross! - m.taxable!)} discount` : ''}{m.gst_amount ? ` + ${money(m.gst_amount)} GST` : ''})</Txt>
              ) : null}
            </Txt>
            </Collapsible>
          </View>
        );
      })}
      <View style={styles.screenActions}>
        <Btn kind="ghost" label="+ Add item" onPress={() => onLines([...lines, newLine()])} />
      </View>

      <View style={styles.statRow}>
        <Stat label="Subtotal" value={money(t.subtotal)} />
        <Stat label="Discount" value={money(t.discount_total)} />
        <Stat label="GST" value={money(t.gst_total)} />
        {t.round_off ? <Stat label="Round off" value={money(t.round_off)} /> : null}
        <Stat label="Total" value={money(t.total_value)} tone="ok" />
      </View>
      <ChargeBox lines={lines} values={values} onChange={onChange} />

      <BadFieldContext.Provider value={headerBad}>
        <Txt bold color={colors.primary} style={styles.sectionTitle}>Payments</Txt>
        {saved ? <SalePayments sale={saved} defaultMode={defaultMode} />
          : <NewPayments total={t.total_value} payments={payments ?? []} onPayments={onPayments ?? (() => {})} defaultMode={defaultMode} />}
        <Collapsible title="Add Dispatch Information" style={styles.sectionTitle} summary={dispatchSummary}
          forceOpen={['dispatch_date', 'delivery_details'].includes(headerBad?.field ?? '')}>
          <FormFields fields={dispatchFields} values={values} onChange={changeHeader} />
        </Collapsible>
        <FormFields fields={remarksFields} values={values} onChange={changeHeader} />
      </BadFieldContext.Provider>
    </>
  );
}

const STEPS = [1, 10, 100];
const MODES = [
  { value: 'discount', label: 'As discount (before GST)' },
  { value: 'round', label: 'As round-off (after GST)' },
];

/**
 * "Total to charge": type the total the customer pays (or tap Round down to ₹1 / ₹10 / ₹100) and the sale gets what
 * it takes to land there: an extra discount before GST shared across the items (GST is then charged on less), or a
 * round-off after GST. The items' own discounts stay as they are. Stored as extra_discount / round_off on the sale;
 * changing the items afterwards keeps those amounts, so apply again to land on a round total.
 */
function ChargeBox({ lines, values, onChange }: {
  lines: SaleLine[]; values: Record<string, any>; onChange: (key: string, v: any) => void;
}) {
  const [target, setTarget] = useState('');
  const [mode, setMode] = useState<'discount' | 'round'>('discount');
  const plain = saleCompute(lines).totals.before_round; // the items alone, no extra discount or round-off
  const apply = (to: any, how = mode) => {
    const r = chargeFor(lines, to, how);
    if (!r) return;
    onChange('extra_discount', r.extra_discount ?? '');
    onChange('round_off', r.round_off ?? '');
  };
  const extra = Number(cleanNumber(values.extra_discount)) || 0, round = Number(cleanNumber(values.round_off)) || 0;
  const bad = useContext(BadFieldContext);
  const applied = [extra ? `Extra discount ${money(extra)}` : '', round ? `Round off ${money(round)}` : ''].filter(Boolean).join(' · ');
  return (
    // folded by default: closed, the title row says what was applied
    <Collapsible title="Total Adjustments" style={styles.sectionTitle} summary={applied || 'Not used'}
      forceOpen={bad?.field === 'extra_discount' || bad?.field === 'round_off'}>
      <View style={styles.formGrid}>
        <Input label="Total to charge (₹)" value={target} onChangeText={setTarget} keyboardType="decimal-pad"
          placeholder={plain != null ? String(plain) : ''} onSubmitEditing={() => apply(target)}
          hint="Type the amount the customer pays, then Apply" />
        <ChipField label="Round down to" value="" onChange={(v) => {
          if (plain == null) return;
          const to = Math.floor(plain / Number(v)) * Number(v);
          setTarget(String(to)); apply(to);
        }} choices={STEPS.map((n) => ({ value: n, label: `₹${n}` }))} hint="Sets the total and applies it" />
        <ChipField label="Take the difference" value={mode} onChange={(v) => { if (v) { setMode(v as any); if (target) apply(target, v as any); } }}
          choices={MODES} hint={mode === 'discount' ? 'Lowers the price, so GST is charged on less' : 'Added after GST; GST stays as it is'} />
      </View>
      <View style={styles.screenActions}>
        <Btn small label="Apply" onPress={() => apply(target)} />
        {extra || round ? <Btn small kind="ghost" label="Clear" onPress={() => { setTarget(''); onChange('extra_discount', ''); onChange('round_off', ''); }} /> : null}
      </View>
      {extra || round ? (
        <Txt muted>
          {[extra ? `Extra discount ${money(extra)} before GST, shared across the items` : '', round ? `Round off ${money(round)}` : '']
            .filter(Boolean).join(' · ')}
        </Txt>
      ) : null}
    </Collapsible>
  );
}

// ---- changes sent for review ----

const HEAD_LABELS: Record<string, string> = {
  ...Object.fromEntries([...saleFields, ...dispatchFields, ...remarksFields].map((f) => [f.key, f.label])),
  extra_discount: 'Extra discount (₹)', round_off: 'Round off (₹)',
};
const DATE_KEYS = ['sale_date', 'dispatch_date'];
const MONEY_KEYS = ['amount_paid', 'extra_discount', 'round_off'];
const blank = (v: any) => v == null || v === '';
/** Two stored values the same? Numbers by value, dates by day, empty = empty. */
const alike = (a: any, b: any) => {
  if (blank(a) || blank(b)) return blank(a) && blank(b);
  const ymd = /^\d{4}-\d{2}-\d{2}/;
  if (ymd.test(String(a)) && ymd.test(String(b))) return String(a).slice(0, 10) === String(b).slice(0, 10);
  const na = Number(a), nb = Number(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na === nb;
  return String(a) === String(b);
};

/** One change: "Quantity   15 L → 10 L" (the old value muted and struck through, the new one bold). */
function ChangeRow({ label, was, now }: { label: string; was?: string; now?: string }) {
  return (
    <View style={styles.changeRow}>
      <Txt muted size={font.sm} style={styles.changeLabel}>{titleCase(label)}</Txt>
      {was !== undefined ? <Txt muted style={styles.changeOld}>{was}</Txt> : null}
      {was !== undefined && now !== undefined ? <Txt muted>→</Txt> : null}
      {now !== undefined ? <Txt bold>{now}</Txt> : null}
    </View>
  );
}

/**
 * What a change sent for review would do to a sale. Only what changes is shown:
 * sale fields as "Customer: Sai Stores → Ravi Traders"; each changed item in its own box, named, with a row per
 * field that changes ("Quantity: 15 L → 10 L"); added and removed items with their details; the total with the
 * difference. `snapshot` = the sale (with lines) when the change was asked for, `changes` = what would be saved.
 */
export function ChangeSummary({ snapshot, changes }: { snapshot: any; changes: any }) {
  const { data: customers } = useMasters('customer', true);
  const { data: products } = useMasters('product', true);
  const nameOf = (list: any[] | undefined, id: any) => (blank(id) ? '' : list?.find((m) => same(m.id, id))?.name ?? `#${id}`);
  const { data: stock } = useQuery({ queryKey: ['stock'], queryFn: () => api<any[]>('/stock'), staleTime: 60_000 });
  const batchName = (id: any) => {
    if (blank(id)) return 'Not picked';
    const b = stock?.flatMap((i) => i.batches ?? []).find((x: any) => same(x.batch_id, id))
      ?? snapshot?.lines?.find((x: any) => same(x.batch_id, id));
    return b?.batch_name ?? `Batch #${id}`;
  };
  const shown = (k: string, v: any) => {
    if (blank(v)) return 'Empty';
    if (k === 'customer_id') return nameOf(customers, v);
    if (DATE_KEYS.includes(k)) return day(v);
    if (MONEY_KEYS.includes(k)) return money(v);
    return String(v);
  };
  const head: { label: string; was: string; now: string }[] = [];
  for (const k of Object.keys(changes ?? {})) {
    if (k === 'lines' || k === 'override' || !(k in HEAD_LABELS)) continue;
    if (!alike(snapshot?.[k], changes[k])) head.push({ label: HEAD_LABELS[k], was: shown(k, snapshot?.[k]), now: shown(k, changes[k]) });
  }

  // an item's parts, each as words
  const unitOf = (l: any) => { const u = products?.find((p) => same(p.id, l.product_id))?.data?.unit ?? ''; return u === 'litre' ? 'L' : u; };
  const qtyText = (l: any) => (blank(l.qty) ? 'Empty' : `${fmt(l.qty, 3)}${unitOf(l) ? ` ${unitOf(l)}` : ''}`);
  const discText = (l: any) => (!blank(l.discount_pct) ? `${fmt(l.discount_pct)}%` : !blank(l.discount) ? money(l.discount) : 'None');
  const PARTS: { key: string; label: string; text: (l: any) => string; same: (a: any, b: any) => boolean }[] = [
    { key: 'product_id', label: 'Product', text: (l) => nameOf(products, l.product_id) || 'No product', same: (a, b) => alike(a.product_id, b.product_id) },
    { key: 'packaging_size', label: 'Pack size', text: (l) => (blank(l.packaging_size) ? 'None' : l.packaging_size), same: (a, b) => alike(a.packaging_size, b.packaging_size) },
    { key: 'qty', label: 'Quantity', text: qtyText, same: (a, b) => alike(a.qty, b.qty) },
    { key: 'rate', label: 'Rate', text: (l) => (blank(l.rate) ? 'Empty' : money(l.rate)), same: (a, b) => alike(a.rate, b.rate) },
    // a % discount is stored with its ₹ too: compare the ₹ only when no % is set
    { key: 'discount', label: 'Discount', text: discText,
      same: (a, b) => alike(a.discount_pct, b.discount_pct) && (!blank(a.discount_pct) || alike(a.discount, b.discount)) },
    { key: 'gst_pct', label: 'GST', text: (l) => (blank(l.gst_pct) ? 'None' : `${fmt(l.gst_pct)}%`), same: (a, b) => alike(a.gst_pct, b.gst_pct) },
    { key: 'batch_id', label: 'Batch', text: (l) => batchName(l.batch_id), same: (a, b) => alike(a.batch_id, b.batch_id) },
  ];
  /** "Coconut oil · 5 litres pack · 15 L x ₹476 · 5% off · GST 5%" for an added or removed item */
  const describe = (l: any) => [nameOf(products, l.product_id) || 'No product', blank(l.packaging_size) ? '' : `${l.packaging_size} pack`,
    `${qtyText(l)} x ${blank(l.rate) ? '-' : money(l.rate)}`, discText(l) === 'None' ? '' : `${discText(l)} off`,
    blank(l.gst_pct) ? '' : `GST ${fmt(l.gst_pct)}%`].filter(Boolean).join(' · ');
  const items: React.ReactNode[] = [];
  if (Array.isArray(changes?.lines)) {
    const was: any[] = snapshot?.lines ?? [];
    const now: any[] = changes.lines;
    for (let i = 0; i < Math.max(was.length, now.length); i++) {
      const a = was[i], b = now[i];
      if (a && b) {
        const diff = PARTS.filter((p) => !p.same(a, b));
        if (!diff.length) continue;
        const name = nameOf(products, b.product_id) || nameOf(products, a.product_id) || 'No product';
        items.push(
          <View key={i} style={styles.changeBox}>
            <Txt bold>Item {i + 1} · {name}{!blank(b.packaging_size) ? <Txt muted> · {b.packaging_size} pack</Txt> : null}</Txt>
            {diff.map((p) => <ChangeRow key={p.key} label={p.label} was={p.text(a)} now={p.text(b)} />)}
          </View>,
        );
      } else {
        const l = a ?? b;
        items.push(
          <View key={i} style={styles.changeBox}>
            <View style={styles.changeRow}>
              <Txt bold>Item {i + 1}</Txt>
              <Badge label={a ? 'Removed' : 'Added'} tone={a ? 'bad' : 'ok'} />
            </View>
            <Txt muted={!!a} style={a ? styles.changeOld : undefined}>{describe(l)}</Txt>
          </View>,
        );
      }
    }
  }
  const total = saleCompute(changes?.lines ?? snapshot?.lines ?? [], { ...snapshot, ...changes }).totals.total_value;
  const totalChanged = !alike(snapshot?.total_value, total);
  const delta = Number(total ?? 0) - Number(snapshot?.total_value ?? 0);
  if (!head.length && !items.length && !totalChanged && !changes?.override) {
    return <Txt muted>Nothing would change: this request is the same as the sale, so approving it does nothing.</Txt>;
  }

  // ---- what it means, in words ----
  // stock: per product, how much more (or less) the sale would take; only when the items change
  const stockWords: string[] = [];
  if (Array.isArray(changes?.lines)) {
    const sum = (ls: any[]) => { const m = new Map<string, number>(); for (const l of ls ?? []) if (!blank(l.product_id)) m.set(String(l.product_id), (m.get(String(l.product_id)) ?? 0) + (Number(cleanNumber(l.qty)) || 0)); return m; };
    const was = sum(snapshot?.lines), now = sum(changes.lines);
    for (const id of new Set([...was.keys(), ...now.keys()])) {
      const d = (now.get(id) ?? 0) - (was.get(id) ?? 0);
      if (Math.abs(d) < 1e-9) continue;
      const unit = unitOf({ product_id: id });
      const q = `${fmt(Math.abs(d), 3)}${unit ? ` ${unit}` : ''} of ${nameOf(products, id)}`;
      stockWords.push(d < 0 ? `Puts ${q} back into stock` : `Takes ${q} more from stock`);
    }
  }
  // money: what the customer has paid against the new total
  const paid = Number(snapshot?.amount_paid ?? 0) || (snapshot?.payment_status === 'Paid' ? Number(snapshot?.total_value ?? 0) : 0);
  let moneyWords = '';
  if (totalChanged && paid > 0) {
    const left = Number(total ?? 0) - paid;
    moneyWords = left < -0.005 ? `The customer has paid ${money(paid)}: ${money(-left)} to give back`
      : left > 0.005 ? `The customer has paid ${money(paid)}: ${money(left)} still to collect`
      : `The customer has paid ${money(paid)}: exactly the new total`;
  }
  // one line saying the gist: the first few changes, then the bill
  const gist: string[] = [];
  if (Array.isArray(changes?.lines)) {
    const was: any[] = snapshot?.lines ?? [], now: any[] = changes.lines;
    for (let i = 0; i < Math.max(was.length, now.length) && gist.length < 2; i++) {
      const a = was[i], b = now[i];
      if (a && b) {
        const diff = PARTS.filter((p) => !p.same(a, b));
        if (!diff.length) continue;
        const name = nameOf(products, b.product_id) || 'Item ' + (i + 1);
        const p0 = diff[0];
        gist.push(p0.key === 'product_id' ? `${p0.text(a)} → ${p0.text(b)}` : `${name} ${p0.key === 'qty' ? '' : p0.label.toLowerCase() + ' '}${p0.text(a)} → ${p0.text(b)}`.replace('  ', ' '));
      } else gist.push(`${a ? 'Removes' : 'Adds'} ${nameOf(products, (a ?? b).product_id) || 'an item'}`);
    }
  }
  if (!gist.length && head.length) gist.push(`${head[0].label} ${head[0].was} → ${head[0].now}`);
  if (totalChanged) gist.push(delta < 0 ? `bill down ${money(-delta)}` : `bill up ${money(delta)}`);

  return (
    <View style={styles.changeList}>
      {gist.length ? <Txt bold size={font.md}>{gist.join(' · ').replace(/^./, (c) => c.toUpperCase())}</Txt> : null}
      {/* what it means for stock and for money, as plain sentences */}
      {stockWords.map((w) => <Txt key={w} size={font.sm} color={colors.info}>• {w}</Txt>)}
      {moneyWords ? <Txt size={font.sm} color={moneyWords.includes('give back') ? colors.warn : colors.muted}>• {moneyWords}</Txt> : null}
      {head.length ? <View style={styles.changeBox}>{head.map((h) => <ChangeRow key={h.label} {...h} />)}</View> : null}
      {items}
      {totalChanged ? (
        <View style={styles.changeRow}>
          <Txt muted size={font.sm} style={styles.changeLabel}>Total</Txt>
          <Txt muted style={styles.changeOld}>{money(snapshot?.total_value)}</Txt>
          <Txt muted>→</Txt>
          <Txt bold>{money(total)}</Txt>
        </View>
      ) : null}
      {changes?.override ? <Txt color={colors.warn}>Stock may go below zero (Save anyway was chosen).</Txt> : null}
    </View>
  );
}
