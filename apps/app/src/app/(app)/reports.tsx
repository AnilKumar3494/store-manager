import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { DateRange } from '@/lib/form';
import { duration } from '@/lib/productionForm';
import { styles } from '@/lib/theme';
import { Banner, Chips, DataList, Screen, Stat, Txt, dateStr, errText, fmt, type Col } from '@/lib/ui';

const VIEWS = [
  { value: 'issues', label: 'Issue register' },
  { value: 'ganuga', label: 'Ganuga-wise' },
  { value: 'output', label: 'Oil & cake production' },
  { value: 'wastage', label: 'Wastage & damage' },
];

const pct = (v: any) => (v == null ? '-' : `${fmt(v)}%`);
/** A name from master data, or "Not set" when the batch has none. */
const named = (key: string) => (r: any) => (r[key] ? <Txt>{r[key]}</Txt> : <Txt muted>Not set</Txt>);
const qty = (key: string) => (r: any) => <Txt>{fmt(r[key], 3)}</Txt>;

const batch: Col = { key: 'batch_no', label: 'Batch', min: 9, primary: true, render: (r) => <Txt bold>{r.batch_no ?? `#${r.id}`}</Txt> };
const day: Col = { key: 'day', label: 'Date', min: 5.5, render: (r) => <Txt>{dateStr(r.day)}</Txt> };
const ganuga: Col = { key: 'ganuga_name', label: 'Ganuga', min: 6, render: named('ganuga_name') };

const COLS: Record<string, Col[]> = {
  issues: [
    batch, day, ganuga,
    { key: 'employee_name', label: 'Employee', min: 6, render: named('employee_name') },
    { key: 'bull_name', label: 'Bull', min: 5, render: named('bull_name') },
    { key: 'material_name', label: 'Material', min: 7, render: named('material_name') },
    { key: 'grade', label: 'Grade', min: 3.5 },
    { key: 'lot_name', label: 'Lot', min: 8, render: (r) => <Txt>{r.lot_name ?? r.lot_no ?? '-'}</Txt> },
    { key: 'input_qty_kg', label: 'Input (kg)', min: 5, align: 'right', render: qty('input_qty_kg') },
    { key: 'input_moisture', label: 'Moisture %', min: 5.5, align: 'right', render: (r) => <Txt>{fmt(r.input_moisture)}</Txt> },
  ],
  ganuga: [
    { key: 'ganuga_name', label: 'Ganuga', min: 7, primary: true, render: (r) => <Txt bold>{r.ganuga_name ?? 'Not set'}</Txt> },
    { key: 'employee_name', label: 'Employee', min: 6, render: named('employee_name') },
    { key: 'bull_name', label: 'Bull', min: 5, render: named('bull_name') },
    { key: 'batches', label: 'Batches', min: 4.5, align: 'right' },
    { key: 'input_kg', label: 'Input (kg)', min: 5, align: 'right', render: qty('input_kg') },
    { key: 'oil_litres', label: 'Oil (L)', min: 4.5, align: 'right', render: qty('oil_litres') },
    { key: 'cake_kg', label: 'Cake (kg)', min: 5, align: 'right', render: qty('cake_kg') },
    { key: 'wastage_kg', label: 'Wastage (kg)', min: 6, align: 'right', render: qty('wastage_kg') },
    { key: 'total_minutes', label: 'Hours run', min: 6, align: 'right', render: (r) => <Txt>{duration(r.total_minutes)}</Txt> },
    { key: 'yield_pct', label: 'Oil yield', min: 5, align: 'right', render: (r) => <Txt>{pct(r.yield_pct)}</Txt> },
  ],
  output: [
    batch, day, ganuga,
    { key: 'oil_product_name', label: 'Oil product', flex: 2, min: 8, render: named('oil_product_name') },
    { key: 'oil_litres', label: 'Oil (L)', min: 4.5, align: 'right', render: qty('oil_litres') },
    { key: 'cake_product_name', label: 'Cake product', flex: 2, min: 8, render: named('cake_product_name') },
    { key: 'cake_kg', label: 'Cake (kg)', min: 5, align: 'right', render: qty('cake_kg') },
    { key: 'yield_pct', label: 'Oil yield', min: 5, align: 'right', render: (r) => <Txt>{pct(r.yield_pct)}</Txt> },
  ],
  wastage: [
    batch, day, ganuga,
    { key: 'material_name', label: 'Material', min: 7, render: named('material_name') },
    { key: 'wastage_kg', label: 'Wastage (kg)', min: 6, align: 'right', render: qty('wastage_kg') },
    { key: 'damage_qty', label: 'Damage qty', min: 6, align: 'right', render: qty('damage_qty') },
    { key: 'damage_reason', label: 'Damage reason', flex: 2, min: 9 },
  ],
};

/** The totals tiles of one view. */
function Totals({ view, t }: { view: string; t: any }) {
  return (
    <View style={styles.statRow}>
      <Stat label="Batches" value={fmt(t.batches, 0)} />
      {view === 'issues' || view === 'ganuga' ? <Stat label="Input" value={fmt(t.input_kg, 3)} unit="kg" /> : null}
      {view === 'ganuga' || view === 'output' ? <Stat label="Oil" value={fmt(t.oil_litres, 3)} unit="L" /> : null}
      {view === 'ganuga' || view === 'output' ? <Stat label="Oil cake" value={fmt(t.cake_kg, 3)} unit="kg" /> : null}
      {view === 'ganuga' || view === 'wastage' ? <Stat label="Wastage" value={fmt(t.wastage_kg, 3)} unit="kg" /> : null}
      {view === 'wastage' ? <Stat label="Damage quantity" value={fmt(t.damage_qty, 3)} /> : null}
      {view === 'ganuga' ? <Stat label="Hours run" value={fmt((t.total_minutes ?? 0) / 60, 1)} unit="h" /> : null}
      {view === 'ganuga' || view === 'output' ? <Stat label="Oil yield" value={pct(t.yield_pct)} /> : null}
    </View>
  );
}

export default function Reports() {
  const [view, setView] = useState('issues');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { data, error } = useQuery({
    queryKey: ['reports', view, from, to],
    queryFn: () => api<{ rows: any[]; totals: any }>(`/reports/${view}?from=${from}&to=${to}`),
    staleTime: 0,
  });
  return (
    <Screen title="Reports" subtitle="Production registers, from the batches entered. Leave the dates empty to see everything.">
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      <Chips options={VIEWS} value={view} onChange={setView} />
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      {data && !error ? <Totals view={view} t={data.totals} /> : null}
      <DataList rows={error ? [] : data?.rows} cols={COLS[view]}
        onPress={view === 'ganuga' ? undefined : (r) => router.navigate(`/production/${r.id}` as any)}
        empty={view === 'wastage' ? 'No wastage or damage in this period.' : 'No batches in this period.'} />
    </Screen>
  );
}
