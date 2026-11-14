import React, { useState } from 'react';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { yieldPct } from '@oilstore/shared';
import { api } from '@/lib/api';
import { DateRange } from '@/lib/form';
import { duration } from '@/lib/productionForm';
import { Badge, Banner, Btn, DataList, Screen, Txt, dateStr, errText, fmt, type Col } from '@/lib/ui';

const cols: Col[] = [
  { key: 'batch_no', label: 'Batch', flex: 2, min: 11, primary: true, render: (r) => <Txt bold>{r.batch_no ?? `#${r.id}`} · {r.ganuga_name ?? 'No ganuga'}</Txt> },
  { key: 'production_date', label: 'Date', min: 5.5, render: (r) => <Txt>{dateStr(r.production_date)}</Txt> },
  { key: 'material_name', label: 'Material', flex: 2, min: 6 },
  { key: 'lot_name', label: 'Lot', flex: 2, min: 8, hideOnPhone: true, render: (r) => <Txt>{r.lot_name ?? r.lot_no ?? '-'}</Txt> },
  { key: 'input_qty_kg', label: 'Input (kg)', min: 5, align: 'right', render: (r) => <Txt>{fmt(r.input_qty_kg, 3)}</Txt> },
  { key: 'oil_litres', label: 'Oil (L)', min: 4.5, align: 'right', render: (r) => <Txt>{fmt(r.oil_litres, 3)}</Txt> },
  { key: 'cake_kg', label: 'Cake (kg)', min: 5, align: 'right', render: (r) => <Txt>{fmt(r.cake_kg, 3)}</Txt> },
  { key: 'yield', label: 'Oil yield', min: 5, align: 'right', render: (r) => { const y = yieldPct(r.oil_litres, r.input_qty_kg); return <Txt>{y == null ? '-' : `${fmt(y)}%`}</Txt>; } },
  { key: 'total_minutes', label: 'Time', min: 5.5, hideOnPhone: true, render: (r) => <Txt>{duration(r.total_minutes)}</Txt> },
  { key: 'output_status', label: 'Stock', min: 6.5, render: (r) => <Badge label={r.output_status === 'posted' ? 'In stock' : 'Not in stock'} tone={r.output_status === 'posted' ? 'ok' : 'neutral'} /> },
];

export default function ProductionList() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { data, error } = useQuery({ queryKey: ['production', from, to], queryFn: () => api<any[]>(`/production?from=${from}&to=${to}`) });
  return (
    <Screen title="Production" subtitle="Ganuga batches. Input leaves raw stock; oil and oil cake enter finished goods."
      actions={<Btn label="+ New batch" onPress={() => router.navigate('/production/new' as any)} />}>
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      <DataList rows={error ? [] : data} cols={cols} onPress={(r) => router.navigate(`/production/${r.id}` as any)} empty="No production batches yet." />
    </Screen>
  );
}
