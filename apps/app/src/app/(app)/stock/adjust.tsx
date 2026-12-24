import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ADJUST_KINDS, ADJUST_REASONS, MOVE_LABELS, splitCount } from '@oilstore/shared';
import { api } from '@/lib/api';
import { SaveAnyway } from '@/lib/auth';
import { DraftBanner, useDraft } from '@/lib/drafts';
import { BadFieldContext, FormFields, useBadField, useValues, type Choice, type FieldDef } from '@/lib/form';
import { colors, styles } from '@/lib/theme';
import { BatchField } from '@/lib/fgLots';
import { Banner, Btn, Card, Screen, Txt, dateLong, errText, fmt, stockLevel, today, type StockLevel, type Tone } from '@/lib/ui';

const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n, 3);

const GROUPS: Choice[] = [
  { value: 'raw', label: 'Raw materials' },
  { value: 'fg', label: 'Finished goods' },
];
const KIND_TONES: Record<string, Tone> = { damage: 'bad', add: 'ok' };
const KINDS: Choice[] = ADJUST_KINDS.map((k) => ({ ...k, tone: KIND_TONES[k.value] }));
const REASONS: Choice[] = ADJUST_REASONS.map((r) => ({ value: r, label: r }));

const groupOf = (itemKey?: string) => (!itemKey ? 'raw' : itemKey.startsWith('raw:') ? 'raw' : 'fg');

export default function StockAdjust() {
  const params = useLocalSearchParams<{ item_key?: string; lot_id?: string; batch_id?: string }>();
  const qc = useQueryClient();
  const { data: stock } = useQuery({ queryKey: ['stock'], queryFn: () => api<any[]>('/stock'), staleTime: 0 });
  const [init] = useState<Record<string, any>>(() => ({
    group: groupOf(params.item_key), item_key: params.item_key ?? '', lot_id: params.lot_id ?? '',
    batch_id: params.batch_id ? Number(params.batch_id) : '', // finished goods: the production batch
    kind: 'damage', qty: '', date: today(), reason: '', note: '',
  }));
  const [v, set, setAll] = useValues<Record<string, any>>(init);
  const [error, setError] = useState('');
  const bad = useBadField(); // the field a refused save names turns red
  const [done, setDone] = useState<{ tone: 'ok' | 'info'; text: string } | null>(null);
  const [short, setShort] = useState<any>(null); // the 409 body when stock would go below zero

  const item = stock?.find((i) => i.item_key === v.item_key);
  const unit = item?.unit ?? '';
  const lots: any[] = item?.lots ?? [];
  const lot = lots.find((l) => String(l.lot_id) === String(v.lot_id));
  // finished goods are kept by production batch (each batch's oil and cake), not by intake lot
  const fg = groupOf(v.item_key) === 'fg' && !!v.item_key;
  const batch = fg ? (item?.batches ?? []).find((b: any) => String(b.batch_id) === String(v.batch_id)) : undefined;

  // The lot picks itself: the oldest one that still holds stock (the only one, when there is just one).
  // Finished goods: the oldest batch that still holds some, the same way.
  const firstLot = (itemKey: string) => (groupOf(itemKey) === 'fg' ? '' : stock?.find((i) => i.item_key === itemKey)?.lots?.[0]?.lot_id ?? '');
  const firstBatchOf = (itemKey: string) => (groupOf(itemKey) === 'fg' ? stock?.find((i) => i.item_key === itemKey)?.batches?.[0]?.batch_id ?? '' : '');
  const lotPicked = useRef(!!params.lot_id || !!params.batch_id || !params.item_key);
  useEffect(() => {
    if (lotPicked.current || !stock) return;
    lotPicked.current = true;
    set('lot_id', firstLot(params.item_key ?? ''));
    set('batch_id', firstBatchOf(params.item_key ?? ''));
  }, [stock]);

  // What is typed is kept until it is saved (lib/drafts): one draft for the form opened from the menu, one per item
  // (and lot) it was opened for. The untouched form holds today's date, Damage and the lot picked by itself.
  const [left, setLeft] = useState<Record<string, any> | null>(null); // the form as a save left it (item still picked)
  const autoLot = !!params.item_key && !params.lot_id && !params.batch_id;
  const autoBase = useRef<Record<string, any> | null>(null); // fixed once: a later stock reload must not move it
  if (autoLot && stock && !autoBase.current) autoBase.current = { ...init, lot_id: firstLot(params.item_key!), batch_id: firstBatchOf(params.item_key!) };
  const base = left ?? (!autoLot ? init : autoBase.current ?? undefined);
  const query = [params.item_key && `item_key=${encodeURIComponent(params.item_key)}`, params.lot_id && `lot_id=${params.lot_id}`,
    params.batch_id && `batch_id=${params.batch_id}`].filter(Boolean).join('&');
  const draft = useDraft({
    key: params.item_key ? `adjust:${params.item_key}${params.lot_id ? `:${params.lot_id}` : ''}${params.batch_id ? `:b${params.batch_id}` : ''}` : 'adjust:new',
    label: item?.name ? `Stock Adjustment · ${item.name}` : 'Stock Adjustment',
    href: `/stock/adjust${query ? `?${query}` : ''}`, value: v, base,
    apply: (x) => { lotPicked.current = true; setAll(x); },
  });

  const change = (k: string, x: any) => {
    setShort(null);
    bad.clear(k);
    if (k === 'item_key') { setAll((p) => ({ ...p, item_key: x, lot_id: firstLot(x), batch_id: firstBatchOf(x), group: x ? groupOf(x) : p.group })); return; }
    // another group: the item picked from the old one no longer fits
    if (k === 'group') { setAll((p) => ({ ...p, group: x, ...(x && p.item_key && groupOf(p.item_key) !== x ? { item_key: '', lot_id: '', batch_id: '' } : {}) })); return; }
    if (k === 'kind' && x === 'count') { setAll((p) => ({ ...p, kind: x, reason: p.reason || 'Count difference' })); return; }
    set(k, x);
  };

  const count = v.kind === 'count';
  const held = lot ? lot.balance : batch ? batch.balance : item?.balance; // what the system holds of the thing being counted
  const typed = String(v.qty).trim() === '' ? NaN : Number(v.qty);
  let qtyHint = v.kind ? 'Enter the quantity without a sign' : 'No kind chosen: use a minus sign to remove stock';
  const lotName = (id: number | null) => (id == null ? 'Stock not tied to a lot' : lots.find((l) => l.lot_id === id)?.short_name ?? `Lot #${id}`);
  if (count) {
    const diff = held == null || !Number.isFinite(typed) ? NaN : Math.round((typed - held) * 1000) / 1000;
    qtyHint = held == null ? 'Type what you counted; the difference is worked out for you'
      // what the system holds is in the pill above
      : !Number.isFinite(diff) ? 'Type what you counted.'
      : !diff ? 'Matches the stock: nothing to save.'
      : `Difference to be saved: ${signed(diff)} ${unit}`;
    // the whole item counted (no lot picked) while it has lots: say how the difference is shared out before it is saved
    if (!lot && lots.length && diff) {
      const parts = splitCount(diff, lots, Number(item?.unassigned ?? 0));
      qtyHint = diff > 0
        ? `Over by ${fmt(diff, 3)} ${unit}: added as stock not tied to a lot (which lot it came from is not known).`
        : `Short by ${fmt(-diff, 3)} ${unit}, taken from:\n${parts.map((p) => `· ${lotName(p.lot_id)}: ${signed(p.qty)} ${unit}`).join('\n')}`;
      if (v.date && v.date !== today()) qtyHint += `\nWorked out from today's stock; on saving it is worked out again from the stock on ${dateLong(v.date)}.`;
    }
  }
  const later = !!v.date && String(v.date) > today(); // dated after today

  // how much there is of the item (or the lot), and what this adjustment leaves, as a coloured pill
  let level: StockLevel | null = null;
  if (held != null) {
    const word = lot ? 'left in this lot' : batch ? 'left in this batch' : 'in stock';
    const n = Number.isFinite(typed) ? typed : 0;
    const out = v.kind === 'damage' ? n : !v.kind && n < 0 ? -n : 0; // what this takes away
    const add = v.kind === 'add' ? n : !v.kind && n > 0 ? n : 0; // what this puts in
    level = stockLevel(Number(held), count ? 0 : out, unit, word, 'after this');
    if (add) level = { ...level, detail: `→ ${fmt(Math.round((Number(held) + add) * 1000) / 1000, 3)} ${unit} after this`.replace('  ', ' ') };
  }

  const fields: FieldDef[] = [
    { key: 'group', label: 'Show', type: 'chips', choices: GROUPS },
    { key: 'item_key', label: 'Item', type: 'select',
      choices: (stock ?? []).filter((i) => !v.group || i.group === v.group)
        .map((i) => ({ value: i.item_key, label: `${i.name} (${fmt(i.balance, 3)} ${i.unit})` })) },
    // a list, not a dropdown: lot names are long, and the quantity left must stay visible on a phone
    ...(lots.length ? [{ key: 'lot_id', label: 'Lot', type: 'list' as const,
      hint: 'The oldest lot is picked for you. Tap another to change it; tap the picked one again for the whole item (no lot).',
      choices: lots.map((l) => ({ value: l.lot_id, label: l.short_name, detail: `${fmt(l.balance, 3)} ${unit}`.trim(),
        detailTone: (Number(l.balance) > 0 ? 'ok' : 'bad') as Tone })) }] : []),
  ];
  const restFields: FieldDef[] = [
    { key: 'kind', label: 'Kind', type: 'chips', choices: KINDS },
    { key: 'qty', label: `${count ? 'Counted quantity' : 'Quantity'}${unit ? ` (${unit})` : ''}`, type: 'number', hint: qtyHint, stock: level },
    { key: 'date', label: 'Date', type: 'date', warn: later,
      hint: later ? 'This date is after today: it will not count in the stock until that day.' : 'Empty = today' },
    { key: 'reason', label: 'Reason', type: 'chips', choices: REASONS },
    { key: 'note', label: 'Note', type: 'multiline' },
  ];

  const save = useMutation({
    mutationFn: (override: boolean) => api('/stock/adjust', {
      body: {
        item_key: v.item_key, lot_id: lot ? lot.lot_id : '', batch_id: fg && v.batch_id !== '' ? v.batch_id : '', kind: v.kind, qty: v.qty, date: v.date,
        reason: [v.reason, String(v.note).trim()].filter(Boolean).join(': '), override,
      },
    }),
    onSuccess: (res) => {
      if (!res.saved) { setDone({ tone: 'info', text: res.message }); return; }
      qc.invalidateQueries({ queryKey: ['stock'] });
      qc.invalidateQueries({ queryKey: ['trace'] });
      const name = item?.name ?? res.row.item_key;
      const rows: any[] = res.rows ?? [res.row];
      // a whole-item count shared out over lots: one line per lot
      const split = rows.length > 1 || (!lot && rows[0].lot_id != null)
        ? ` (${rows.map((r) => `${lotName(r.lot_id)}: ${signed(r.qty_delta)} ${unit}`.trim()).join(', ')})` : '';
      setDone({
        tone: 'ok',
        text: `Saved: ${count ? 'Stock count' : MOVE_LABELS[res.row.move_type] ?? res.row.move_type}, ${name} ${signed(res.qty ?? res.row.qty_delta)} ${unit}${split}. `
          + (res.later ? `Dated ${dateLong(res.row.entry_date)}: it counts from that day, so today's stock stays ${fmt(res.balance, 3)} ${unit}.`
            : `Stock is now ${fmt(res.balance, 3)} ${unit}.`)
          + (res.override ? ' Saved below zero by your confirmation.' : ''),
      });
      const after = { ...v, qty: '', reason: '', note: '' };
      draft.clear(); setLeft(after); setAll(after);
    },
    onError: (e: any) => { if (e?.data?.code === 'INSUFFICIENT_STOCK') setShort(e.data); else { setError(errText(e)); bad.show(e); } },
  });
  const submit = (override: boolean) => { setError(''); bad.clear(); setShort(null); setDone(null); save.mutate(override); };

  return (
    <Screen title="Damage / adjustment" subtitle="Writes one row to the stock ledger. Nothing is required."
      actions={<Btn label="Back" kind="ghost" onPress={() => router.navigate('/stock' as any)} />}>
      <DraftBanner draft={draft} />
      {error ? <Banner tone="bad">{error}</Banner> : null}
      {done ? <Banner tone={done.tone}>{done.text}</Banner> : null}
      {short ? (
        <Banner tone="warn">
          <Txt bold color={colors.warn}>
            Only {fmt(short.available, 3)} {unit} of {item?.name ?? short.item_key} in stock, and this removes {fmt(short.requested, 3)} {unit}.
            Saving would take stock below zero.
          </Txt>
          <View style={styles.screenActions}>
            <SaveAnyway loading={save.isPending} onPress={() => submit(true)} />
            <Btn small kind="ghost" label="Cancel" onPress={() => setShort(null)} />
          </View>
        </Banner>
      ) : null}
      <Card style={styles.formCard}>
        <BadFieldContext.Provider value={bad.bad}>
          <FormFields fields={fields} values={v} onChange={change} />
          {fg && (item?.batches ?? []).length ? (
            <BatchField label="Batch" item={item} value={v.batch_id} onChange={(x) => change('batch_id', x)}
              error={bad.bad.field === 'batch_id' ? bad.bad.text : undefined}
              hint="The oldest batch is picked for you. Tap another to change it; tap the picked one again for the whole item (no batch)." />
          ) : null}
          <FormFields fields={restFields} values={v} onChange={change} />
        </BadFieldContext.Provider>
        <View style={styles.screenActions}>
          <Btn label="Save" loading={save.isPending} onPress={() => submit(false)} />
          {v.item_key ? (
            <Btn kind="ghost" label="View history" onPress={() => router.navigate(`/stock/ledger?item_key=${encodeURIComponent(v.item_key)}` as any)} />
          ) : null}
        </View>
      </Card>
    </Screen>
  );
}
