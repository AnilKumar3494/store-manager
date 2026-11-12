import React, { useState } from 'react';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Btn, Col, DataList, DateRange, Screen, Txt, dateStr, fmt, statusTone } from '@/lib/ui';

const outputLabel: Record<string, string> = { none: 'No output yet', pending: 'Awaiting approval', posted: 'Posted', rejected: 'Rejected' };

const cols: Col[] = [
  { key: 'batch_no', label: 'Batch', primary: true, render: (r) => <Txt bold>{r.batch_no}</Txt> },
  { key: 'production_date', label: 'Date', render: (r) => <Txt>{dateStr(r.production_date)}</Txt> },
  { key: 'ganuga_name', label: 'Ganuga' },
  { key: 'employee_name', label: 'Employee', hideOnPhone: true },
  { key: 'bull_name', label: 'Bull', hideOnPhone: true },
  { key: 'material_name', label: 'Material' },
  { key: 'input_qty_kg', label: 'Input (kg)', align: 'right', render: (r) => <Txt>{fmt(r.input_qty_kg, 3)}</Txt> },
  { key: 'oil_litres', label: 'Oil (L)', align: 'right', render: (r) => <Txt>{fmt(r.oil_litres, 3)}</Txt> },
  { key: 'cake_kg', label: 'Cake (kg)', align: 'right', render: (r) => <Txt>{fmt(r.cake_kg, 3)}</Txt> },
  { key: 'output_status', label: 'Output', render: (r) => <Badge label={outputLabel[r.output_status] ?? r.output_status} tone={r.output_status === 'none' ? 'neutral' : statusTone(r.output_status)} /> },
];

export default function ProductionList() {
  const { can } = useAuth();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { data } = useQuery({ queryKey: ['batches', from, to], queryFn: () => api<any[]>(`/batches?from=${from}&to=${to}`) });
  return (
    <Screen title="Ganuga & production" subtitle="Material issued to each Ganuga, and the oil and cake it produced"
      actions={can('issue.create') ? <Btn label="+ Issue to Ganuga" onPress={() => router.navigate('/production/new' as any)} /> : undefined}>
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      <DataList rows={data} cols={cols} onPress={(r) => router.navigate(`/production/${r.id}` as any)} empty="No batches yet." />
    </Screen>
  );
}
