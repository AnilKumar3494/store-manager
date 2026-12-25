import React, { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { INTAKE_REF, MOVE_LABELS, SALE_REF } from '@oilstore/shared';
import { MoreRows, usePaged } from '@/lib/paging';
import { ExportActions } from '@/lib/exports';
import { DateRange } from '@/lib/form';
import { colors, font, styles } from '@/lib/theme';
import { Badge, Banner, Btn, Card, DataList, KV, Screen, Txt, dateStr, dateTime, errText, fmt, type Col } from '@/lib/ui';

const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n, 3);

// Rows that came from an intake entry, a batch or a sale open it
const OPENS: Record<string, string> = { [INTAKE_REF]: '/intake', batches: '/production', [SALE_REF]: '/sales' };

const cols: Col[] = [
  { key: 'entry_date', label: 'Date', primary: true, render: (r) => (
    // a row typed with a date after today is listed, but not in today's closing stock yet
    r.later ? <View style={styles.badgeRow}><Txt bold>{dateStr(r.entry_date)}</Txt><Badge label="Dated Later" tone="warn" /></View>
      : <Txt bold>{dateStr(r.entry_date)}</Txt>) },
  { key: 'move_type', label: 'Movement', flex: 1.5, render: (r) => <Txt>{MOVE_LABELS[r.move_type] ?? r.move_type}</Txt> },
  { key: 'qty_delta', label: 'Quantity', align: 'right', render: (r) => (
    <Txt bold color={r.qty_delta < 0 ? colors.danger : colors.ok}>{signed(r.qty_delta)}</Txt>) },
  { key: 'balance', label: 'Balance', align: 'right', render: (r) => <Txt color={r.balance < 0 ? colors.danger : undefined}>{fmt(r.balance, 3)}</Txt> },
  { key: 'note', label: 'Note', flex: 1.5 },
  { key: 'source', label: 'From', flex: 1.5, render: (r) => (
    <Txt color={OPENS[r.ref_table] ? colors.primary : undefined}>{r.source || '-'}</Txt>) },
  { key: 'ts', label: 'Recorded', flex: 1.5, hideOnPhone: true, render: (r) => <Txt muted size={font.sm}>{dateTime(r.ts)}</Txt> },
];

export default function StockLedger() {
  // ?from=&to= (e.g. from Daily Closing: one day) open the history on those dates
  const { item_key, from: f0, to: t0 } = useLocalSearchParams<{ item_key: string; from?: string; to?: string }>();
  const key = item_key ?? '';
  const ymd = (v: any) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? String(v) : '');
  const [from, setFrom] = useState(ymd(f0));
  const [to, setTo] = useState(ymd(t0));
  // 50 rows at a time; the item, opening and closing come with the first page
  const list = usePaged(['stock', 'ledger', key, from, to], `/stock/ledger?item_key=${encodeURIComponent(key)}&from=${from}&to=${to}`);
  const { first: data, error } = list;
  const item = data?.item;
  const unit = item?.unit ?? '';
  const actions = (
    <>
      <Btn label="Back" kind="ghost" onPress={() => router.navigate('/stock' as any)} />
      <Btn label="Adjust this item" onPress={() => router.navigate(`/stock/adjust?item_key=${encodeURIComponent(key)}` as any)} />
    </>
  );
  return (
    <Screen title={item?.name ?? 'Stock history'} actions={actions}
      subtitle={item ? `Closing stock now: ${fmt(item.balance, 3)} ${unit}` : undefined}>
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      <ExportActions name="stock-history" params={{ item_key: key, from, to }} print />
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      {data ? (
        <Card>
          <KV label={from ? `Opening stock (before ${from})` : 'Opening stock'} value={`${fmt(data.opening, 3)} ${unit}`} />
          <KV label={to ? `Closing stock (end of ${to})` : 'Closing stock (today)'} value={`${fmt(data.closing, 3)} ${unit}`} />
          {data.later ? <KV label="Dated after today" value={`${data.later > 0 ? '+' : ''}${fmt(data.later, 3)} ${unit}`} /> : null}
          <Txt muted size={font.sm}>Newest first. Rows are never changed or removed; a correction is a new row.</Txt>
          {data.later ? <Txt muted size={font.sm}>Rows dated after today are listed but not counted in today's stock until that day.</Txt> : null}
        </Card>
      ) : null}
      <DataList rows={error ? [] : list.rows} cols={cols} empty="No movements in this period."
        onPress={(r) => { if (OPENS[r.ref_table] && r.ref_id != null) router.navigate(`${OPENS[r.ref_table]}/${r.ref_id}` as any); }} />
      {!error && list.rows ? <MoreRows shown={list.rows.length} total={list.total} more={list.more} loading={list.loading} onMore={list.loadMore} /> : null}
    </Screen>
  );
}
