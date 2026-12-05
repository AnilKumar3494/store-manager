import React, { useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MASTER_KINDS, PRODUCT_TYPES } from '@oilstore/shared';
import { api } from '@/lib/api';
import { FormFields, useMasters, useValues, type FieldDef } from '@/lib/form';
import { colors, styles } from '@/lib/theme';
import { Banner, Btn, Card, Chips, DataList, Screen, Txt, errText } from '@/lib/ui';

const choice = (a: string[]) => a.map((x) => ({ value: x, label: x }));
const minStock: FieldDef = { key: 'min_stock', label: 'Minimum stock level', type: 'number', hint: 'Used later for low-stock alerts' };
const phone: FieldDef = { key: 'phone', label: 'Phone', keyboard: 'phone-pad' };

/** Customers and suppliers: contact and address, all plain text, nothing checked. `location` is the old village / city key. */
const contactFields: FieldDef[] = [phone, { key: 'email', label: 'Email', keyboard: 'email-address' }];
const addressFields: FieldDef[] = [
  { key: 'address1', label: 'Address line 1' }, { key: 'address2', label: 'Address line 2' },
  { key: 'location', label: 'Village / City' }, { key: 'mandal', label: 'Mandal / Taluk' },
  { key: 'district', label: 'District' }, { key: 'state', label: 'State' },
  { key: 'pin', label: 'PIN code', keyboard: 'number-pad' },
];
const PARTY = ['supplier', 'customer', 'business'];

/** Extra fields per list, on top of Name. All optional. Lists not named here have only a name. */
const extra: Record<string, FieldDef[]> = {
  material: [{ key: 'unit', label: 'Unit', type: 'select', choices: choice(['kg', 'litre']) }, minStock],
  product: [
    { key: 'unit', label: 'Unit', type: 'select', choices: choice(['litre', 'kg']) }, minStock,
    // these two let the Production form offer only the products that fit the batch's raw material
    { key: 'material_id', label: 'Made from', type: 'master', master: 'material', hint: 'The raw material this product comes from' },
    { key: 'product_type', label: 'Type', type: 'chips', choices: PRODUCT_TYPES },
    // used for the value of production (Production totals and batch detail)
    { key: 'price', label: 'Selling price (₹)', type: 'number', hint: 'Per litre for oil, per kg for oil cake. Filled in as the rate on a sale.' },
    { key: 'gst_pct', label: 'GST %', type: 'number', hint: 'Filled in on a sale line' },
  ],
  supplier: [...contactFields, ...addressFields],
  customer: [...contactFields, ...addressFields],
  // the seller printed at the top of every sales invoice (the first active entry is used)
  // named discounts for sale lines: a % or a fixed ₹ amount
  discount: [
    { key: 'pct', label: 'Discount %', type: 'number', hint: 'Of quantity x rate on a sale line' },
    { key: 'amount', label: 'Or a fixed amount (₹)', type: 'number', hint: 'Off one sale line. Used when no % is set.' },
  ],
  business: [...contactFields, { key: 'gstin', label: 'GSTIN' }, ...addressFields],
  employee: [phone],
  location: [{ key: 'type', label: 'Type', type: 'select', choices: choice(['Warehouse', 'Storage bin', 'Oil tank']) }],
};

export default function Masters() {
  const qc = useQueryClient();
  // ?kind=discount opens that list (links from other screens, e.g. a sale's discount hint)
  const param = useLocalSearchParams<{ kind?: string }>().kind;
  const known = (k?: string) => (MASTER_KINDS.some((m) => m.kind === k) ? k! : null);
  const [kind, setKind] = useState<string>(known(param) ?? 'material');
  useEffect(() => { const k = known(param); if (k) { setKind(k); setEditing(null); } }, [param]);
  const [editing, setEditing] = useState<any | null>(null); // the item being edited, {} for a new one, null = form closed
  const [v, set, setAll] = useValues<Record<string, any>>({});
  const [error, setError] = useState('');
  const { data, error: loadError } = useMasters(kind, true);
  const meta = MASTER_KINDS.find((k) => k.kind === kind)!;
  const single = meta.single.toLowerCase();
  const fields: FieldDef[] = [{ key: 'name', label: 'Name' }, ...(extra[kind] ?? [])];
  const party = PARTY.includes(kind); // customers and suppliers: form in two sections, list shows phone and village / city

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

  const { data: materials } = useMasters('material', true); // to show "Made from" by name
  /** What to show for one extra field: a material's name, a chip's label, or the value itself. */
  const shown = (f: FieldDef | undefined, x: any) => (f?.type === 'master'
    ? materials?.find((m) => String(m.id) === String(x))?.name ?? x
    : f?.choices?.find((c) => String(c.value) === String(x))?.label ?? x);
  /** "Unit: kg · Minimum stock level: 50" from an item's extra fields */
  const details = (r: any) => Object.entries(r.data ?? {})
    .filter(([, x]) => x !== '' && x != null)
    .map(([k, x]) => { const f = fields.find((d) => d.key === k); return `${f?.label ?? k}: ${shown(f, x)}`; }).join(' · ') || '-';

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
          {party ? (
            <>
              <Txt bold color={colors.primary} style={styles.sectionTitle}>Contact</Txt>
              <FormFields fields={fields.filter((f) => !addressFields.includes(f))} values={v} onChange={set} />
              <Txt bold color={colors.primary} style={styles.sectionTitle}>Address</Txt>
              <FormFields fields={addressFields} values={v} onChange={set} pairs />
            </>
          ) : <FormFields fields={fields} values={v} onChange={set} />}
          <View style={styles.screenActions}>
            <Btn label="Save" loading={save.isPending} onPress={() => { setError(''); save.mutate(); }} />
            <Btn label="Cancel" kind="ghost" onPress={() => setEditing(null)} />
          </View>
        </Card>
      ) : null}

      <DataList rows={loadError ? [] : data} onPress={open} empty={`No ${meta.label.toLowerCase()} yet.`} cols={[
        { key: 'name', label: 'Name', flex: 2, primary: true, render: (r) => <Txt bold>{r.name ?? `#${r.id}`}</Txt> },
        ...(party ? [
          { key: 'phone', label: 'Phone', render: (r: any) => <Txt muted>{r.data?.phone || '-'}</Txt> },
          { key: 'location', label: 'Village / City', render: (r: any) => <Txt muted>{r.data?.location || '-'}</Txt> },
        ] : [{ key: 'details', label: 'Details', flex: 2, render: (r: any) => <Txt muted>{details(r)}</Txt> }]),
        { key: 'active', label: 'Status', render: (r) => (
          // inactive in caution yellow, so it stands out from the active ones; tapping switches it
          <Btn small kind={r.active ? 'ghost' : 'caution'} label={r.active ? 'Active' : 'Inactive'} onPress={() => toggle.mutate(r)} />) },
      ]} />
    </Screen>
  );
}
