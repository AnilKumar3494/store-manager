import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MOVE_LABELS } from '@oilstore/shared';
import { api } from '@/lib/api';
import { BadFieldContext, useBadField, useValues } from '@/lib/form';
import { InvoiceActions } from '@/lib/invoice';
import { SalesForm, saleBody, saleLines, saleValues, type SaleLine } from '@/lib/salesForm';
import { colors, font, styles } from '@/lib/theme';
import { Badge, Banner, Btn, Card, DataList, Screen, Txt, dateTime, errText, fmt, statusTone, type Col } from '@/lib/ui';

const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n, 3);
/** "13 Nov 2026" from YYYY-MM-DD. */
const day = (v: any) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '-');

const ledgerCols: Col[] = [
  { key: 'item_name', label: 'Item', flex: 2, primary: true, render: (r) => (
    <View>
      <Txt bold>{r.item_name ?? 'Item not in master data'}</Txt>
      <Txt muted size={font.xs}>{r.item_name ? 'Finished goods' : `Finished goods #${String(r.item_key).split(':')[1]}`}</Txt>
    </View>) },
  { key: 'move_type', label: 'Movement', flex: 2, render: (r) => <Txt>{MOVE_LABELS[r.move_type] ?? r.move_type}</Txt> },
  { key: 'entry_date', label: 'Stock date', render: (r) => <Txt>{day(r.entry_date)}</Txt> },
  { key: 'ts', label: 'Recorded', flex: 2, render: (r) => <Txt muted>{dateTime(r.ts)}</Txt> },
  { key: 'qty_delta', label: 'Quantity', align: 'right', render: (r) => <Txt bold color={r.qty_delta < 0 ? colors.danger : colors.ok}>{signed(r.qty_delta)} {r.unit ?? ''}</Txt> },
];

export default function SaleDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const { data, error: loadError } = useQuery({ queryKey: ['sales', 'one', id], queryFn: () => api(`/sales/${id}`) });
  const [v, set, setAll] = useValues(saleValues());
  const [lines, setLines] = useState<SaleLine[]>(saleLines());
  const [error, setError] = useState('');
  const bad = useBadField(); // the field a refused save names turns red (on its line, for an item)
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false); // changed since it was loaded or saved: the invoice still shows the saved sale
  const [short, setShort] = useState(''); // set when a save was refused because stock would go below zero
  useEffect(() => { if (data) { setAll(saleValues(data)); setLines(saleLines(data)); setDirty(false); } }, [data]);

  const save = useMutation({
    mutationFn: (override: boolean) => api(`/sales/${id}`, { method: 'PUT', body: { ...saleBody(v, lines), override } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['sales'] }); qc.invalidateQueries({ queryKey: ['stock'] }); setSaved(true); },
    onError: (e: any) => { if (e?.data?.code === 'INSUFFICIENT_STOCK') setShort(errText(e)); else { setError(errText(e)); bad.show(e); } },
  });
  const submit = (override: boolean) => { setError(''); bad.clear(); setShort(''); setSaved(false); save.mutate(override); };
  const touched = () => { setSaved(false); setDirty(true); };

  const back = <Btn label="Back" kind="ghost" onPress={() => router.navigate('/sales' as any)} />;
  if (loadError) return <Screen title="Sale" actions={back}><Banner tone="bad">{errText(loadError)}</Banner></Screen>;
  if (!data) return <Screen title="Sale" actions={back}><Txt muted>Loading…</Txt></Screen>;

  const ledger: any[] = data.ledger ?? [];
  return (
    <Screen title={`${data.invoice_no ?? `Sale #${data.id}`} · ${data.customer_name ?? 'No customer'}`}
      subtitle={`${day(data.day)} · entered ${dateTime(data.created_at)}`} actions={back}>
      <View style={styles.screenActions}>
        <Badge label={data.payment_status ?? 'Payment not set'} tone={statusTone(data.payment_status)} />
        <Badge label={data.posted ? 'Taken out of stock' : 'No stock moved'} tone={data.posted ? 'ok' : 'neutral'} />
        {data.payment_mode ? <Badge label={`Paid by ${data.payment_mode}`} tone="info" /> : null}
        {data.channel ? <Badge label={data.channel} tone="info" /> : null}
      </View>

      <Card style={styles.formCard}>
        <Txt bold>Invoice</Txt>
        <Txt muted>A PDF to send to the customer or print.{dirty ? ' Save your changes first: the invoice shows the sale as saved.' : ''}</Txt>
        <InvoiceActions id={data.id} invoiceNo={data.invoice_no} />
      </Card>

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

      <BadFieldContext.Provider value={bad.bad}>
        <Card style={styles.formCard}>
          <SalesForm values={v} saved={data} lines={lines}
            onChange={(k, x) => { touched(); bad.clear(k); set(k, x); }}
            onLines={(l) => { touched(); bad.clear(); setLines(l); }} />
          <View style={styles.screenActions}>
            <Btn label="Save changes" loading={save.isPending} onPress={() => submit(false)} />
          </View>
        </Card>
      </BadFieldContext.Provider>

      <Card style={styles.formCard}>
        <Txt bold>Stock Postings</Txt>
        <Txt muted>Every stock row this sale has written. Rows are never changed; a correction is a new row.</Txt>
      </Card>
      <DataList rows={ledger} cols={ledgerCols} empty="No stock moved. A sale takes stock out once a line has a product and a quantity." />
    </Screen>
  );
}
