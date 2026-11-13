import React, { useState } from 'react';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { colors } from '@/lib/theme';
import { Badge, Banner, Btn, Chips, DataList, Screen, Txt, errText, fmt, type Col } from '@/lib/ui';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'raw', label: 'Raw materials' },
  { value: 'fg', label: 'Finished goods' },
  { value: 'low', label: 'Low stock' },
];

const status = (r: any) => {
  if (r.balance < 0) return <Badge label="Below zero" tone="bad" />;
  if (r.low) return <Badge label="Low" tone="warn" />;
  if (r.min_stock != null) return <Badge label="OK" tone="ok" />;
  return <Txt muted>-</Txt>;
};

const cols: Col[] = [
  { key: 'name', label: 'Item', flex: 2, primary: true, render: (r) => <Txt bold>{r.name}{r.active === false ? ' (inactive)' : ''}</Txt> },
  { key: 'group', label: 'Type', render: (r) => <Txt muted>{r.group === 'raw' ? 'Raw material' : 'Finished goods'}</Txt> },
  { key: 'balance', label: 'Closing stock', align: 'right', render: (r) => (
    <Txt bold color={r.balance < 0 ? colors.danger : undefined}>{fmt(r.balance, 3)} {r.unit}</Txt>) },
  { key: 'min_stock', label: 'Minimum level', align: 'right', render: (r) => <Txt muted>{r.min_stock == null ? '-' : `${fmt(r.min_stock, 3)} ${r.unit}`}</Txt> },
  { key: 'low', label: 'Status', render: status },
];

export default function Stock() {
  const [filter, setFilter] = useState('all');
  const { data, error } = useQuery({ queryKey: ['stock'], queryFn: () => api<any[]>('/stock'), staleTime: 0 });
  const rows = data?.filter((r) => filter === 'all' || (filter === 'low' ? r.low || r.balance < 0 : r.group === filter));
  return (
    <Screen title="Stock" subtitle="Closing stock = the sum of every movement of the item. Tap an item for its history."
      actions={<Btn label="Damage / adjustment" onPress={() => router.navigate('/stock/adjust' as any)} />}>
      <Chips options={FILTERS} value={filter} onChange={setFilter} />
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      <DataList rows={error ? [] : rows} cols={cols}
        onPress={(r) => router.navigate(`/stock/ledger?item_key=${encodeURIComponent(r.item_key)}` as any)}
        empty={filter === 'low' ? 'Nothing is low.' : 'No items. Add raw materials and products in Master data.'} />
    </Screen>
  );
}
