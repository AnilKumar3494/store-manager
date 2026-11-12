import React, { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { MOVE_LABELS } from '@oilstore/shared';
import { api } from '@/lib/api';
import { colors } from '@/lib/theme';
import { Col, DataList, DateRange, Screen, Txt, dateStr, dateTime, fmt } from '@/lib/ui';

const cols: Col[] = [
  { key: 'entry_date', label: 'Date', primary: true, render: (r) => <Txt bold>{dateStr(r.entry_date)}</Txt> },
  { key: 'move_type', label: 'Movement', flex: 1.5, render: (r) => <Txt>{MOVE_LABELS[r.move_type] ?? r.move_type}</Txt> },
  { key: 'qty_delta', label: 'Quantity', align: 'right', render: (r) => (
    <Txt bold color={r.qty_delta < 0 ? colors.danger : colors.ok}>{r.qty_delta > 0 ? '+' : ''}{fmt(r.qty_delta, 3)}</Txt>) },
  { key: 'note', label: 'Reference / note', flex: 1.5 },
  { key: 'user_name', label: 'By' },
  { key: 'ts', label: 'Recorded', hideOnPhone: true, render: (r) => <Txt muted size={13}>{dateTime(r.ts)}</Txt> },
];

export default function Ledger() {
  const { item_key, name } = useLocalSearchParams<{ item_key: string; name: string }>();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { data } = useQuery({
    queryKey: ['ledger', item_key, from, to],
    queryFn: () => api<any[]>(`/stock/ledger?item_key=${encodeURIComponent(item_key)}&from=${from}&to=${to}`),
  });
  return (
    <Screen title={name ?? 'Stock ledger'} subtitle="Every stock movement, newest first. Entries cannot be edited or deleted.">
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      <DataList rows={data} cols={cols} empty="No movements yet." />
    </Screen>
  );
}
