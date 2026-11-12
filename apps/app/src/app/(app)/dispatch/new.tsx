import React, { useState } from 'react';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CHANNELS, PACK_SIZES, PAYMENT_STATUSES } from '@oilstore/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { FormFields, useValues, type FieldDef } from '@/lib/form';
import { StockBlocked, isStockError } from '@/lib/override';
import { Banner, Btn, Card, Screen, Txt, errText, money, today } from '@/lib/ui';

const choice = (a: string[]) => a.map((x) => ({ value: x, label: x }));

const fields: FieldDef[] = [
  { key: 'sales_date', label: 'Sales date', type: 'date' },
  { key: 'invoice_no', label: 'Sales invoice no.' },
  { key: 'customer_id', label: 'Customer', type: 'master', master: 'customer' },
  { key: 'product_id', label: 'Product', type: 'master', master: 'product' },
  { key: 'channel', label: 'Sales channel', type: 'select', choices: choice(CHANNELS) },
  { key: 'packaging_size', label: 'Packaging size', type: 'select', choices: choice(PACK_SIZES) },
  { key: 'qty', label: 'Quantity (litres / kg / units)', type: 'number' },
  { key: 'unit_price', label: 'Selling price per unit (₹)', type: 'number' },
  { key: 'discount', label: 'Discount (₹)', type: 'number' },
  { key: 'gst_rate', label: 'GST rate %', type: 'number' },
  { key: 'dispatch_date', label: 'Dispatch date', type: 'date' },
  { key: 'delivery_details', label: 'Delivery details / transport reference' },
  { key: 'payment_status', label: 'Payment status', type: 'select', choices: choice(PAYMENT_STATUSES) },
  { key: 'remarks', label: 'Remarks', type: 'multiline' },
];

export default function DispatchNew() {
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const [v, set] = useValues<Record<string, any>>({ sales_date: today(), dispatch_date: today() });
  const [error, setError] = useState<unknown>(null);

  const qty = Number(v.qty), price = Number(v.unit_price);
  const total = v.qty && v.unit_price ? (qty * price - Number(v.discount || 0)) * (1 + Number(v.gst_rate || 0) / 100) : null;

  const save = useMutation({
    mutationFn: (override: boolean) => api('/dispatches', { body: { ...v, override } }),
    onSuccess: () => { qc.invalidateQueries(); router.navigate('/dispatch' as any); },
    onError: (e) => setError(e),
  });
  const request = useMutation({
    mutationFn: () => api('/approvals', { body: { type: 'override', payload: {
      kind: 'dispatch', body: v, summary: `Dispatch ${v.qty} (stock was short)` } } }),
    onSuccess: () => { qc.invalidateQueries(); router.navigate('/approvals' as any); },
    onError: (e) => setError(e),
  });

  return (
    <Screen title="New dispatch / sale" subtitle="Reduces finished goods stock">
      {error && !isStockError(error) ? <Banner tone="bad">{errText(error)}</Banner> : null}
      <StockBlocked error={error} isAdmin={isAdmin} busy={save.isPending || request.isPending}
        onOverride={() => save.mutate(true)} onRequest={() => request.mutate()} />
      <Card><FormFields fields={fields} values={v} onChange={set} /></Card>
      <Card><Txt muted>Total invoice value: <Txt bold>{total != null ? money(total) : '-'}</Txt></Txt></Card>
      <Btn label="Save dispatch" loading={save.isPending} onPress={() => { setError(null); save.mutate(false); }} />
    </Screen>
  );
}
