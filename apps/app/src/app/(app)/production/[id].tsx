import React, { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { FormFields, useValues, type FieldDef } from '@/lib/form';
import { Badge, Banner, Btn, Card, KV, Screen, Txt, dateStr, errText, fmt, statusTone } from '@/lib/ui';

const fields: FieldDef[] = [
  { key: 'start_time', label: 'Start time', type: 'time' },
  { key: 'end_time', label: 'End time', type: 'time', hint: 'Total production time is calculated from start and end' },
  { key: 'oil_product_id', label: 'Oil product', type: 'master', master: 'product' },
  { key: 'oil_litres', label: 'Oil output (litres)', type: 'number' },
  { key: 'cake_product_id', label: 'Oil cake product', type: 'master', master: 'product' },
  { key: 'cake_kg', label: 'Oil cake output (kg)', type: 'number' },
  { key: 'wastage_kg', label: 'Material wastage (kg)', type: 'number' },
  { key: 'damage_qty', label: 'Damage quantity', type: 'number' },
  { key: 'damage_reason', label: 'Damage reason' },
  { key: 'remarks', label: 'Production observations', type: 'multiline' },
];

const statusText: Record<string, string> = {
  none: 'No output recorded yet', pending: 'Output submitted, waiting for admin approval',
  posted: 'Output posted to finished goods stock (locked)', rejected: 'Output was rejected. Correct it and submit again.',
};

export default function BatchDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { can, isAdmin } = useAuth();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['batch', id], queryFn: () => api(`/batches/${id}`) });
  const [v, set, setAll] = useValues<Record<string, any>>({});
  const [error, setError] = useState('');
  useEffect(() => { if (data) setAll(Object.fromEntries(fields.map((f) => [f.key, data[f.key] ?? '']))); }, [data]);

  const save = useMutation({
    mutationFn: () => api(`/batches/${id}/output`, { method: 'PUT', body: v }),
    onSuccess: () => qc.invalidateQueries(),
    onError: (e) => setError(errText(e)),
  });

  if (!data) return <Screen title="Batch"><Txt muted>Loading…</Txt></Screen>;
  const locked = data.output_status === 'posted';

  return (
    <Screen title={data.batch_no} subtitle={`${data.ganuga_name ?? 'Ganuga not set'} · ${dateStr(data.production_date)}`}
      actions={<Btn label="Back" kind="ghost" small onPress={() => router.back()} />}>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <Card>
        <KV label="Employee / bull" value={`${data.employee_name ?? '-'} / ${data.bull_name ?? '-'}`} />
        <KV label="Material" value={`${data.material_name ?? '-'} (grade ${data.grade ?? '-'})`} />
        <KV label="Input" value={`${fmt(data.input_qty_kg, 3)} kg · moisture ${data.input_moisture ?? '-'}%`} />
        <KV label="Traceability" value={`${data.lot_no ?? 'No lot linked'}${data.supplier_name ? ` · ${data.supplier_name}` : ''}`} />
        <KV label="Production time" value={data.total_minutes == null ? '-' : `${Math.floor(data.total_minutes / 60)} h ${data.total_minutes % 60} min`} />
        <KV label="Output" value={<Badge label={data.output_status === 'none' ? 'None' : data.output_status} tone={data.output_status === 'none' ? 'neutral' : statusTone(data.output_status)} />} />
      </Card>

      <Banner tone={locked ? 'ok' : data.output_status === 'pending' ? 'warn' : 'info'}>{statusText[data.output_status]}</Banner>

      {can('output.submit') && !locked ? (
        <Card style={{ gap: 12 }}>
          <Txt bold>Production output</Txt>
          <FormFields fields={fields} values={v} onChange={set} />
          <Btn label={isAdmin ? 'Save and post to stock' : 'Submit for approval'} loading={save.isPending}
            onPress={() => { setError(''); save.mutate(); }} />
          <Txt muted size={13}>Oil and oil cake are added to finished goods only after the output is approved.</Txt>
        </Card>
      ) : locked ? (
        <Card>
          <KV label="Oil" value={`${fmt(data.oil_litres, 3)} L · ${data.oil_product_name ?? '-'}`} />
          <KV label="Oil cake" value={`${fmt(data.cake_kg, 3)} kg · ${data.cake_product_name ?? '-'}`} />
          <KV label="Wastage" value={`${fmt(data.wastage_kg, 3)} kg`} />
          <KV label="Damage" value={`${fmt(data.damage_qty, 3)}${data.damage_reason ? ` (${data.damage_reason})` : ''}`} />
        </Card>
      ) : null}
    </Screen>
  );
}
