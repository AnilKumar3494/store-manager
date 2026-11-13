import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MASTER_KINDS } from '@oilstore/shared';
import { api } from '@/lib/api';
import { FormFields, useMasters, useValues, type FieldDef } from '@/lib/form';
import { styles } from '@/lib/theme';
import { Banner, Btn, Card, Chips, DataList, Screen, Txt, errText } from '@/lib/ui';

const choice = (a: string[]) => a.map((x) => ({ value: x, label: x }));
const minStock: FieldDef = { key: 'min_stock', label: 'Minimum stock level', type: 'number', hint: 'Used later for low-stock alerts' };
const phone: FieldDef = { key: 'phone', label: 'Phone', type: 'number' };

/** Extra fields per list, on top of Name. All optional. Lists not named here have only a name. */
const extra: Record<string, FieldDef[]> = {
  material: [{ key: 'unit', label: 'Unit', type: 'select', choices: choice(['kg', 'litre']) }, minStock],
  product: [{ key: 'unit', label: 'Unit', type: 'select', choices: choice(['litre', 'kg']) }, minStock],
  supplier: [{ key: 'location', label: 'Village / city' }, phone],
  customer: [{ key: 'location', label: 'City' }, phone],
  employee: [phone],
  location: [{ key: 'type', label: 'Type', type: 'select', choices: choice(['Warehouse', 'Storage bin', 'Oil tank']) }],
};

export default function Masters() {
  const qc = useQueryClient();
  const [kind, setKind] = useState<string>('material');
  const [editing, setEditing] = useState<any | null>(null); // the item being edited, {} for a new one, null = form closed
  const [v, set, setAll] = useValues<Record<string, any>>({});
  const [error, setError] = useState('');
  const { data, error: loadError } = useMasters(kind, true);
  const meta = MASTER_KINDS.find((k) => k.kind === kind)!;
  const single = meta.single.toLowerCase();
  const fields: FieldDef[] = [{ key: 'name', label: 'Name' }, ...(extra[kind] ?? [])];

  const open = (item: any) => {
    setError('');
    setEditing(item);
    setAll({ name: item.name ?? '', ...(item.data ?? {}) });
  };

  const refresh = () => qc.invalidateQueries({ queryKey: ['masters'] });
  const save = useMutation({
    mutationFn: () => {
      const { name, ...data } = v;
      return editing?.id
        ? api(`/masters/${editing.id}`, { method: 'PUT', body: { name, data: { ...editing.data, ...data } } })
        : api('/masters', { body: { kind, name, data } });
    },
    onSuccess: () => { refresh(); setEditing(null); },
    onError: (e) => setError(errText(e)),
  });
  const toggle = useMutation({
    mutationFn: (item: any) => api(`/masters/${item.id}`, { method: 'PUT', body: { active: !item.active } }),
    onSuccess: refresh,
    onError: (e) => setError(errText(e)),
  });

  /** "Unit: kg · Minimum stock level: 50" from an item's extra fields */
  const details = (r: any) => Object.entries(r.data ?? {})
    .filter(([, x]) => x !== '' && x != null)
    .map(([k, x]) => `${fields.find((f) => f.key === k)?.label ?? k}: ${x}`).join(' · ') || '-';

  return (
    <Screen title="Master data" subtitle="The lists other forms pick from. Nothing is required."
      actions={<Btn label={`+ Add ${single}`} onPress={() => open({})} />}>
      <Chips value={kind} onChange={(k) => { setKind(k); setEditing(null); setError(''); }}
        options={MASTER_KINDS.map((k) => ({ value: k.kind, label: k.label }))} />

      {loadError ? <Banner tone="bad">{errText(loadError)}</Banner> : null}
      {error && !editing ? <Banner tone="bad">{error}</Banner> : null}

      {editing ? (
        <Card style={styles.formCard}>
          <Txt bold>{editing.id ? `Edit ${single}` : `New ${single}`}</Txt>
          {error ? <Banner tone="bad">{error}</Banner> : null}
          <FormFields fields={fields} values={v} onChange={set} />
          <View style={styles.screenActions}>
            <Btn label="Save" loading={save.isPending} onPress={() => { setError(''); save.mutate(); }} />
            <Btn label="Cancel" kind="ghost" onPress={() => setEditing(null)} />
          </View>
        </Card>
      ) : null}

      <DataList rows={loadError ? [] : data} onPress={open} empty={`No ${meta.label.toLowerCase()} yet.`} cols={[
        { key: 'name', label: 'Name', flex: 2, primary: true, render: (r) => <Txt bold>{r.name ?? `#${r.id}`}</Txt> },
        { key: 'details', label: 'Details', flex: 2, render: (r) => <Txt muted>{details(r)}</Txt> },
        { key: 'active', label: 'Status', render: (r) => (
          <Btn small kind="ghost" label={r.active ? 'Active' : 'Inactive'} onPress={() => toggle.mutate(r)} />) },
      ]} />
    </Screen>
  );
}
