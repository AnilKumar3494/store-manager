import React, { useState } from 'react';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { FormFields, useValues, type FieldDef } from '@/lib/form';
import { Banner, Btn, Card, Screen, errText, today } from '@/lib/ui';

export default function Adjust() {
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const { data: stock } = useQuery({ queryKey: ['stock'], queryFn: () => api<any[]>('/stock') });
  const [v, set] = useValues<Record<string, any>>({ kind: 'damage', date: today() });
  const [error, setError] = useState('');

  const item = stock?.find((i) => i.item_key === v.item_key);
  const fields: FieldDef[] = [
    { key: 'kind', label: 'Type', type: 'select', choices: [{ value: 'damage', label: 'Damage (reduces stock)' }, { value: 'adjust', label: 'Adjustment (+ or −)' }] },
    { key: 'item_key', label: 'Item', type: 'select', choices: (stock ?? []).map((i) => ({ value: i.item_key, label: `${i.name} (${i.balance} ${i.unit})` })) },
    { key: 'qty', label: `Quantity${item ? ` (${item.unit})` : ''}`, type: 'number', hint: v.kind === 'adjust' ? 'Use a minus sign to reduce stock' : 'Enter the damaged quantity as a positive number' },
    { key: 'date', label: 'Date', type: 'date' },
    { key: 'reason', label: 'Reason', type: 'multiline' },
  ];

  const save = useMutation({
    mutationFn: () => {
      let qty = Number(v.qty);
      if (v.kind === 'damage') qty = -Math.abs(qty);
      return api('/approvals', { body: { type: 'adjustment', payload: {
        kind: v.kind, item_key: v.item_key, item_name: item?.name, unit: item?.unit, qty, reason: v.reason, date: v.date,
        summary: `${item?.name ?? 'Item'}: ${qty} ${item?.unit ?? ''}`,
      } } });
    },
    onSuccess: () => { qc.invalidateQueries(); router.navigate('/approvals' as any); },
    onError: (e) => setError(errText(e)),
  });

  return (
    <Screen title="Damage / adjustment" subtitle={isAdmin ? 'Posted immediately and recorded' : 'Goes to the admin for approval before stock changes'}>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <Card><FormFields fields={fields} values={v} onChange={set} /></Card>
      <Btn label={isAdmin ? 'Save' : 'Submit for approval'} loading={save.isPending} onPress={() => { setError(''); save.mutate(); }} />
    </Screen>
  );
}
