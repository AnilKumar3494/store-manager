import React, { useState } from 'react';
import { Redirect } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MASTER_KINDS } from '@oilstore/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { FormFields, useValues, type FieldDef } from '@/lib/form';
import { Badge, Banner, Btn, Card, Chips, DataList, Screen, Txt, errText } from '@/lib/ui';

/** Extra fields stored per kind (inside the item's data). All optional. */
const extra: Record<string, FieldDef[]> = {
  material: [{ key: 'unit', label: 'Unit', placeholder: 'kg' }, { key: 'min_stock', label: 'Minimum stock level (reorder alert)', type: 'number' }],
  product: [{ key: 'unit', label: 'Unit (litre / kg)', placeholder: 'litre' }, { key: 'min_stock', label: 'Minimum stock level (reorder alert)', type: 'number' }],
  supplier: [{ key: 'location', label: 'Village / city' }, { key: 'phone', label: 'Phone' }],
  customer: [{ key: 'location', label: 'City' }, { key: 'phone', label: 'Phone' }],
  employee: [{ key: 'phone', label: 'Phone' }],
  location: [{ key: 'type', label: 'Type (warehouse / bin / tank)' }],
};

export default function Masters() {
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const [kind, setKind] = useState<string>('material');
  const [editing, setEditing] = useState<any | null>(null); // item or {} for new
  const [v, set, setAll] = useValues<Record<string, any>>({});
  const [error, setError] = useState('');
  const { data } = useQuery({ queryKey: ['masters', kind, true], queryFn: () => api<any[]>(`/masters?kind=${kind}&all=1`) });
  const meta = MASTER_KINDS.find((k) => k.kind === kind)!;

  const fields: FieldDef[] = [{ key: 'name', label: 'Name' }, ...(extra[kind] ?? [])];

  const open = (item: any) => {
    setError('');
    setEditing(item);
    setAll({ name: item.name ?? '', ...(item.data ?? {}) });
  };

  const save = useMutation({
    mutationFn: () => {
      const { name, ...data } = v;
      return editing?.id
        ? api(`/masters/${editing.id}`, { method: 'PUT', body: { name, data: { ...editing.data, ...data } } })
        : api('/masters', { body: { kind, name, data } });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['masters'] }); qc.invalidateQueries({ queryKey: ['stock'] }); setEditing(null); },
    onError: (e) => setError(errText(e)),
  });
  const toggle = useMutation({
    mutationFn: (item: any) => api(`/masters/${item.id}`, { method: 'PUT', body: { active: !item.active } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['masters'] }),
  });

  if (!isAdmin) return <Redirect href="/" />;

  return (
    <Screen title="Master data" subtitle="Materials, suppliers, Ganugas, employees, bulls, customers, products and locations"
      actions={<Btn label={`+ Add ${meta.single.toLowerCase()}`} onPress={() => open({})} />}>
      <Chips value={kind} onChange={(k) => { setKind(k); setEditing(null); }}
        options={MASTER_KINDS.map((k) => ({ value: k.kind, label: k.label }))} />

      {editing ? (
        <Card style={{ gap: 12 }}>
          <Txt bold>{editing.id ? `Edit ${meta.single.toLowerCase()}` : `New ${meta.single.toLowerCase()}`}</Txt>
          {error ? <Banner tone="bad">{error}</Banner> : null}
          <FormFields fields={fields} values={v} onChange={set} />
          <Btn label="Save" small loading={save.isPending} onPress={() => { setError(''); save.mutate(); }} />
          <Btn label="Cancel" kind="ghost" small onPress={() => setEditing(null)} />
        </Card>
      ) : null}

      <DataList rows={data} onPress={open} empty={`No ${meta.label.toLowerCase()} yet.`} cols={[
        { key: 'name', label: 'Name', flex: 2, primary: true, render: (r) => <Txt bold>{r.name ?? `#${r.id}`}</Txt> },
        { key: 'details', label: 'Details', flex: 2, render: (r) => (
          <Txt muted>{Object.entries(r.data ?? {}).filter(([, x]) => x !== '' && x != null).map(([k, x]) => `${k}: ${x}`).join(' · ') || '-'}</Txt>) },
        { key: 'active', label: 'Status', render: (r) => (
          <Btn small kind="ghost" label={r.active ? 'Active' : 'Inactive'} onPress={() => toggle.mutate(r)} />) },
      ]} />
    </Screen>
  );
}
