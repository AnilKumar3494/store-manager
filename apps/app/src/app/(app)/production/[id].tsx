import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MOVE_LABELS } from '@oilstore/shared';
import { api } from '@/lib/api';
import { SaveAnyway } from '@/lib/auth';
import { DraftBanner, hasDraft, useDraft } from '@/lib/drafts';
import { BadFieldContext, useBadField, useValues } from '@/lib/form';
import { ProductionForm, batchBody, productionValues } from '@/lib/productionForm';
import { BatchTrace, QualityBadge } from '@/lib/fgLots';
import { colors, font, styles } from '@/lib/theme';
import { Badge, Banner, BatchStatus, Btn, Card, DataList, KV, Screen, Txt, dateTime, errText, fmt, money, withLink, type Col, savedBy } from '@/lib/ui';
import { History } from '@/lib/activity';

const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n, 3);

/** "13 Nov 2026" from YYYY-MM-DD. */
const day = (v: any) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '-');

/** The item by name, with what kind it is small and grey under it. An item missing from master data says so. */
function ItemName({ r }: { r: any }) {
  const kind = String(r.item_key).startsWith('raw:') ? 'Raw Material' : 'Finished Goods';
  return (
    <View>
      <Txt bold>{r.item_name ?? 'Item Not in Master Data'}</Txt>
      <Txt muted size={font.xs}>{r.item_name ? kind : `${kind} #${String(r.item_key).split(':')[1]}`}</Txt>
    </View>
  );
}

/** The money of one batch: output value, seed cost and margin, or why one cannot be worked out. */
function BatchValue({ b }: { b: any }) {
  if (!('output_value' in b)) return null; // a manager is sent no money (dev-logins)
  const has = (v: any) => v != null && Number(v) !== 0;
  const hasOut = has(b.oil_litres) || has(b.cake_kg);
  const missing = [has(b.oil_litres) && b.oil_price == null && 'oil', has(b.cake_kg) && b.cake_price == null && 'oil cake'].filter(Boolean);
  const out = !hasOut ? '-' : !missing.length ? money(b.output_value)
    : Number(b.output_value) ? `${money(b.output_value)} (${missing.join(' and ')}: no price set)` : 'No price set';
  // oil and oil cake apart: "450 L x ₹143 = ₹64,350"
  const part = (qty: any, price: any, unit: string) => (!has(qty) ? '-' : price == null ? 'No price set'
    : `${fmt(qty, 3)} ${unit} x ${money(price)} = ${money(Math.round(Number(qty) * Number(price) * 100) / 100)}`);
  const seed = !has(b.input_qty_kg) ? '-' : b.uncosted ? (b.lot_id == null ? 'No source lot' : 'The lot has no rate') : money(b.seed_cost);
  const margin = hasOut && !b.unpriced && has(b.input_qty_kg) && !b.uncosted ? money(Number(b.output_value) - Number(b.seed_cost)) : '-';
  return (
    <Card style={styles.formCard}>
      <Txt bold>Value</Txt>
      <KV label="Oil value" value={part(b.oil_litres, b.oil_price, 'L')} />
      <KV label="Oil cake value" value={part(b.cake_kg, b.cake_price, 'kg')} />
      <KV label="Output value" value={out} />
      <KV label="Seed cost" value={seed} />
      <KV label="Margin" value={margin} />
      <Txt muted>{withLink("Selling prices from Master data, seed rate from the source lot's intake entry, as they are now.", 'Set selling prices in Master data > Products', '/masters?kind=product')}</Txt>
    </Card>
  );
}

const ledgerCols: Col[] = [
  { key: 'item_name', label: 'Item', flex: 2, primary: true, render: (r) => <ItemName r={r} /> },
  { key: 'move_type', label: 'Movement', flex: 2, render: (r) => <Txt>{MOVE_LABELS[r.move_type] ?? r.move_type}</Txt> },
  { key: 'entry_date', label: 'Stock date', render: (r) => <Txt>{day(r.entry_date)}</Txt> },
  { key: 'ts', label: 'Recorded', flex: 2, render: (r) => <Txt muted>{dateTime(r.ts)}</Txt> },
  { key: 'qty_delta', label: 'Quantity', align: 'right', render: (r) => <Txt bold color={r.qty_delta < 0 ? colors.danger : colors.ok}>{signed(r.qty_delta)} {r.unit ?? ''}</Txt> },
];

export default function ProductionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const { data, error: loadError } = useQuery({ queryKey: ['production', 'one', id], queryFn: () => api(`/production/${id}`) });
  const [v, set, setAll] = useValues(productionValues());
  const [files, setFiles] = useState<any[]>([]);
  const [error, setError] = useState('');
  const bad = useBadField(); // the field a refused save names turns red
  const [saved, setSaved] = useState(false);
  // the form follows the saved batch, except while it holds unsaved changes (kept by lib/drafts until saved)
  useEffect(() => { if (data) { if (!hasDraft(`batch:${id}`)) setAll(productionValues(data)); setFiles(data.files ?? []); } }, [data]);
  const base = useMemo(() => (data ? productionValues(data) : undefined), [data]);
  const draft = useDraft({
    key: `batch:${id}`, check: true, href: `/production/${id}`, value: v, base, apply: (x) => setAll(productionValues(x)),
    label: data ? `${data.batch_name ?? data.batch_no ?? `Batch #${data.id}`}${data.ganuga_name ? ` · ${data.ganuga_name}` : ''}` : `Batch #${id}`,
  });

  const [short, setShort] = useState(''); // set when a save was refused because stock would go below zero

  const save = useMutation({
    mutationFn: (override: boolean) => api(`/production/${id}`, { method: 'PUT', body: { ...batchBody(v, data), override } }),
    onSuccess: () => {
      draft.clear(); qc.invalidateQueries({ queryKey: ['production'] }); qc.invalidateQueries({ queryKey: ['stock'] });
      qc.invalidateQueries({ queryKey: ['trace'] }); setSaved(true);
    },
    onError: (e: any) => { if (e?.data?.code === 'INSUFFICIENT_STOCK') setShort(errText(e)); else { setError(errText(e)); bad.show(e); } },
  });
  const submit = (override: boolean) => { setError(''); bad.clear(); setShort(''); setSaved(false); save.mutate(override); };

  const back = <Btn label="Back" kind="ghost" onPress={() => router.navigate('/production' as any)} />;
  if (loadError) return <Screen title="Production batch" actions={back}><Banner tone="bad">{errText(loadError)}</Banner></Screen>;
  if (!data) return <Screen title="Production batch" actions={back}><Txt muted>Loading…</Txt></Screen>;

  const ledger: any[] = data.ledger ?? [];
  const posted = data.output_status === 'posted';

  return (
    <Screen title={`${data.batch_name ?? data.batch_no ?? `#${data.id}`} · ${data.ganuga_name ?? 'No ganuga'}`}
      subtitle={`${data.batch_no ?? `#${data.id}`} · entered ${dateTime(data.created_at)}${savedBy(data.who)}`} actions={back}>
      <View style={styles.screenActions}>
        <BatchStatus status={data.status} />
        <Badge label={posted ? 'In stock' : 'Not in stock'} tone={posted ? 'ok' : 'neutral'} />
        <Badge label={data.lot_no ? `From ${data.lot_name ?? data.lot_no}` : 'No lot linked'} tone="neutral" />
        {data.extra_lots?.length ? <Badge label={`+${data.extra_lots.length} more ${data.extra_lots.length === 1 ? 'lot' : 'lots'}`} tone="neutral" /> : null}
        <QualityBadge status={data.quality_status} />
      </View>

      <DraftBanner draft={draft} />
      {error ? <Banner tone="bad">{error}</Banner> : null}
      {saved && !error ? <Banner tone="ok">Saved.</Banner> : null}
      {short ? (
        <Banner tone="warn">
          <Txt bold color={colors.warn}>{short}. This change would take stock below zero.</Txt>
          <View style={styles.screenActions}>
            <SaveAnyway loading={save.isPending} onPress={() => submit(true)} />
            <Btn small kind="ghost" label="Cancel" onPress={() => setShort('')} />
          </View>
        </Banner>
      ) : null}

      <BadFieldContext.Provider value={bad.bad}>
      <Card style={styles.formCard}>
        <ProductionForm values={v} saved={data} files={files} onFiles={setFiles}
          onChange={(k, x) => { setSaved(false); bad.clear(k); set(k, x); }} />
        <View style={styles.screenActions}>
          <Btn label="Save changes" loading={save.isPending} onPress={() => submit(false)} />
        </View>
      </Card>
      </BadFieldContext.Provider>

      <BatchValue b={data} />

      <BatchTrace id={id} />

      <Card style={styles.formCard}>
        <Txt bold>Stock Postings</Txt>
        <Txt muted>
          Every stock row this batch has written. Rows are never changed; a correction is a new row.
          Wastage and damage quantity are for the record and do not move stock.
        </Txt>
      </Card>
      <DataList rows={ledger} cols={ledgerCols} empty="No stock posted. A batch moves stock once it has a material with an input quantity, or a product with an output." />

      <History entity="batches" id={id} root="production" />
    </Screen>
  );
}
