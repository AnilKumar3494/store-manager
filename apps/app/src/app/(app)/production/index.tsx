import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { BATCH_STATUSES, qualityHeld, yieldPct } from '@oilstore/shared';
import { api } from '@/lib/api';
import { MoreRows, usePaged } from '@/lib/paging';
import { ExportActions } from '@/lib/exports';
import { DraftLinks } from '@/lib/drafts';
import { DateRange } from '@/lib/form';
import { duration } from '@/lib/productionForm';
import { QualityBadge } from '@/lib/fgLots';
import { colors, styles } from '@/lib/theme';
import { Badge, Banner, BatchName, BatchStatus, Btn, Card, Chips, DataList, KV, Screen, Stat, Txt, errText, fmt, titleCase, today, type Col } from '@/lib/ui';

const pct = (v: any) => (v == null ? '-' : `${fmt(v)}%`);
const batches = (n: number) => `${n} ${n === 1 ? 'batch' : 'batches'}`;
/** A picked name, or a prompt in the caution colour when nothing is picked yet. */
const picked = (key: string, prompt: string) => (r: any) => (r[key] ? <Txt>{r[key]}</Txt> : <Txt color={colors.warn}>{prompt}</Txt>);

const cols: Col[] = [
  // the name carries the day, so there is no separate date column
  { key: 'batch_name', label: 'Batch', flex: 2, min: 10, primary: true, render: (r) => <BatchName r={r} /> },
  // a batch on hold or rejected says so next to where it stands
  { key: 'status', label: 'Status', min: 5, render: (r) => (qualityHeld(r.quality_status)
    ? <View style={styles.badgeRow}><BatchStatus status={r.status} /><QualityBadge status={r.quality_status} /></View>
    : <BatchStatus status={r.status} />) },
  { key: 'ganuga_name', label: 'Ganuga', min: 7, render: picked('ganuga_name', 'Choose Ganuga') },
  { key: 'material_name', label: 'Material', flex: 2, min: 8, render: picked('material_name', 'Choose material') },
  { key: 'lot_name', label: 'Lot', flex: 2, min: 8, hideOnPhone: true, render: (r) => <Txt>{r.lot_name ?? r.lot_no ?? '-'}</Txt> },
  { key: 'input_qty_kg', label: 'Input (kg)', min: 5, align: 'right', render: (r) => <Txt>{fmt(r.input_qty_kg, 3)}</Txt> },
  { key: 'oil_litres', label: 'Oil (L)', min: 4.5, align: 'right', render: (r) => <Txt>{fmt(r.oil_litres, 3)}</Txt> },
  { key: 'cake_kg', label: 'Cake (kg)', min: 5, align: 'right', render: (r) => <Txt>{fmt(r.cake_kg, 3)}</Txt> },
  { key: 'yield', label: 'Oil yield', min: 5, align: 'right', render: (r) => <Txt>{pct(yieldPct(r.oil_litres, r.input_qty_kg))}</Txt> },
  { key: 'total_minutes', label: 'Time', min: 5.5, hideOnPhone: true, render: (r) => <Txt>{duration(r.total_minutes)}</Txt> },
  { key: 'output_status', label: 'Stock', min: 6.5, render: (r) => <Badge label={r.output_status === 'posted' ? 'In stock' : 'Not in stock'} tone={r.output_status === 'posted' ? 'ok' : 'neutral'} /> },
];

/** Totals of the batches under the picked chip, then the oil made per oil product. Shown under the list. */
function Summary({ s, title }: { s: any; title: string }) {
  const t = s.totals;
  return (
    <>
      <Txt bold style={styles.sectionTitle}>{titleCase(title)}</Txt>
      <View style={styles.statRow}>
        <Stat label="Batches" value={fmt(t.batches, 0)} />
        <Stat label="Input" value={fmt(t.input_kg, 3)} unit="kg" />
        <Stat label="Oil" value={fmt(t.oil_litres, 3)} unit="L" />
        <Stat label="Oil cake" value={fmt(t.cake_kg, 3)} unit="kg" />
        <Stat label="Wastage" value={fmt(t.wastage_kg, 3)} unit="kg" />
        <Stat label="Hours run" value={t.total_minutes == null ? '-' : fmt(t.total_minutes / 60, 1)} unit="h" />
        <Stat label="Oil yield" value={pct(t.yield_pct)} />
      </View>
      {s.oils.length ? (
        <Card>
          <Txt bold>Oil by Type</Txt>
          {s.oils.map((o: any) => (
            <KV key={String(o.oil_product_id)} label={o.oil_product_name ?? (o.oil_product_id == null ? 'No oil product' : `Unknown product #${o.oil_product_id}`)}
              value={`${fmt(o.oil_litres, 3)} L · ${batches(o.batches)} · yield ${pct(o.yield_pct)}`} />
          ))}
        </Card>
      ) : null}
    </>
  );
}

export default function ProductionList() {
  // opens with no dates (every day), so the chip counts show every batch straight away; pick dates to narrow
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // opens on Open batches (of every day); All shows every batch of every day, until dates are picked again
  const [status, setStatus] = useState('open'); // where the batch stands: open | closed | draft, or 'all'
  const pick = (s: string) => { setStatus(s); if (s === 'all') { setFrom(''); setTo(''); } };
  const query = `from=${from}&to=${to}&status=${status}`;
  const list = usePaged(['production', 'list', from, to, status], `/production?${query}`); // 50 at a time
  const { rows: data, error } = list;
  const { data: summary } = useQuery({ queryKey: ['production', 'summary', from, to, status], queryFn: () => api(`/production/summary?${query}`) });
  // each chip says how many batches it holds
  const chips = [...BATCH_STATUSES, { value: 'all', label: 'All' }]
    .map((o) => ({ ...o, label: summary?.counts ? `${o.label} (${summary.counts[o.value] ?? 0})` : o.label }));
  const name = BATCH_STATUSES.find((s) => s.value === status)?.label.toLowerCase();
  // the days in words, for the totals title and the empty list; Open batches show whatever the dates
  const days = status === 'open' || (!from && !to) ? '' : from === to ? (from === today() ? ' today' : ' on this day') : ' in these dates';
  return (
    <Screen title="Production" subtitle="Ganuga batches. Input leaves raw stock; oil and oil cake enter finished goods."
      actions={<Btn label="+ New batch" onPress={() => router.navigate('/production/new' as any)} />}>
      <DraftLinks prefixes={['batch:']} />
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      <Chips options={chips} value={status} onChange={pick} />
      <ExportActions name="production" params={{ from, to, status }} />
      {status === 'open' ? <Txt muted>Open batches of every day are shown, whatever the dates above.</Txt> : null}
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      <DataList rows={error ? [] : data} cols={cols} onPress={(r) => router.navigate(`/production/${r.id}` as any)} empty={name || days ? `No ${name ? `${name} ` : ''}batches${days}.` : 'No production batches yet.'} />
      {!error && data ? <MoreRows shown={data.length} total={list.total} more={list.more} loading={list.loading} onMore={list.loadMore} /> : null}
      {!error && summary?.totals?.batches ? <Summary s={summary} title={`Totals of ${name ?? 'all'} batches${days}`} /> : null}
    </Screen>
  );
}
