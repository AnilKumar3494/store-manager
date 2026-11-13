import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MOVE_LABELS } from '@oilstore/shared';
import { api } from '@/lib/api';
import { useValues } from '@/lib/form';
import { InwardForm, inwardValues } from '@/lib/inwardForm';
import { colors, styles } from '@/lib/theme';
import { Badge, Banner, Btn, Card, DataList, Screen, Txt, dateStr, dateTime, errText, fmt, statusTone, type Col } from '@/lib/ui';

const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n, 3);

const ledgerCols: Col[] = [
  { key: 'move_type', label: 'Movement', flex: 2, primary: true, render: (r) => <Txt bold>{MOVE_LABELS[r.move_type] ?? r.move_type}</Txt> },
  { key: 'entry_date', label: 'Stock date', render: (r) => <Txt>{dateStr(r.entry_date)}</Txt> },
  { key: 'ts', label: 'Recorded', flex: 2, render: (r) => <Txt muted>{dateTime(r.ts)}</Txt> },
  { key: 'qty_delta', label: 'Kg', align: 'right', render: (r) => <Txt bold color={r.qty_delta < 0 ? colors.danger : colors.ok}>{signed(r.qty_delta)}</Txt> },
];

export default function InwardDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const { data, error: loadError } = useQuery({ queryKey: ['inward', 'one', id], queryFn: () => api(`/inward/${id}`) });
  const [v, set, setAll] = useValues(inwardValues());
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (data) setAll(inwardValues(data)); }, [data]);

  const [short, setShort] = useState(''); // set when a save was refused because stock would go below zero

  const save = useMutation({
    mutationFn: (override: boolean) => api(`/inward/${id}`, { method: 'PUT', body: { ...v, override } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['inward'] }); setSaved(true); },
    onError: (e: any) => (e?.data?.code === 'INSUFFICIENT_STOCK' ? setShort(errText(e)) : setError(errText(e))),
  });
  const submit = (override: boolean) => { setError(''); setShort(''); setSaved(false); save.mutate(override); };

  const back = <Btn label="Back" kind="ghost" onPress={() => router.navigate('/inward' as any)} />;
  if (loadError) return <Screen title="Inward entry" actions={back}><Banner tone="bad">{errText(loadError)}</Banner></Screen>;
  if (!data) return <Screen title="Inward entry" actions={back}><Txt muted>Loading…</Txt></Screen>;

  const ledger: any[] = data.ledger ?? [];
  const inStock = ledger.reduce((sum, r) => sum + Number(r.qty_delta), 0);

  return (
    <Screen title={`${data.lot_no ?? `#${data.id}`} · ${data.material_name ?? 'No material'}`}
      subtitle={`Purchased ${dateStr(data.purchase_date)} · entered ${dateTime(data.created_at)}`} actions={back}>
      <View style={styles.screenActions}>
        <Badge label={data.quality_status ?? 'No quality status'} tone={statusTone(data.quality_status)} />
        <Badge label={data.posted ? 'In stock' : 'Not in stock'} tone={data.posted ? 'ok' : 'neutral'} />
      </View>

      {error ? <Banner tone="bad">{error}</Banner> : null}
      {saved && !error ? <Banner tone="ok">Saved.</Banner> : null}
      {short ? (
        <Banner tone="warn">
          <Txt bold color={colors.warn}>{short}. Some of this stock has already been used, so this change would take stock below zero.</Txt>
          <View style={styles.screenActions}>
            <Btn small kind="danger" label="Save anyway" loading={save.isPending} onPress={() => submit(true)} />
            <Btn small kind="ghost" label="Cancel" onPress={() => setShort('')} />
          </View>
        </Banner>
      ) : null}

      <Card style={styles.formCard}>
        <Txt bold>Entry details</Txt>
        <InwardForm values={v} onChange={(k, x) => { setSaved(false); set(k, x); }} />
        <View style={styles.screenActions}>
          <Btn label="Save changes" loading={save.isPending} onPress={() => submit(false)} />
        </View>
      </Card>

      <Card style={styles.formCard}>
        <Txt bold>Stock postings</Txt>
        <Txt muted>
          Every stock row this entry has written. Rows are never changed; a correction is a new row.
          In stock from this entry now: {fmt(inStock, 3)} kg.
        </Txt>
      </Card>
      <DataList rows={ledger} cols={ledgerCols} empty="No stock posted. An entry adds stock once its quality status is Accepted." />
    </Screen>
  );
}
