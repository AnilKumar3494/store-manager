// The Sales tab of the Reports screen: six views of the sales in a period, worked out by /reports/sales/*.
// Money is shown here (the production reports stay without it). Cards on every screen size.
import React, { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ExportActions } from './exports';
import { api } from './api';
import { useShowMore } from './paging';
import { colors, font, size, styles } from './theme';
import {
  Badge, Banner, Card, CardGrid, Chips, Meter, Metric, ReportCard, Stat, Txt, errText, fmt, money, statusTone, today, tones, type Tone,
} from './ui';

const VIEWS = [
  { value: 'overview', label: 'Overview' },
  { value: 'customers', label: 'Customers' },
  { value: 'products', label: 'Products' },
  { value: 'channels', label: 'Channels' },
  { value: 'payments', label: 'Payments' },
  { value: 'gst', label: 'GST' },
];

const FINAL = [
  { value: 'all', label: 'All Sales' },
  { value: 'yes', label: 'Final' },
  { value: 'no', label: 'Not Final' },
];

const NOTE: Record<string, string> = {
  overview: 'One card per day with sales, newest first. Tap a day to see its sales.',
  customers: 'One card per customer, biggest value first. Tap a customer to see their sales.',
  products: 'One card per product, biggest value first. Value before GST is after every discount; the round-off of a sale belongs to no product.',
  channels: 'Online, offline and wholesale sales, with what each sold.',
  payments: 'What is paid and what is still owed. Partial sales count their balance. Age is the days since the sale. Payment type counts the money received of each type.',
  gst: 'Taxable value and GST per rate, from the priced items. One GST figure: no CGST / SGST / IGST split yet. Round-off is not taxed.',
};

const EMPTY: Record<string, string> = {
  overview: 'No sales in this period.',
  customers: 'No sales in this period.',
  products: 'No items sold in this period.',
  channels: 'No sales in this period.',
  payments: 'Nothing is owed on the sales of this period.',
  gst: 'No priced items in this period.',
};

const has = (v: any) => v != null && v !== '' && Number(v) !== 0;
const pct = (v: any) => (v == null ? '-' : `${fmt(v, 1)}%`);
/** "L" for litre, else the unit as it is. */
const unitShort = (u?: string | null) => (u === 'litre' ? 'L' : u ?? '');
/** "12 L · 16 kg" */
const litresKg = (r: any) => [r.litres != null && `${fmt(r.litres, 3)}\u00a0L`, r.kg != null && `${fmt(r.kg, 3)}\u00a0kg`].filter(Boolean).join(' · ');
/** "Groundnut oil 12 L · AKK Cashew Powder 16 kg" */
const productLine = (ps?: any[]) => (ps ?? []).map((p) => `${p.name ?? 'Product not set'} ${fmt(p.qty, 3)}\u00a0${unitShort(p.unit)}`.trim()).join(' · ');
/** "9 Dec 2026" from YYYY-MM-DD. */
const dayStr = (v: any) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '-');
const ago = (v: any) => {
  if (!v) return '';
  const d = Math.round((Date.parse(`${today()}T00:00:00`) - Date.parse(`${String(v).slice(0, 10)}T00:00:00`)) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};
const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n, 0)} ${n === 1 ? one : many}`;
const owedTone = (v: any): Tone | undefined => (has(v) ? 'warn' : undefined);
/** Days since the sale: grey up to 30, yellow up to 90, red past that. */
const ageTone = (d: any): Tone => (d > 90 ? 'bad' : d > 30 ? 'warn' : 'neutral');

/** Grey parts on one line, separated by dots. */
function Meta({ parts }: { parts: (string | null | false | undefined)[] }) {
  const shown = parts.filter(Boolean);
  return shown.length ? <Txt muted size={font.sm}>{shown.join(' · ')}</Txt> : null;
}
const Missing = ({ children }: { children: string }) => <Txt bold color={colors.warn}>{children}</Txt>;
function Share({ value, of }: { value: any; of: string }) {
  if (!value) return null;
  return (
    <View>
      <Meter pct={value} />
      <Txt muted size={font.xs}>{pct(value)} of {of}</Txt>
    </View>
  );
}
function Badges({ list }: { list: { label: string; tone: Tone }[] }) {
  return list.length ? <View style={styles.badgeRow}>{list.map((b) => <Badge key={b.label} label={b.label} tone={b.tone} />)}</View> : null;
}

// ---------- the cards ----------

function DayCard({ r }: { r: any }) {
  return (
    <ReportCard onPress={() => router.navigate(`/sales?from=${r.day}&to=${r.day}` as any)}>
      <View style={styles.reportHead}>
        <Txt bold>{dayStr(r.day)}</Txt>
        <Txt bold>{money(r.total_value)}</Txt>
      </View>
      <Meta parts={[plural(r.sales, 'sale'), plural(r.customers, 'customer'), ago(r.day)]} />
      <View style={styles.metricRow}>
        <Metric wide label="GST" value={money(r.gst_total)} />
        <Metric wide label="Discounts" value={money(r.discount_total)} />
        <Metric wide label="Not paid yet" value={money(r.not_paid)} tone={owedTone(r.not_paid)} />
      </View>
      {litresKg(r) || has(r.round_off) ? (
        <View style={styles.reportFoot}>
          <Meta parts={[litresKg(r) && `Sold ${litresKg(r)}`, has(r.round_off) && `Round off ${money(r.round_off)}`]} />
        </View>
      ) : null}
    </ReportCard>
  );
}

function CustomerCard({ r, from, to }: { r: any; from: string; to: string }) {
  return (
    <ReportCard onPress={r.id != null ? () => router.navigate(`/sales?customer_id=${r.id}&from=${from}&to=${to}` as any) : undefined}>
      <View style={styles.reportHead}>
        {r.name ? <Txt bold>{r.name}</Txt> : <Missing>No customer set</Missing>}
        <Txt bold>{money(r.total_value)}</Txt>
      </View>
      <Meta parts={[plural(r.sales, 'sale'), `last sale ${dayStr(r.last_day)} (${ago(r.last_day)})`]} />
      <View style={styles.metricRow}>
        <Metric wide label="Paid" value={money(r.paid)} />
        <Metric wide label="Balance due" value={money(r.balance_due)} tone={owedTone(r.balance_due)} />
        {litresKg(r) ? <Metric wide label="Sold" value={litresKg(r)} /> : null}
      </View>
      <Share value={r.share_pct} of="all sales in this period" />
      {r.products?.length ? (
        <View style={styles.reportFoot}><Txt muted size={font.sm}>{productLine(r.products)}</Txt></View>
      ) : null}
    </ReportCard>
  );
}

function ProductCard({ r }: { r: any }) {
  const u = unitShort(r.unit);
  const badges: { label: string; tone: Tone }[] = [];
  if (r.unpriced_lines) badges.push({ label: `${plural(r.unpriced_lines, 'item')} without quantity or rate`, tone: 'neutral' });
  return (
    <ReportCard>
      <View style={styles.reportHead}>
        {r.name ? <Txt bold>{r.name}</Txt> : <Missing>Product not set</Missing>}
        {r.product_type ? <Badge label={r.product_type === 'oil' ? 'Oil' : 'Oil cake'} tone={r.product_type === 'oil' ? 'info' : 'neutral'} /> : null}
      </View>
      <Meta parts={[plural(r.sales, 'sale'), plural(r.customers, 'customer'), r.packs?.length && `Packs ${r.packs.join(', ')}`]} />
      <View style={styles.metricRow}>
        <Metric label="Sold" value={fmt(r.qty, 3)} unit={u} strong />
        <Metric wide label="Value before GST" value={money(r.taxable)} strong />
        <Metric wide label="GST" value={money(r.gst_amount)} />
      </View>
      <Share value={r.share_pct} of="the value before GST of all items" />
      <View style={styles.reportFoot}>
        <Meta parts={[
          `With GST ${money(r.amount)}`,
          r.avg_rate != null && `Average rate ${money(r.avg_rate)}${u ? ` / ${u}` : ''}`,
          r.net_rate != null && r.net_rate !== r.avg_rate && `${money(r.net_rate)}${u ? ` / ${u}` : ''} after discounts`,
          has(r.discount) && `Discounts ${money(r.discount)}`,
        ]} />
        <Badges list={badges} />
      </View>
    </ReportCard>
  );
}

function ChannelCard({ r }: { r: any }) {
  return (
    <ReportCard>
      <View style={styles.reportHead}>
        {r.channel ? <Txt bold>{r.channel}</Txt> : <Missing>No channel set</Missing>}
        <Txt bold>{money(r.total_value)}</Txt>
      </View>
      <Meta parts={[plural(r.sales, 'sale'), plural(r.customers, 'customer')]} />
      <View style={styles.metricRow}>
        <Metric wide label="Sold" value={litresKg(r) || '-'} />
        <Metric wide label="Not paid yet" value={money(r.not_paid)} tone={owedTone(r.not_paid)} />
      </View>
      <Share value={r.share_pct} of="all sales in this period" />
      {r.products?.length ? (
        <View style={styles.reportFoot}><Txt muted size={font.sm}>{productLine(r.products)}</Txt></View>
      ) : null}
    </ReportCard>
  );
}

function OwedCard({ r }: { r: any }) {
  const badges: { label: string; tone: Tone }[] = [];
  if (r.payment_status) badges.push({ label: r.payment_status, tone: statusTone(r.payment_status) });
  else badges.push({ label: 'Payment not set', tone: 'neutral' });
  if (r.payment_mode) badges.push({ label: r.payment_mode, tone: 'info' });
  if (r.finalized_at) badges.push({ label: 'Final', tone: 'info' });
  if (r.pending_review) badges.push({ label: 'Change waiting', tone: 'warn' });
  return (
    <ReportCard onPress={() => router.navigate(`/sales/${r.id}` as any)}>
      <View style={styles.reportHead}>
        <View>
          <Txt bold>{r.invoice_no ?? `Sale #${r.id}`}</Txt>
          <Txt muted size={font.xs}>{dayStr(r.day)}</Txt>
        </View>
        <Badge label={r.age_days > 0 ? plural(r.age_days, 'day') : 'Today'} tone={ageTone(r.age_days)} />
      </View>
      <Meta parts={[r.customer_name ?? 'No customer set', r.channel]} />
      <View style={styles.metricRow}>
        <Metric wide label="Total" value={money(r.total_value)} />
        <Metric wide label="Paid" value={money(r.paid)} />
        <Metric wide label="Balance due" value={money(r.balance_due)} strong tone="warn" />
      </View>
      <View style={styles.reportFoot}><Badges list={badges} /></View>
    </ReportCard>
  );
}

function GstCard({ r }: { r: any }) {
  return (
    <ReportCard>
      <View style={styles.reportHead}>
        <Txt bold>{r.rate ? `GST ${fmt(r.rate, 2)}%` : 'No GST'}</Txt>
        <Txt muted size={font.sm}>{plural(r.lines, 'item')} · {plural(r.sales, 'sale')}</Txt>
      </View>
      <View style={styles.metricRow}>
        <Metric wide label="Taxable value" value={money(r.taxable)} />
        <Metric wide label="GST" value={money(r.gst_amount)} strong />
        <Metric wide label="With GST" value={money(r.amount)} />
      </View>
      {r.rate ? <Share value={r.share_pct} of="all GST in this period" /> : null}
      {r.products?.length ? <View style={styles.reportFoot}><Txt muted size={font.sm}>{r.products.join(', ')}</Txt></View> : null}
    </ReportCard>
  );
}

/** Payments: per status, per payment type and the age of what is owed, one card each, above the list of sales owed. */
function PaymentGroups({ t }: { t: any }) {
  const groups = [
    { title: 'By Payment Status', rows: t.by_status, label: (v: any) => v ?? 'Not set', value: (g: any) => money(g.total_value),
      sub: (g: any) => `${plural(g.sales, 'sale')}${has(g.balance_due) ? ` · ${money(g.balance_due)} due` : ''}`,
      tone: (g: any) => (g.value ? statusTone(g.value) : undefined) },
    { title: 'By Payment Type', rows: t.by_mode, label: (v: any) => v ?? 'Not set', value: (g: any) => money(g.paid),
      sub: (g: any) => `${plural(g.payments, 'payment')} on ${plural(g.sales, 'sale')}`, tone: () => undefined },
    { title: 'Age of What Is Owed', rows: t.ageing.map((a: any) => ({ ...a, value: a.label })), label: (v: any) => v,
      value: (g: any) => money(g.balance_due), sub: (g: any) => plural(g.sales, 'sale'),
      tone: (g: any) => (has(g.balance_due) && g.from > 30 ? (g.from > 90 ? 'bad' : 'warn') : undefined) },
  ];
  return (
    <CardGrid items={groups} min={size.reportCard} keyOf={(g) => g.title} render={(g) => (
      <Card style={styles.reportCard}>
        <Txt bold>{g.title}</Txt>
        {g.rows.length ? (
          <View style={styles.metricRow}>
            {g.rows.map((x: any) => (
              <View key={String(x.value)} style={[styles.metric, styles.metricPair]}>
                <Txt muted size={font.xs}>{g.label(x.value)}</Txt>
                <Txt bold color={g.tone(x) ? tones[g.tone(x) as Tone][1] : undefined}>{g.value(x)}</Txt>
                <Txt muted size={font.xs}>{g.sub(x)}</Txt>
              </View>
            ))}
          </View>
        ) : <Txt muted>No sales in this period.</Txt>}
      </Card>
    )} />
  );
}

/** The totals tiles of one view. */
function Totals({ view, t }: { view: string; t: any }) {
  const roundOff = has(t.round_off) ? <Stat wide label="Round off" value={money(t.round_off)} /> : null;
  if (view === 'overview') return (
    <View style={styles.statRow}>
      <Stat label="Sales" value={fmt(t.sales, 0)} unit={t.final ? `${t.final} final` : undefined} />
      <Stat wide label="Total value" value={money(t.total_value)} />
      <Stat wide label="Paid" value={money(t.paid)} />
      <Stat wide label="Not paid yet" value={money(t.not_paid)} tone={owedTone(t.not_paid)} />
      <Stat wide label="GST" value={money(t.gst_total)} />
      <Stat wide label="Discounts" value={money(t.discount_total)} />
      {roundOff}
      <Stat wide label="Sold" value={litresKg(t) || '-'} />
      <Stat wide label="Average sale" value={money(t.avg_sale)} />
    </View>
  );
  if (view === 'customers') return (
    <View style={styles.statRow}>
      <Stat label="Customers" value={fmt(t.customers, 0)} />
      <Stat label="Sales" value={fmt(t.sales, 0)} />
      <Stat wide label="Total value" value={money(t.total_value)} />
      <Stat wide label="Paid" value={money(t.paid)} />
      <Stat wide label="Balance due" value={money(t.balance_due)} tone={owedTone(t.balance_due)} />
      <Stat wide label="Sold" value={litresKg(t) || '-'} />
    </View>
  );
  if (view === 'products') return (
    <View style={styles.statRow}>
      <Stat label="Products" value={fmt(t.products, 0)} />
      <Stat wide label="Sold" value={litresKg(t) || '-'} />
      <Stat wide label="Value before GST" value={money(t.taxable)} />
      <Stat wide label="Discounts" value={money(t.discount)} />
      <Stat wide label="GST" value={money(t.gst_amount)} />
      {roundOff}
      <Stat wide label="Total value" value={money(t.total_value)} />
    </View>
  );
  if (view === 'channels') return (
    <View style={styles.statRow}>
      <Stat label="Channels" value={fmt(t.channels, 0)} />
      <Stat label="Sales" value={fmt(t.sales, 0)} />
      <Stat wide label="Total value" value={money(t.total_value)} />
      <Stat wide label="Not paid yet" value={money(t.not_paid)} tone={owedTone(t.not_paid)} />
      <Stat wide label="Sold" value={litresKg(t) || '-'} />
    </View>
  );
  if (view === 'payments') return (
    <View style={styles.statRow}>
      <Stat label="Sales" value={fmt(t.sales, 0)} />
      <Stat wide label="Total value" value={money(t.total_value)} />
      <Stat wide label="Paid" value={money(t.paid)} />
      <Stat wide label="Still owed" value={money(t.balance_due)} tone={owedTone(t.balance_due)} />
      <Stat label="Sales owed" value={fmt(t.outstanding, 0)} />
      {t.oldest_days != null ? <Stat label="Oldest unpaid" value={fmt(t.oldest_days, 0)} unit="days" tone={ageTone(t.oldest_days)} /> : null}
    </View>
  );
  return (
    <View style={styles.statRow}>
      <Stat wide label="Taxable value" value={money(t.taxable)} />
      <Stat wide label="GST" value={money(t.gst_amount)} />
      <Stat wide label="With GST" value={money(t.amount)} />
      <Stat label="GST rates" value={fmt(t.rates, 0)} />
    </View>
  );
}

export function SalesReports({ from, to }: { from: string; to: string }) {
  // the view is kept in the link (?view=customers), Overview has none
  const params = useLocalSearchParams<{ view?: string }>();
  const view = VIEWS.some((v) => v.value === params.view) ? params.view! : 'overview';
  const setView = (v: string) => router.setParams({ view: v === 'overview' ? undefined : v });
  const [final, setFinal] = useState('all');
  const { data, error } = useQuery({
    queryKey: ['reports', 'sales', view, from, to, final],
    queryFn: () => api<{ rows: any[]; totals: any; view: string }>(`/reports/sales/${view}?from=${from}&to=${to}&final=${final}`)
      .then((d) => ({ ...d, view })),
    staleTime: 0,
  });
  // the rows belong to the view they were fetched for; while another view loads, show the spinner
  const shown = data && data.view === view && !error ? data : undefined;
  // 50 cards at a time (the totals cover every row); a new view, filter or dates start again from 50
  const [cards, moreCards] = useShowMore(shown?.rows, `${view}|${from}|${to}|${final}`);
  const render = (r: any) => {
    if (view === 'customers') return <CustomerCard r={r} from={from} to={to} />;
    if (view === 'products') return <ProductCard r={r} />;
    if (view === 'channels') return <ChannelCard r={r} />;
    if (view === 'payments') return <OwedCard r={r} />;
    if (view === 'gst') return <GstCard r={r} />;
    return <DayCard r={r} />;
  };
  return (
    <>
      <Chips options={VIEWS} value={view} onChange={setView} />
      <Chips options={FINAL} value={final} onChange={setFinal} />
      <Txt muted size={font.sm}>{NOTE[view]}</Txt>
      <ExportActions name={`sales-${view}`} params={{ from, to, final }} print />
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      {shown ? <Totals view={view} t={shown.totals} /> : null}
      {shown && view === 'payments' ? <PaymentGroups t={shown.totals} /> : null}
      {shown && view === 'payments' && shown.rows.length ? <Txt bold>Still to Be Paid · Oldest First</Txt> : null}
      <CardGrid items={shown ? cards : error ? [] : undefined} render={render} min={size.reportCard}
        keyOf={(r: any, i) => `${view}-${r.id ?? r.day ?? r.channel ?? r.rate ?? 'none'}-${i}`} empty={EMPTY[view]} />
      {moreCards}
    </>
  );
}
