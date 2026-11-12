import React from 'react';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Btn, Card, Col, DataList, Screen, Txt, fmt } from '@/lib/ui';

const cols: Col[] = [
  { key: 'name', label: 'Item', flex: 2, primary: true, render: (r) => <Txt bold>{r.name}</Txt> },
  { key: 'balance', label: 'Closing stock', align: 'right', render: (r) => <Txt bold>{fmt(r.balance, 3)} {r.unit}</Txt> },
  { key: 'min_stock', label: 'Reorder level', align: 'right', render: (r) => <Txt muted>{r.min_stock == null ? '-' : `${fmt(r.min_stock)} ${r.unit}`}</Txt> },
  { key: 'low', label: 'Alert', render: (r) => (r.low ? <Badge label="Low" tone="bad" /> : <Badge label="OK" tone="ok" />) },
];

export default function Stock() {
  const { can } = useAuth();
  const { data } = useQuery({ queryKey: ['stock'], queryFn: () => api<any[]>('/stock') });
  const open = (r: any) => router.navigate({ pathname: '/stock/ledger', params: { item_key: r.item_key, name: r.name } } as any);
  return (
    <Screen title="Stock" subtitle="Closing stock is always calculated from the ledger"
      actions={can('adjust.request') ? <Btn label="Damage / adjustment" kind="accent" small onPress={() => router.navigate('/stock/adjust' as any)} /> : undefined}>
      <Card style={{ gap: 12 }}>
        <Txt bold size={17}>Raw materials</Txt>
        <DataList rows={data?.filter((i) => i.kind === 'material')} cols={cols} onPress={open} />
      </Card>
      <Card style={{ gap: 12 }}>
        <Txt bold size={17}>Finished goods</Txt>
        <DataList rows={data?.filter((i) => i.kind === 'product')} cols={cols} onPress={open} />
      </Card>
    </Screen>
  );
}
