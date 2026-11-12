import React, { useState } from 'react';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Btn, Col, DataList, DateRange, Screen, Txt, dateStr, fmt, money, statusTone } from '@/lib/ui';

const cols: Col[] = [
  { key: 'invoice_no', label: 'Invoice', primary: true, render: (r) => <Txt bold>{r.invoice_no ?? `Sale #${r.id}`} · {r.customer_name ?? 'Customer not set'}</Txt> },
  { key: 'sales_date', label: 'Date', render: (r) => <Txt>{dateStr(r.sales_date)}</Txt> },
  { key: 'product_name', label: 'Product' },
  { key: 'channel', label: 'Channel', hideOnPhone: true },
  { key: 'packaging_size', label: 'Pack', hideOnPhone: true },
  { key: 'qty', label: 'Quantity', align: 'right', render: (r) => <Txt>{fmt(r.qty, 3)}</Txt> },
  { key: 'total_value', label: 'Invoice value', align: 'right', render: (r) => <Txt>{money(r.total_value)}</Txt> },
  { key: 'payment_status', label: 'Payment', render: (r) => (r.payment_status ? <Badge label={r.payment_status} tone={statusTone(r.payment_status)} /> : <Txt muted>-</Txt>) },
];

export default function DispatchList() {
  const { can } = useAuth();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { data } = useQuery({ queryKey: ['dispatches', from, to], queryFn: () => api<any[]>(`/dispatches?from=${from}&to=${to}`) });
  return (
    <Screen title="Sales & dispatch" subtitle="Finished goods issued or sold"
      actions={can('dispatch.create') ? <Btn label="+ New dispatch" onPress={() => router.navigate('/dispatch/new' as any)} /> : undefined}>
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      <DataList rows={data} cols={cols} empty="No dispatches yet." />
    </Screen>
  );
}
