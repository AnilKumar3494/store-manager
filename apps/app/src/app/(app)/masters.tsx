import React, { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_GST_PCT, MASTER_GROUPS, MASTER_KINDS, PRODUCT_TYPES, rawKey } from '@oilstore/shared';
import { api } from '@/lib/api';
import { DraftBanner, DraftLinks, useDraft } from '@/lib/drafts';
import { FormFields, useMasters, useValues, type FieldDef } from '@/lib/form';
import { colors, styles } from '@/lib/theme';
import { Badge, Banner, Btn, Card, Chips, DataList, Screen, Txt, errText, fmt, money, titleCase, type Col } from '@/lib/ui';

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

/** The group a list belongs to ('sales'), or null. */
const groupOf = (kind: string): string | null => (MASTER_KINDS.find((m) => m.kind === kind) as any)?.group ?? null;
/** The first row of chips: every list not in a group, and one chip per group where its first list stood. */
const topChips = MASTER_KINDS.flatMap((m) => {
  const g = groupOf(m.kind);
  if (!g) return [{ value: m.kind as string, label: m.label as string }];
  return MASTER_KINDS.find((x) => groupOf(x.kind) === g) === m ? [{ value: g, label: MASTER_GROUPS[g] }] : [];
});

/** Extra fields per list, on top of Name. All optional. Lists not named here have only a name. */
const extra: Record<string, FieldDef[]> = {
  material: [
    { key: 'unit', label: 'Unit', type: 'select', choices: choice(['kg', 'litre']) }, minStock,
    // what it costs to buy now: filled in as an intake entry's rate when the supplier has no earlier entry for it
    { key: 'price', label: 'Market price (₹)', type: 'number', hint: 'Per kg, what it costs to buy now. Filled in as the rate on a new intake entry when the supplier has no earlier one.' },
  ],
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
  // GST rates offered as chips on a sale line; the default one is filled in by itself
  gst: [
    { key: 'pct', label: 'GST %', type: 'number' },
    { key: 'default', label: 'Default', type: 'chips', choices: [{ value: 'yes', label: 'Default rate' }],
      hint: `Filled in on a new sale line when the product has no GST % of its own. None marked: ${DEFAULT_GST_PCT}% (edible oils).` },
  ],
  employee: [phone],
  location: [{ key: 'type', label: 'Type', type: 'select', choices: choice(['Warehouse', 'Storage bin', 'Oil tank']) }],
};

/**
 * Products as tidy cards: the name with its type, GST and minimum stock as small pills and "Made from …" under it,
 * then the selling price per unit. On a wide screen the same as table columns.
 */
const productCols = (materials: any[] | undefined): Col[] => [
  { key: 'name', label: 'Product', flex: 2, primary: true, render: (r) => {
    const d = r.data ?? {};
    const unit = d.unit ? ` ${d.unit === 'litre' ? 'L' : d.unit}` : '';
    const type = PRODUCT_TYPES.find((t) => t.value === d.product_type)?.label;
    const made = materials?.find((m) => String(m.id) === String(d.material_id))?.name;
    const pills = [
      type ? <Badge key="t" label={type} tone={d.product_type === 'oil' ? 'info' : 'neutral'} /> : null,
      d.gst_pct !== '' && d.gst_pct != null ? <Badge key="g" label={`GST ${fmt(d.gst_pct)}%`} /> : null,
      d.min_stock !== '' && d.min_stock != null ? <Badge key="m" label={`Min ${fmt(d.min_stock, 3)}${unit}`} tone="warn" /> : null,
    ].filter(Boolean);
    return (
      <View style={styles.productName}>
        <Txt bold>{r.name ?? `#${r.id}`}</Txt>
        {pills.length ? <View style={styles.badgeRow}>{pills}</View> : null}
        {made ? <Txt muted>Made from {made}</Txt> : null}
      </View>
    );
  } },
  { key: 'price', label: 'Selling price', min: 7, render: (r) => {
    const d = r.data ?? {};
    return d.price !== '' && d.price != null
      ? <Txt bold>{money(d.price)}<Txt muted> / {d.unit || 'unit'}</Txt></Txt>
      : <Txt muted>Not set</Txt>;
  } },
];

/**
 * Raw materials as tidy cards: the name with its unit and minimum stock as pills and the products made from it under
 * it, then what is in stock now (from the Stock page's figures), marked Low at or below the minimum.
 */
const materialCols = (products: any[] | undefined, stock: any[] | undefined): Col[] => [
  { key: 'name', label: 'Raw material', flex: 2, primary: true, render: (r) => {
    const d = r.data ?? {};
    const makes = (products ?? []).filter((p) => p.active && String(p.data?.material_id) === String(r.id)).map((p) => p.name);
    const pills = [
      d.unit ? <Badge key="u" label={d.unit} /> : null,
      d.min_stock !== '' && d.min_stock != null ? <Badge key="m" label={`Min ${fmt(d.min_stock, 3)}${d.unit ? ` ${d.unit}` : ''}`} tone="warn" /> : null,
    ].filter(Boolean);
    return (
      <View style={styles.productName}>
        <Txt bold>{r.name ?? `#${r.id}`}</Txt>
        {pills.length ? <View style={styles.badgeRow}>{pills}</View> : null}
        {makes.length ? <Txt muted>Makes {makes.join(' · ')}</Txt> : null}
      </View>
    );
  } },
  { key: 'price', label: 'Market price', min: 7, render: (r) => {
    const d = r.data ?? {};
    return d.price !== '' && d.price != null
      ? <Txt bold>{money(d.price)}<Txt muted> / {d.unit || 'kg'}</Txt></Txt>
      : <Txt muted>Not set</Txt>;
  } },
  { key: 'stock', label: 'In stock', min: 7, render: (r) => {
    const item = stock?.find((i) => i.item_key === rawKey(r.id));
    if (!stock) return <Txt muted>…</Txt>;
    const unit = item?.unit ?? r.data?.unit ?? '';
    const bal = Number(item?.balance ?? 0);
    return (
      <View style={styles.badgeRow}>
        <Txt bold color={bal < 0 ? colors.danger : undefined}>{fmt(bal, 3)}{unit ? <Txt muted> {unit}</Txt> : null}</Txt>
        {item?.low ? <Badge label="Low" tone="warn" /> : null}
      </View>
    );
  } },
];

export default function Masters() {
  const qc = useQueryClient();
  // ?kind=discount opens that list (links from other screens, e.g. a sale's discount hint)
  // ?edit=<id> or ?edit=new opens that item's form (the links to unsaved entries)
  const { kind: param, edit } = useLocalSearchParams<{ kind?: string; edit?: string }>();
  const known = (k?: string) => (MASTER_KINDS.some((m) => m.kind === k) ? k! : null);
  const [kind, setKind] = useState<string>(known(param) ?? 'material');
  useEffect(() => { const k = known(param); if (k) { setKind(k); setEditing(null); } }, [param]);
  const [editing, setEditing] = useState<any | null>(null); // the item being edited, {} for a new one, null = form closed
  const [v, set, setAll] = useValues<Record<string, any>>({});
  const [error, setError] = useState('');
  const { data, error: loadError } = useMasters(kind, true);
  // inactive items are hidden from the list until asked for (they are never deleted: records still use them)
  const [showInactive, setShowInactive] = useState(false);
  const inactive = (data ?? []).filter((x) => !x.active).length;
  const rows = showInactive ? data : data?.filter((x) => x.active);
  const meta = MASTER_KINDS.find((k) => k.kind === kind)!;
  const single = meta.single; // "GST rate" keeps its capitals
  const fields: FieldDef[] = [{ key: 'name', label: 'Name' }, ...(extra[kind] ?? [])];
  const party = PARTY.includes(kind); // customers and suppliers: form in two sections, list shows phone and village / city

  const formOf = (item: any) => ({ name: item.name ?? '', ...(item.data ?? {}) });
  const open = (item: any) => {
    setError('');
    setEditing(item);
    setAll(formOf(item));
  };
  useEffect(() => {
    if (!edit || !data) return;
    const item = edit === 'new' ? {} : data.find((x) => String(x.id) === edit);
    if (item) open(item);
    router.setParams({ edit: undefined });
  }, [edit, data]);

  // What is typed is kept until it is saved (lib/drafts), one draft per item (and one per list for a new one).
  // An item's base is how it stands in the list now, so a change made elsewhere since editing began is noticed.
  const current = editing?.id ? data?.find((x) => x.id === editing.id) ?? editing : editing;
  const draft = useDraft({
    key: editing ? `master:${kind}:${editing.id ?? 'new'}` : null, check: !!editing?.id,
    label: editing?.id ? `${single}: ${current?.name ?? `#${editing.id}`}` : `New ${single}`,
    href: `/masters?kind=${kind}&edit=${editing?.id ?? 'new'}`,
    value: v, base: current ? formOf(current) : undefined,
    apply: (x) => setAll(x),
    onDiscard: () => setEditing(null),
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ['masters'] });
  const save = useMutation({
    mutationFn: () => {
      const { name, ...data } = v;
      return editing?.id
        ? api(`/masters/${editing.id}`, { method: 'PUT', body: { name, data: { ...editing.data, ...data } } })
        : api('/masters', { body: { kind, name, data } });
    },
    onSuccess: () => { draft.clear(); refresh(); setEditing(null); },
    onError: (e) => setError(errText(e)),
  });
  const toggle = useMutation({
    mutationFn: (item: any) => api(`/masters/${item.id}`, { method: 'PUT', body: { active: !item.active } }),
    onSuccess: refresh,
    onError: (e) => setError(errText(e)),
  });

  const { data: materials } = useMasters('material', true); // to show "Made from" by name
  const { data: products } = useMasters('product', true); // a raw material's card names what is made from it
  const { data: stock } = useQuery({ queryKey: ['stock'], queryFn: () => api<any[]>('/stock'), enabled: kind === 'material' });
  /** What to show for one extra field: a material's name, a chip's label, or the value itself. */
  const shown = (f: FieldDef | undefined, x: any) => (f?.type === 'master'
    ? materials?.find((m) => String(m.id) === String(x))?.name ?? x
    : f?.choices?.find((c) => String(c.value) === String(x))?.label ?? x);
  /** "Unit: kg · Minimum stock level: 50" from an item's extra fields */
  const details = (r: any) => Object.entries(r.data ?? {})
    .filter(([, x]) => x !== '' && x != null)
    .map(([k, x]) => { const f = fields.find((d) => d.key === k); return `${f?.label ?? k}: ${shown(f, x)}`; }).join(' · ') || '-';

  const pick = (k: string) => { setKind(k); setEditing(null); setError(''); };

  return (
    // opening an item (or + Add) scrolls up to the form, which sits at the top
    <Screen title="Master data" subtitle="The lists other forms pick from. Nothing is required." scrollTop={editing}
      actions={<Btn label={`+ Add ${single}`} onPress={() => open({})} />}>
      {/* lists in a group (e.g. Sales) share one chip; a second row picks the list inside it */}
      <Chips value={groupOf(kind) ?? kind} onChange={(k) => pick(MASTER_GROUPS[k] ? MASTER_KINDS.find((m) => groupOf(m.kind) === k)!.kind : k)}
        options={topChips} />
      {groupOf(kind) ? (
        <Chips value={kind} onChange={pick}
          options={MASTER_KINDS.filter((m) => groupOf(m.kind) === groupOf(kind)).map((m) => ({ value: m.kind, label: m.label }))} />
      ) : null}

      {loadError ? <Banner tone="bad">{errText(loadError)}</Banner> : null}
      {error && !editing ? <Banner tone="bad">{error}</Banner> : null}
      {!editing ? <DraftLinks prefixes={[`master:${kind}:`]} /> : null}

      {editing ? (
        <Card style={styles.formCard}>
          <Txt bold>{titleCase(editing.id ? `Edit ${single}` : `New ${single}`)}</Txt>
          <DraftBanner draft={draft} />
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
            <Btn label="Cancel" kind="ghost" onPress={draft.discard} />
          </View>
        </Card>
      ) : null}

      {inactive ? (
        <View style={styles.badgeRow}>
          <Chips value={showInactive ? 'all' : 'active'} onChange={(x) => setShowInactive(x === 'all')}
            options={[{ value: 'active', label: 'Active' }, { value: 'all', label: `Show Inactive (${inactive})` }]} />
        </View>
      ) : null}
      <DataList rows={loadError ? [] : rows} onPress={open} empty={`No ${meta.label.toLowerCase()} yet.`} cols={kind === 'product' || kind === 'material' ? [
        ...(kind === 'product' ? productCols(materials) : materialCols(products, stock)),
        { key: 'active', label: 'Status', render: (r) => (
          <Btn small kind={r.active ? 'ghost' : 'caution'} label={r.active ? 'Active' : 'Inactive'} onPress={() => toggle.mutate(r)} />) },
      ] : [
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
