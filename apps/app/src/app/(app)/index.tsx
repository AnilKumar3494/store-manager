import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { space } from '@/lib/theme';
import { Banner, Btn, Card, Col, DataList, Stat, Txt, fmt } from '@/lib/ui';
import { Screen } from '@/lib/ui';

const stockCols: Col[] = [
  { key: 'name', label: 'Item', flex: 2, primary: true, render: (r) => <Txt bold>{r.name}</Txt> },
  { key: 'balance', label: 'In stock', align: 'right', render: (r) => <Txt bold color={r.low ? '#B3261E' : undefined}>{fmt(r.balance, 3)} {r.unit}</Txt> },
  { key: 'min_stock', label: 'Reorder level', align: 'right', render: (r) => <Txt muted>{r.min_stock == null ? '-' : `${fmt(r.min_stock)} ${r.unit}`}</Txt> },
];

export default function Dashboard() {
  const { user, can, isAdmin } = useAuth();
  const { data, error, refetch, isFetching } = useQuery({ queryKey: ['dashboard'], queryFn: () => api('/dashboard'), refetchInterval: 60_000 });
  const t = data?.today;
  const openStock = (r: any) => router.navigate({ pathname: '/stock/ledger', params: { item_key: r.item_key, name: r.name } } as any);

  return (
    <Screen title={`Hello, ${user?.name?.split(' ')[0] ?? user?.username}`} subtitle="Today at the unit"
      actions={<Btn label={isFetching ? 'Refreshing…' : 'Refresh'} kind="ghost" small onPress={() => refetch()} />}>
      {error ? <Banner tone="bad">{(error as Error).message}</Banner> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        {can('inward.create') ? <Btn label="+ Inward entry" onPress={() => router.navigate('/inward/new' as any)} /> : null}
        {can('issue.create') ? <Btn label="+ Issue to Ganuga" onPress={() => router.navigate('/production/new' as any)} /> : null}
        {can('dispatch.create') ? <Btn label="+ Dispatch" onPress={() => router.navigate('/dispatch/new' as any)} /> : null}
        <Btn label="Daily closing" kind="ghost" onPress={() => router.navigate('/closing' as any)} />
      </View>

      {t ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          <Stat label="Received today" value={fmt(t.inward_kg, 1)} unit="kg" onPress={() => router.navigate('/inward' as any)} />
          <Stat label="Issued to Ganugas" value={fmt(t.issued_kg, 1)} unit="kg" onPress={() => router.navigate('/production' as any)} />
          <Stat label="Oil produced" value={fmt(t.oil_litres, 1)} unit="L" />
          <Stat label="Oil cake produced" value={fmt(t.cake_kg, 1)} unit="kg" />
          <Stat label="Dispatches" value={t.dispatch_count} onPress={() => router.navigate('/dispatch' as any)} />
          <Stat label={isAdmin ? 'Waiting for approval' : 'My pending requests'} value={t.pending_approvals}
            tone={t.pending_approvals > 0 ? 'warn' : undefined} onPress={() => router.navigate('/approvals' as any)} />
        </View>
      ) : null}

      {data?.low?.length ? (
        <Banner tone="warn">
          <Txt bold color="#B26A00">Low stock alerts</Txt>
          {data.low.map((i: any) => (
            <Txt key={i.item_key} color="#B26A00">{i.name}: {fmt(i.balance, 3)} {i.unit} (reorder at {fmt(i.min_stock)})</Txt>
          ))}
        </Banner>
      ) : null}

      <Card style={{ gap: space.md }}>
        <Txt bold size={17}>Raw material stock</Txt>
        <DataList rows={data?.raw} cols={stockCols} onPress={openStock} empty="No raw materials yet. Add them under Master data." />
      </Card>
      <Card style={{ gap: space.md }}>
        <Txt bold size={17}>Finished goods stock</Txt>
        <DataList rows={data?.finished} cols={stockCols} onPress={openStock} empty="No products yet. Add them under Master data." />
      </Card>
    </Screen>
  );
}
