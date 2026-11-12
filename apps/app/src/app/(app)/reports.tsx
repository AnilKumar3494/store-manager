import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Badge, DataList, DateRange, Screen, Txt, dateTime, fmt, statusTone } from '@/lib/ui';

export default function Reports() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { data } = useQuery({ queryKey: ['rep-ganuga', from, to], queryFn: () => api<any[]>(`/reports/ganuga?from=${from}&to=${to}`) });
  const { data: dmg } = useQuery({ queryKey: ['rep-damage'], queryFn: () => api<any[]>('/approvals?type=adjustment') });

  return (
    <Screen title="Reports" subtitle="Registers and consumption summaries">
      <Txt bold size={17}>Ganuga-wise consumption</Txt>
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      <DataList rows={data?.map((r, i) => ({ ...r, id: i }))} empty="No production in this period." cols={[
        { key: 'ganuga_name', label: 'Ganuga', primary: true, render: (r) => <Txt bold>{r.ganuga_name ?? 'Not set'}</Txt> },
        { key: 'employee_name', label: 'Employee' },
        { key: 'bull_name', label: 'Bull' },
        { key: 'batches', label: 'Batches', align: 'right' },
        { key: 'input_kg', label: 'Input (kg)', align: 'right', render: (r) => <Txt>{fmt(r.input_kg, 3)}</Txt> },
        { key: 'oil_litres', label: 'Oil (L)', align: 'right', render: (r) => <Txt>{fmt(r.oil_litres, 3)}</Txt> },
        { key: 'cake_kg', label: 'Cake (kg)', align: 'right', render: (r) => <Txt>{fmt(r.cake_kg, 3)}</Txt> },
        { key: 'wastage_kg', label: 'Wastage (kg)', align: 'right', render: (r) => <Txt>{fmt(r.wastage_kg, 3)}</Txt> },
      ]} />

      <Txt bold size={17}>Damaged stock & adjustment register</Txt>
      <DataList rows={dmg} empty="No damage or adjustments recorded." cols={[
        { key: 'created_at', label: 'Requested', primary: true, render: (r) => <Txt bold>{dateTime(r.created_at)}</Txt> },
        { key: 'item', label: 'Item', flex: 1.5, render: (r) => <Txt>{r.payload?.item_name ?? '-'}</Txt> },
        { key: 'qty', label: 'Quantity', align: 'right', render: (r) => <Txt>{fmt(r.payload?.qty, 3)} {r.payload?.unit ?? ''}</Txt> },
        { key: 'reason', label: 'Reason', flex: 1.5, render: (r) => <Txt>{r.payload?.reason ?? '-'}</Txt> },
        { key: 'requested_by_name', label: 'Requested by' },
        { key: 'status', label: 'Approval', render: (r) => <Badge label={r.status} tone={statusTone(r.status)} /> },
        { key: 'decided_by_name', label: 'Approved by' },
      ]} />
    </Screen>
  );
}
