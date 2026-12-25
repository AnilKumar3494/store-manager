import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ExportActions } from '@/lib/exports';
import { api } from '@/lib/api';
import { DraftLinks } from '@/lib/drafts';
import { colors, font, styles } from '@/lib/theme';
import { QualityBadge, batchFrom } from '@/lib/fgLots';
import { Badge, Banner, Btn, Chips, DataList, Screen, Txt, errText, fmt, withLink, type Col } from '@/lib/ui';

const FILTERS = [
  { value: 'raw', label: 'Raw materials' },
  { value: 'fg', label: 'Finished goods' },
  { value: 'low', label: 'Low stock' },
  { value: 'all', label: 'All' },
];

// How the stock of an opened raw material is split
const SPLITS = [
  { value: 'lot', label: 'Lot' },
  { value: 'grade', label: 'Grade' },
  { value: 'supplier', label: 'Supplier' },
];

const status = (r: any) => {
  if (r.balance < 0) return <Badge label="Below zero" tone="bad" />;
  if (r.low) return <Badge label="Low" tone="warn" />;
  if (r.min_stock != null) return <Badge label="OK" tone="ok" />;
  return <Txt muted>-</Txt>;
};

// Finished goods are split by production batch instead of by lot (each batch's oil and cake is its own lot)
const FG_SHOWN = 8; // batch lines shown before "Show all"
const FG_SPLITS = SPLITS.map((x) => (x.value === 'lot' ? { ...x, label: 'Batch' } : x));

const qty = (n: number, unit: string) => `${fmt(n, 3)} ${unit}`.trim();
/** "+1 kg dated later": rows typed with a date after today, not counted in today's stock yet. */
const laterText = (n: number, unit: string) => `${n > 0 ? '+' : ''}${qty(n, unit)} dated later`;
const adjustUrl = (itemKey: string, lotId?: number, batchId?: number) =>
  `/stock/adjust?item_key=${encodeURIComponent(itemKey)}${lotId != null ? `&lot_id=${lotId}` : ''}${batchId != null ? `&batch_id=${batchId}` : ''}`;

type Line = { key: string; name: string; note?: string; balance: number; lotId?: number; batchId?: number; quality?: string | null; later?: number };

/** The lines of an item's breakdown: one per lot (finished goods: per batch), or added up by grade or by supplier. */
function splitLines(item: any, split: string): Line[] {
  const fg = item.group === 'fg';
  const lots: any[] = fg ? item.batches ?? [] : item.lots ?? [];
  if (split === 'lot' && fg) {
    return lots.map((b) => ({
      key: `batch${b.batch_id}`, name: b.batch_name ?? b.batch_no ?? `Batch #${b.batch_id}`, batchId: b.batch_id, balance: b.balance,
      quality: b.quality_status, note: [b.batch_no, batchFrom(b), `made ${qty(b.made, item.unit)}`].filter(Boolean).join(' · '),
    }));
  }
  if (split === 'lot') {
    return lots.map((l) => ({
      key: `lot${l.lot_id}`, name: l.short_name, lotId: l.lot_id, balance: l.balance, later: l.later,
      note: `${l.lot_no ? `${l.lot_no} · ` : ''}received ${qty(l.received, item.unit)}`,
    }));
  }
  const groups = new Map<string, { balance: number; lots: number }>();
  for (const l of lots) {
    const name = split === 'grade' ? (l.grade ? `Grade ${l.grade}` : 'No grade') : (l.supplier_name ?? 'No supplier');
    const g = groups.get(name) ?? { balance: 0, lots: 0 };
    groups.set(name, { balance: g.balance + l.balance, lots: g.lots + 1 });
  }
  const word = fg ? ['batch', 'batches'] : ['lot', 'lots'];
  return [...groups].map(([name, g]) => ({ key: name, name, balance: g.balance, note: `${g.lots} ${g.lots === 1 ? word[0] : word[1]}` }));
}

/** What opens under an item: its stock split by lot, grade or supplier, and the two things to do with it. */
function Breakdown({ item, split, onSplit }: { item: any; split: string; onSplit: (v: string) => void }) {
  const all = splitLines(item, split);
  const fg = item.group === 'fg';
  // a finished good can have dozens of batches: the oldest few first, the rest on "Show all"
  const [more, setMore] = useState(false);
  const lines = fg && !more ? all.slice(0, FG_SHOWN) : all;
  const hasLots = (fg ? item.batches ?? [] : item.lots ?? []).length > 0;
  const loose = fg ? item.batch_unassigned : item.unassigned; // stock not tied to a lot / to a batch
  return (
    <>
      {hasLots ? (
        <>
          <Txt muted size={font.sm}>Split by</Txt>
          <Chips options={fg ? FG_SPLITS : SPLITS} value={split} onChange={onSplit} />
          <View>
            {lines.map((l) => (
              <View key={l.key} style={styles.detailLine}>
                <View style={[styles.detailName, (l.lotId != null || l.batchId != null) && styles.detailNameLong]}>
                  <View style={styles.traceHead}><Txt>{l.name}</Txt><QualityBadge status={l.quality} /></View>
                  {l.note ? <Txt muted size={font.xs}>{l.note}</Txt> : null}
                  {l.later ? <Txt muted size={font.xs}>{laterText(l.later, item.unit)}</Txt> : null}
                </View>
                <View style={styles.detailValue}>
                  <Txt bold color={l.balance < 0 ? colors.danger : undefined}>{qty(l.balance, item.unit)}</Txt>
                  {l.lotId != null ? (
                    <Btn small kind="ghost" label="Adjust" onPress={() => router.navigate(adjustUrl(item.item_key, l.lotId) as any)} />
                  ) : null}
                  {l.batchId != null ? (
                    <>
                      <Btn small kind="ghost" label="Trace" onPress={() => router.navigate(`/production/${l.batchId}` as any)} />
                      <Btn small kind="ghost" label="Adjust" onPress={() => router.navigate(adjustUrl(item.item_key, undefined, l.batchId) as any)} />
                    </>
                  ) : null}
                </View>
              </View>
            ))}
            {lines.length < all.length || more ? (
              <View style={styles.screenActions}>
                <Btn small kind="ghost" label={more ? 'Show Fewer' : `Show All ${all.length} ${split === 'lot' ? 'Batches' : 'Lines'}`} onPress={() => setMore(!more)} />
              </View>
            ) : null}
            {loose ? (
              <View style={styles.detailLine}>
                <View style={styles.detailName}>
                  <Txt>{fg ? 'Not tied to a batch' : 'Not tied to a lot'}</Txt>
                  <Txt muted size={font.xs}>{fg ? 'Stock added or taken out without a batch' : 'Adjustments and batches saved without a lot'}</Txt>
                </View>
                <View style={styles.detailValue}>
                  <Txt bold color={loose < 0 ? colors.danger : undefined}>{qty(loose, item.unit)}</Txt>
                </View>
              </View>
            ) : null}
            {fg ? <Txt muted size={font.xs}>Each production batch is its own lot. Sales saved before sales were followed by batch come off the oldest batches first.</Txt> : null}
          </View>
        </>
      ) : <Txt muted size={font.sm}>{fg ? 'No batch holds any of this product.' : 'No lots in stock for this material.'}</Txt>}
      {item.later ? (
        <Txt muted size={font.sm}>
          {laterText(item.later, item.unit)}: typed with a date after today, so not in the closing stock until that day. See View history.
        </Txt>
      ) : null}
      <View style={styles.screenActions}>
        <Btn small label="View history" onPress={() => router.navigate(`/stock/ledger?item_key=${encodeURIComponent(item.item_key)}` as any)} />
        <Btn small kind="ghost" label="Adjust" onPress={() => router.navigate(adjustUrl(item.item_key) as any)} />
      </View>
    </>
  );
}

export default function Stock() {
  const [filter, setFilter] = useState('raw');
  const [open, setOpen] = useState(''); // item_key of the opened row
  const [split, setSplit] = useState('lot');
  const { data, error } = useQuery({ queryKey: ['stock'], queryFn: () => api<any[]>('/stock'), staleTime: 0 });
  const rows = data?.filter((r) => filter === 'all' || (filter === 'low' ? r.low || r.balance < 0 : r.group === filter));

  const cols: Col[] = [
    { key: 'name', label: 'Item', flex: 2, primary: true, render: (r) => (
      // inactive items and ones missing from master data in caution yellow
      <Txt bold color={r.active === false || r.known === false ? colors.warn : undefined}>
        {open === r.item_key ? '▾ ' : '▸ '}{r.name}{r.active === false ? ' (inactive)' : ''}
      </Txt>) },
    // the type only says something where both kinds are listed together
    ...(filter === 'all' || filter === 'low' ? [{ key: 'group', label: 'Type', render: (r: any) => (
      <Txt muted>{r.group === 'raw' ? 'Raw Material' : 'Finished Goods'}</Txt>) }] : []),
    { key: 'balance', label: 'Closing stock', align: 'right', render: (r) => (
      <View style={styles.cellEnd}>
        <Txt bold color={r.balance < 0 ? colors.danger : undefined}>{qty(r.balance, r.unit)}</Txt>
        {r.later ? <Txt muted size={font.xs}>{laterText(r.later, r.unit)}</Txt> : null}
      </View>) },
    { key: 'min_stock', label: 'Minimum level', align: 'right', render: (r) => <Txt muted>{r.min_stock == null ? '-' : qty(r.min_stock, r.unit)}</Txt> },
    { key: 'low', label: 'Status', render: status },
  ];

  return (
    <Screen title="Stock" subtitle="Closing stock = the sum of every movement of the item dated up to today. Tap an item to see what it is made up of."
      actions={<Btn label="Damage / adjustment" onPress={() => router.navigate('/stock/adjust' as any)} />}>
      <DraftLinks prefixes={['adjust:']} />
      <Chips options={FILTERS} value={filter} onChange={setFilter} />
      <ExportActions name="stock" params={{ group: filter }} extra={{ name: 'stock-lots', label: 'Export Lots and Batches CSV' }} />
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      <DataList rows={error ? [] : rows} cols={cols}
        onPress={(r) => setOpen(open === r.item_key ? '' : r.item_key)}
        detail={(r) => (open === r.item_key ? <Breakdown item={r} split={split} onSplit={setSplit} /> : null)}
        empty={filter === 'low' ? 'Nothing is low.' : withLink('No items yet.', 'Add raw materials and products in Master data', '/masters')} />
    </Screen>
  );
}
