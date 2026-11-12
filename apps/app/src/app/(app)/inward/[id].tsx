import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { FormFields, useValues, type FieldDef } from '@/lib/form';
import { Badge, Banner, Btn, Card, KV, Screen, Txt, dateStr, errText, fmt, money, statusTone } from '@/lib/ui';

const editFields: FieldDef[] = [
  { key: 'invoice_no', label: 'Purchase invoice no.' },
  { key: 'rate_per_kg', label: 'Rate per kg (₹)', type: 'number' },
  { key: 'total_value', label: 'Total purchase value (₹)', type: 'number' },
  { key: 'supplier_location', label: 'Supplier location' },
  { key: 'vehicle_no', label: 'Vehicle number' },
  { key: 'remarks', label: 'Remarks', type: 'multiline' },
];

export default function InwardDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { can } = useAuth();
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['inward-one', id],
    queryFn: async () => (await api<any[]>('/inward')).find((r) => String(r.id) === String(id)),
  });
  const [v, set, setAll] = useValues<Record<string, any>>({});
  const [error, setError] = useState('');
  useEffect(() => { if (data) setAll(Object.fromEntries(editFields.map((f) => [f.key, data[f.key] ?? '']))); }, [data]);

  const update = useMutation({
    mutationFn: (body: any) => api(`/inward/${id}`, { method: 'PUT', body }),
    onSuccess: () => { qc.invalidateQueries(); },
    onError: (e) => setError(errText(e)),
  });

  if (!data) return <Screen title="Inward entry"><Txt muted>Loading…</Txt></Screen>;
  const canEdit = can('inward.edit');

  return (
    <Screen title={`${data.lot_no} · ${data.material_name ?? 'Inward'}`} subtitle={`Purchased ${dateStr(data.purchase_date)}`}
      actions={<Btn label="Back" kind="ghost" small onPress={() => router.back()} />}>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <Card>
        <KV label="Supplier" value={data.supplier_name ?? '-'} />
        <KV label="Grade / moisture" value={`${data.grade ?? '-'} / ${data.moisture_pct ?? '-'}%`} />
        <KV label="Gross / tare / net" value={`${fmt(data.gross_kg)} / ${fmt(data.tare_kg)} / ${fmt(data.net_kg ?? data.qty_kg)} kg`} />
        <KV label="Rate" value={data.rate_per_kg == null ? '-' : `₹${fmt(data.rate_per_kg)} per kg`} />
        <KV label="Total value" value={money(data.total_value)} />
        <KV label="Storage" value={data.location_name ?? '-'} />
        <KV label="Quality" value={data.quality_status ? <Badge label={data.quality_status} tone={statusTone(data.quality_status)} /> : '-'} />
        <KV label="In stock" value={<Badge label={data.posted ? 'Added to stock' : 'Not in stock'} tone={data.posted ? 'ok' : 'neutral'} />} />
      </Card>

      {canEdit && !data.posted ? (
        <Card style={{ gap: 12 }}>
          <Txt bold>Quality check</Txt>
          <Txt muted size={13}>Accepting adds this lot to stock.</Txt>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn label="Accept" small loading={update.isPending} onPress={() => update.mutate({ quality_status: 'Accepted' })} />
            <Btn label="Reject" small kind="danger" onPress={() => update.mutate({ quality_status: 'Rejected' })} />
            <Btn label="Keep pending" small kind="ghost" onPress={() => update.mutate({ quality_status: 'Pending' })} />
          </View>
        </Card>
      ) : null}

      {canEdit ? (
        <Card style={{ gap: 12 }}>
          <Txt bold>Edit details</Txt>
          <Txt muted size={13}>Quantities cannot be edited once stock is posted. Changes are recorded in the audit log.</Txt>
          <FormFields fields={editFields} values={v} onChange={set} />
          <Btn label="Save changes" small loading={update.isPending} onPress={() => { setError(''); update.mutate(v); }} />
        </Card>
      ) : null}
    </Screen>
  );
}
