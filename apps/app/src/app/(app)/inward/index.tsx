import React, { useState } from 'react';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Btn, Col, DataList, DateRange, Screen, Txt, dateStr, fmt, statusTone } from '@/lib/ui';

const cols: Col[] = [
  { key: 'lot_no', label: 'Lot', primary: true, render: (r) => <Txt bold>{r.lot_no} · {r.material_name ?? 'Material not set'}</Txt> },
  { key: 'purchase_date', label: 'Date', render: (r) => <Txt>{dateStr(r.purchase_date)}</Txt> },
  { key: 'invoice_no', label: 'Invoice' },
  { key: 'supplier_name', label: 'Supplier' },
  { key: 'grade', label: 'Grade', hideOnPhone: true },
  { key: 'net_kg', label: 'Net (kg)', align: 'right', render: (r) => <Txt>{fmt(r.net_kg ?? r.qty_kg, 3)}</Txt> },
  { key: 'quality_status', label: 'Quality', render: (r) => (r.quality_status ? <Badge label={r.quality_status} tone={statusTone(r.quality_status)} /> : <Txt muted>-</Txt>) },
  { key: 'posted', label: 'In stock', render: (r) => <Badge label={r.posted ? 'Added' : 'Not yet'} tone={r.posted ? 'ok' : 'neutral'} /> },
];

export default function InwardList() {
  const { can } = useAuth();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { data } = useQuery({ queryKey: ['inward', from, to], queryFn: () => api<any[]>(`/inward?from=${from}&to=${to}`) });
  return (
    <Screen title="Raw material inward" subtitle="Purchase receipts and the inward register"
      actions={can('inward.create') ? <Btn label="+ New inward" onPress={() => router.navigate('/inward/new' as any)} /> : undefined}>
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      <DataList rows={data} cols={cols} onPress={(r) => router.navigate(`/inward/${r.id}` as any)} empty="No inward entries yet." />
    </Screen>
  );
}
