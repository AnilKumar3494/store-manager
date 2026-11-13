import React, { useState } from 'react';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { inwardNet } from '@oilstore/shared';
import { api } from '@/lib/api';
import { DateRange } from '@/lib/form';
import { Badge, Banner, Btn, DataList, Screen, Txt, dateStr, errText, fmt, money, statusTone, type Col } from '@/lib/ui';

const cols: Col[] = [
  { key: 'lot_no', label: 'Lot', flex: 2, min: 9, primary: true, render: (r) => <Txt bold>{r.lot_no ?? `#${r.id}`} · {r.material_name ?? 'No material'}</Txt> },
  { key: 'purchase_date', label: 'Date', min: 5.5, render: (r) => <Txt>{dateStr(r.purchase_date)}</Txt> },
  { key: 'invoice_no', label: 'Invoice', hideOnPhone: true },
  { key: 'supplier_name', label: 'Supplier', flex: 2, min: 7 },
  { key: 'grade', label: 'Grade', min: 3.5, hideOnPhone: true },
  { key: 'net', label: 'Net (kg)', min: 4.5, align: 'right', render: (r) => <Txt>{fmt(inwardNet(r), 3)}</Txt> },
  { key: 'total_value', label: 'Value', min: 5.5, align: 'right', render: (r) => <Txt>{money(r.total_value)}</Txt> },
  { key: 'quality_status', label: 'Quality', min: 5.5, render: (r) => (r.quality_status ? <Badge label={r.quality_status} tone={statusTone(r.quality_status)} /> : <Txt muted>-</Txt>) },
  { key: 'posted', label: 'Stock', min: 6.5, render: (r) => <Badge label={r.posted ? 'In stock' : 'Not in stock'} tone={r.posted ? 'ok' : 'neutral'} /> },
];

export default function InwardList() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { data, error } = useQuery({ queryKey: ['inward', from, to], queryFn: () => api<any[]>(`/inward?from=${from}&to=${to}`) });
  return (
    <Screen title="Inward" subtitle="Raw material purchases. Only Accepted entries add to stock."
      actions={<Btn label="+ New entry" onPress={() => router.navigate('/inward/new' as any)} />}>
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      <DataList rows={error ? [] : data} cols={cols} onPress={(r) => router.navigate(`/inward/${r.id}` as any)} empty="No inward entries yet." />
    </Screen>
  );
}
