import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { PAYMENT_STATUSES, balanceDue } from '@oilstore/shared';
import { api } from '@/lib/api';
import { DraftLinks } from '@/lib/drafts';
import { MoreRows, usePaged } from '@/lib/paging';
import { ExportActions } from '@/lib/exports';
import { DateRange, useMasters } from '@/lib/form';
import { font, styles } from '@/lib/theme';
import { Badge, Banner, Btn, Chips, DataList, Screen, Stat, Txt, errText, fmt, money, statusTone, type Col } from '@/lib/ui';

/** "13 Nov 2026" from YYYY-MM-DD. */
const day = (v: any) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '-');
/** "40 L · 25 kg", the quantity of a sale per unit. */
const qty = (r: any) => [r.litres != null && `${fmt(r.litres, 3)} L`, r.kg != null && `${fmt(r.kg, 3)} kg`].filter(Boolean).join(' · ') || '-';

const cols: Col[] = [
  { key: 'invoice_no', label: 'Invoice', min: 7, primary: true, render: (r) => (
    <View>
      <Txt bold>{r.invoice_no ?? `Sale #${r.id}`}</Txt>
      <Txt muted size={font.xs}>{day(r.day)}</Txt>
      {r.finalized_at || r.pending_review ? (
        <View style={styles.badgeRow}>
          {r.finalized_at ? <Badge label="Final" tone="info" /> : null}
          {r.pending_review ? <Badge label="Change waiting" tone="warn" /> : null}
        </View>) : null}
    </View>) },
  { key: 'customer_name', label: 'Customer', flex: 2, min: 8, render: (r) => <Txt>{r.customer_name ?? '-'}</Txt> },
  { key: 'products', label: 'Items', flex: 2, min: 9, render: (r) => <Txt>{r.products ?? '-'}</Txt> },
  { key: 'qty', label: 'Quantity', min: 6, align: 'right', render: (r) => <Txt>{qty(r)}</Txt> },
  { key: 'total_value', label: 'Total', min: 6, align: 'right', render: (r) => <Txt bold>{money(r.total_value)}</Txt> },
  { key: 'channel', label: 'Channel', min: 5.5, hideOnPhone: true, render: (r) => <Txt>{r.channel ?? '-'}</Txt> },
  { key: 'payment_status', label: 'Payment', min: 6, render: (r) => (r.payment_status || r.payment_mode ? (
    <View style={styles.badgeRow}>
      {r.payment_status ? <Badge label={r.payment_status === 'Partial' && balanceDue(r) ? `Partial · ${money(balanceDue(r))} due` : r.payment_status}
        tone={statusTone(r.payment_status)} /> : null}
      {r.payment_mode ? <Badge label={r.payment_mode} tone="info" /> : null}
    </View>) : <Txt muted>-</Txt>) },
];

const ymd = (v: any) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? String(v) : '');

export default function SalesList() {
  // opens with no dates (every sale); pick dates to narrow. A link (e.g. from Reports) may give
  // ?from=&to= (the dates to open on) and ?customer_id= (only that customer's sales, until cleared).
  const params = useLocalSearchParams<{ from?: string; to?: string; customer_id?: string }>();
  const [from, setFrom] = useState(ymd(params.from));
  const [to, setTo] = useState(ymd(params.to));
  const linked = useRef(`${params.from ?? ''}|${params.to ?? ''}`);
  useEffect(() => { // a new link while the screen stays open
    const key = `${params.from ?? ''}|${params.to ?? ''}`;
    if (key !== linked.current) { linked.current = key; setFrom(ymd(params.from)); setTo(ymd(params.to)); }
  }, [params.from, params.to]);
  const customer = /^\d+$/.test(String(params.customer_id ?? '')) ? String(params.customer_id) : '';
  const [payment, setPayment] = useState('all'); // Paid | Partial | Unpaid, or 'all'
  const query = `from=${from}&to=${to}&payment=${payment}&customer_id=${customer}`;
  const list = usePaged(['sales', 'list', from, to, payment, customer], `/sales?${query}`); // 50 at a time
  const { rows: data, error } = list;
  const { data: summary } = useQuery({ queryKey: ['sales', 'summary', from, to, payment, customer], queryFn: () => api<any>(`/sales/summary?${query}`) });
  const { data: customers } = useMasters('customer');
  const customerName = customers?.find((c: any) => String(c.id) === customer)?.name ?? data?.[0]?.customer_name ?? `Customer #${customer}`;
  // each chip says how many sales it holds in these dates
  const chips = [{ value: 'all', label: 'All' }, ...PAYMENT_STATUSES.map((p) => ({ value: p, label: p }))]
    .map((o) => ({ ...o, label: summary?.counts ? `${o.label} (${summary.counts[o.value] ?? 0})` : o.label }));
  const t = summary?.totals;
  return (
    <Screen title="Sales" subtitle="What was sold to whom. Saving a sale takes it out of finished goods stock."
      actions={<Btn label="+ New sale" onPress={() => router.navigate('/sales/new' as any)} />}>
      <DraftLinks prefixes={['sale:', 'sale-payment:']} />
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      {customer ? (
        <View style={styles.filterRow}>
          <Badge label={`Customer: ${customerName}`} tone="info" />
          <Btn kind="ghost" small label="Show All Customers" onPress={() => router.setParams({ customer_id: undefined })} />
        </View>
      ) : null}
      <Chips options={chips} value={payment} onChange={setPayment} />
      {/* every matching sale, not only the 50 shown (dev-exports) */}
      <ExportActions name="sales" params={{ from, to, payment, customer_id: customer }} extra={{ name: 'sale-items', label: 'Export Items CSV' }} />
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      {t?.sales ? (
        <View style={styles.statRow}>
          <Stat label="Sales" value={fmt(t.sales, 0)} />
          <Stat label="Total value" value={money(t.total_value)} />
          <Stat label="Not paid yet" value={money(t.not_paid_value)} tone={Number(t.not_paid_value) ? 'warn' : undefined} />
          <Stat label="Sold (litres)" value={fmt(t.litres, 3)} unit="L" />
          <Stat label="Sold (kg)" value={fmt(t.kg, 3)} unit="kg" />
        </View>
      ) : null}
      <DataList rows={error ? [] : data} cols={cols} onPress={(r) => router.navigate(`/sales/${r.id}` as any)}
        empty={from || to || payment !== 'all' || customer ? 'No sales match these dates and filter.' : 'No sales yet.'} />
      {!error && data ? <MoreRows shown={data.length} total={list.total} more={list.more} loading={list.loading} onMore={list.loadMore} /> : null}
    </Screen>
  );
}
