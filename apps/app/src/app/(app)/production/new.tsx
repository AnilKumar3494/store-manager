import React, { useState } from 'react';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { FormFields, useValues, type FieldDef } from '@/lib/form';
import { StockBlocked, isStockError } from '@/lib/override';
import { Banner, Btn, Card, Screen, Txt, errText, fmt, today } from '@/lib/ui';

export default function IssueNew() {
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const { data: lots } = useQuery({ queryKey: ['inward', '', ''], queryFn: () => api<any[]>('/inward?from=&to=') });
  const [v, set] = useValues<Record<string, any>>({ production_date: today() });
  const [error, setError] = useState<unknown>(null);

  const posted = (lots ?? []).filter((l) => l.posted);
  const fields: FieldDef[] = [
    { key: 'production_date', label: 'Production date', type: 'date' },
    { key: 'ganuga_id', label: 'Ganuga', type: 'master', master: 'ganuga' },
    { key: 'employee_id', label: 'Employee', type: 'master', master: 'employee' },
    { key: 'bull_id', label: 'Bull', type: 'master', master: 'bull' },
    { key: 'lot_id', label: 'Purchase lot (traceability)', type: 'select', hint: 'Which inward lot this material comes from',
      choices: posted.map((l) => ({ value: l.id, label: `${l.lot_no} · ${l.material_name ?? 'Material'} · Grade ${l.grade ?? '-'} · ${fmt(l.net_kg ?? l.qty_kg)} kg` })) },
    { key: 'material_id', label: 'Raw material', type: 'master', master: 'material' },
    { key: 'grade', label: 'Grade' },
    { key: 'input_qty_kg', label: 'Input quantity (kg)', type: 'number' },
    { key: 'input_moisture', label: 'Input moisture %', type: 'number' },
    { key: 'start_time', label: 'Start time', type: 'time' },
    { key: 'remarks', label: 'Remarks', type: 'multiline' },
  ];

  const onChange = (k: string, val: any) => {
    set(k, val);
    if (k === 'lot_id') {
      const lot = posted.find((l) => String(l.id) === String(val));
      if (lot) { set('material_id', lot.material_id ?? ''); set('grade', lot.grade ?? ''); }
    }
  };

  const done = () => { qc.invalidateQueries(); router.navigate('/production' as any); };
  const save = useMutation({
    mutationFn: (override: boolean) => api('/batches', { body: { ...v, override } }),
    onSuccess: done, onError: (e) => setError(e),
  });
  const request = useMutation({
    mutationFn: () => api('/approvals', { body: { type: 'override', payload: {
      kind: 'issue', body: v, summary: `Issue ${v.input_qty_kg} kg to Ganuga (stock was short)` } } }),
    onSuccess: () => { qc.invalidateQueries(); router.navigate('/approvals' as any); },
    onError: (e) => setError(e),
  });

  return (
    <Screen title="Issue material to Ganuga" subtitle="Creates a production batch and reduces raw material stock">
      {error && !isStockError(error) ? <Banner tone="bad">{errText(error)}</Banner> : null}
      <StockBlocked error={error} isAdmin={isAdmin} busy={save.isPending || request.isPending}
        onOverride={() => save.mutate(true)} onRequest={() => request.mutate()} />
      <Card><FormFields fields={fields} values={v} onChange={onChange} /></Card>
      <Txt muted size={13}>A unique Batch ID is generated when you save. Stock can't go negative unless an admin approves an override.</Txt>
      <Btn label="Issue material" loading={save.isPending} onPress={() => { setError(null); save.mutate(false); }} />
    </Screen>
  );
}
