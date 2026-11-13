import React, { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ADJUST_KINDS, MOVE_LABELS } from '@oilstore/shared';
import { api } from '@/lib/api';
import { FormFields, useValues, type FieldDef } from '@/lib/form';
import { colors, styles } from '@/lib/theme';
import { Banner, Btn, Card, Screen, Txt, errText, fmt, today } from '@/lib/ui';

const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n, 3);

export default function StockAdjust() {
  const params = useLocalSearchParams<{ item_key?: string }>();
  const qc = useQueryClient();
  const { data: stock } = useQuery({ queryKey: ['stock'], queryFn: () => api<any[]>('/stock'), staleTime: 0 });
  const [v, set] = useValues<Record<string, any>>({ item_key: params.item_key ?? '', kind: 'damage', qty: '', date: today(), reason: '' });
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ tone: 'ok' | 'info'; text: string } | null>(null);
  const [short, setShort] = useState<any>(null); // the 409 body when stock would go below zero

  const item = stock?.find((i) => i.item_key === v.item_key);
  const unit = item?.unit ?? '';
  const fields: FieldDef[] = [
    { key: 'item_key', label: 'Item', type: 'select',
      choices: (stock ?? []).map((i) => ({ value: i.item_key, label: `${i.name} (${fmt(i.balance, 3)} ${i.unit})` })) },
    { key: 'kind', label: 'Kind', type: 'select', choices: ADJUST_KINDS, placeholder: 'As typed (+ or -)' },
    { key: 'qty', label: `Quantity${unit ? ` (${unit})` : ''}`, type: 'number',
      hint: v.kind ? 'Enter the quantity without a sign' : 'No kind chosen: use a minus sign to remove stock' },
    { key: 'date', label: 'Date', type: 'date', hint: 'Empty = today' },
    { key: 'reason', label: 'Reason', type: 'multiline' },
  ];

  const save = useMutation({
    mutationFn: (override: boolean) => api('/stock/adjust', { body: { ...v, override } }),
    onSuccess: (res) => {
      if (!res.saved) { setDone({ tone: 'info', text: res.message }); return; }
      qc.invalidateQueries({ queryKey: ['stock'] });
      const name = item?.name ?? res.row.item_key;
      setDone({
        tone: 'ok',
        text: `Saved: ${MOVE_LABELS[res.row.move_type] ?? res.row.move_type}, ${name} ${signed(res.row.qty_delta)} ${unit}. `
          + `Stock is now ${fmt(res.balance, 3)} ${unit}.${res.override ? ' Saved below zero by your confirmation.' : ''}`,
      });
      set('qty', ''); set('reason', '');
    },
    onError: (e: any) => (e?.data?.code === 'INSUFFICIENT_STOCK' ? setShort(e.data) : setError(errText(e))),
  });
  const submit = (override: boolean) => { setError(''); setShort(null); setDone(null); save.mutate(override); };

  return (
    <Screen title="Damage / adjustment" subtitle="Writes one row to the stock ledger. Nothing is required."
      actions={<Btn label="Back" kind="ghost" onPress={() => router.navigate('/stock' as any)} />}>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      {done ? <Banner tone={done.tone}>{done.text}</Banner> : null}
      {short ? (
        <Banner tone="warn">
          <Txt bold color={colors.warn}>
            Only {fmt(short.available, 3)} {unit} of {item?.name ?? short.item_key} in stock, and this removes {fmt(short.requested, 3)} {unit}.
            Saving would take stock below zero.
          </Txt>
          <View style={styles.screenActions}>
            <Btn small kind="danger" label="Save anyway" loading={save.isPending} onPress={() => submit(true)} />
            <Btn small kind="ghost" label="Cancel" onPress={() => setShort(null)} />
          </View>
        </Banner>
      ) : null}
      <Card style={styles.formCard}>
        <FormFields fields={fields} values={v} onChange={(k, x) => { setShort(null); set(k, x); }} />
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
