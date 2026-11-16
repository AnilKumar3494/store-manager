import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MOVE_LABELS } from '@oilstore/shared';
import { api } from '@/lib/api';
import { useValues } from '@/lib/form';
import { ProductionForm, batchBody, productionValues } from '@/lib/productionForm';
import { colors, styles } from '@/lib/theme';
import { Badge, Banner, BatchStatus, Btn, Card, DataList, Screen, Txt, dateStr, dateTime, errText, fmt, type Col } from '@/lib/ui';

const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n, 3);

const ledgerCols: Col[] = [
  { key: 'item_name', label: 'Item', flex: 2, primary: true, render: (r) => <Txt bold>{r.item_name ?? r.item_key}</Txt> },
  { key: 'move_type', label: 'Movement', flex: 2, render: (r) => <Txt>{MOVE_LABELS[r.move_type] ?? r.move_type}</Txt> },
  { key: 'entry_date', label: 'Stock date', render: (r) => <Txt>{dateStr(r.entry_date)}</Txt> },
  { key: 'ts', label: 'Recorded', flex: 2, render: (r) => <Txt muted>{dateTime(r.ts)}</Txt> },
  { key: 'qty_delta', label: 'Quantity', align: 'right', render: (r) => <Txt bold color={r.qty_delta < 0 ? colors.danger : colors.ok}>{signed(r.qty_delta)} {r.unit ?? ''}</Txt> },
];

export default function ProductionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const { data, error: loadError } = useQuery({ queryKey: ['production', 'one', id], queryFn: () => api(`/production/${id}`) });
  const [v, set, setAll] = useValues(productionValues());
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (data) setAll(productionValues(data)); }, [data]);

  const [short, setShort] = useState(''); // set when a save was refused because stock would go below zero

  const save = useMutation({
    mutationFn: (override: boolean) => api(`/production/${id}`, { method: 'PUT', body: { ...batchBody(v, data), override } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['production'] }); qc.invalidateQueries({ queryKey: ['stock'] }); setSaved(true); },
    onError: (e: any) => (e?.data?.code === 'INSUFFICIENT_STOCK' ? setShort(errText(e)) : setError(errText(e))),
  });
  const submit = (override: boolean) => { setError(''); setShort(''); setSaved(false); save.mutate(override); };

  const back = <Btn label="Back" kind="ghost" onPress={() => router.navigate('/production' as any)} />;
  if (loadError) return <Screen title="Production batch" actions={back}><Banner tone="bad">{errText(loadError)}</Banner></Screen>;
  if (!data) return <Screen title="Production batch" actions={back}><Txt muted>Loading…</Txt></Screen>;

  const ledger: any[] = data.ledger ?? [];
  const posted = data.output_status === 'posted';

  return (
    <Screen title={`${data.batch_name ?? data.batch_no ?? `#${data.id}`} · ${data.ganuga_name ?? 'No ganuga'}`}
      subtitle={`${data.batch_no ?? `#${data.id}`} · entered ${dateTime(data.created_at)}`} actions={back}>
      <View style={styles.screenActions}>
        <BatchStatus status={data.status} />
        <Badge label={posted ? 'In stock' : 'Not in stock'} tone={posted ? 'ok' : 'neutral'} />
        <Badge label={data.lot_no ? `From ${data.lot_name ?? data.lot_no}` : 'No lot linked'} tone="neutral" />
      </View>

      {error ? <Banner tone="bad">{error}</Banner> : null}
      {saved && !error ? <Banner tone="ok">Saved.</Banner> : null}
      {short ? (
        <Banner tone="warn">
          <Txt bold color={colors.warn}>{short}. This change would take stock below zero.</Txt>
          <View style={styles.screenActions}>
            <Btn small kind="danger" label="Save anyway" loading={save.isPending} onPress={() => submit(true)} />
            <Btn small kind="ghost" label="Cancel" onPress={() => setShort('')} />
          </View>
        </Banner>
      ) : null}

      <Card style={styles.formCard}>
        <ProductionForm values={v} saved={data} onChange={(k, x) => { setSaved(false); set(k, x); }} />
        <View style={styles.screenActions}>
          <Btn label="Save changes" loading={save.isPending} onPress={() => submit(false)} />
        </View>
      </Card>

      <Card style={styles.formCard}>
        <Txt bold>Stock postings</Txt>
        <Txt muted>
          Every stock row this batch has written. Rows are never changed; a correction is a new row.
          Wastage and damage quantity are for the record and do not move stock.
        </Txt>
      </Card>
      <DataList rows={ledger} cols={ledgerCols} empty="No stock posted. A batch moves stock once it has a material with an input quantity, or a product with an output." />
    </Screen>
  );
}
