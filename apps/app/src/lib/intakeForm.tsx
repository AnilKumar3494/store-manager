// Shared by the new-entry and detail screens of Raw material intake. Nothing is required.
import React, { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { View } from 'react-native';
import { GRADES, QUALITY_STATUSES, cleanNumber, intakeDiff, intakeNet, intakeTotal, measuredZero } from '@oilstore/shared';
import { api } from './api';
import { FormFields, useMasters, type FieldDef } from './form';
import { Photos } from './photos';
import { colors, styles } from './theme';
import { Stat, Txt, dateStr, fmt, money, statusTone, withLink } from './ui';

/** Invoice or moisture photos of an intake entry (a photo with no kind is an invoice). */
const IntakePhotos = (p: { intakeId?: string | number | null; kind: 'invoice' | 'moisture'; label: string; files: any[]; onChange: (f: any[]) => void }) => (
  <Photos base="/intake/files" owner="intake_id" ownerId={p.intakeId} kind={p.kind} fallback="invoice"
    label={p.label} files={p.files} onChange={p.onChange} />
);

const choice = (a: string[]) => a.map((x) => ({ value: x, label: x }));

export const purchaseFields: FieldDef[] = [
  { key: 'purchase_date', label: 'Purchase date', type: 'date' },
  { key: 'invoice_no', label: 'Invoice number' },
];

// The supplier comes first: picking one copies the rest of this section from that supplier's last intake.
export const materialFields: FieldDef[] = [
  { key: 'supplier_id', label: 'Supplier', type: 'master', master: 'supplier', hint: 'Fills the rest from this supplier\'s last intake' },
  { key: 'supplier_location', label: 'Supplier location' },
  { key: 'material_id', label: 'Raw material', type: 'master', master: 'material' },
  { key: 'grade', label: 'Grade', type: 'select', choices: choice(GRADES) },
  { key: 'rate_per_kg', label: 'Rate per kg (₹)', type: 'number' },
  { key: 'location_id', label: 'Storage location', type: 'master', master: 'location' },
];

// What a supplier's last intake fills in, and what a material's last purchase from that supplier fills in
const FROM_SUPPLIER = ['supplier_location', 'material_id', 'grade', 'rate_per_kg', 'location_id'];
const FROM_MATERIAL = ['grade', 'rate_per_kg'];

export const weightFields: FieldDef[] = [
  { key: 'qty_kg', label: 'Supplier weight (kg)', type: 'number', hint: 'What the supplier says was sent' },
  { key: 'net_kg', label: 'Measured weight (kg)', type: 'number', hint: 'What was weighed here. This is what goes to stock.' },
  { key: 'moisture_pct', label: 'Moisture %', type: 'number', hint: 'Sample reading at intake. Batches record their own moisture at production.' },
];

const isSet = (v: any) => v != null && String(v).trim() !== '';

/**
 * The weight fields, saying under Measured weight when the supplier weight will be used instead,
 * and warning (yellow, still saves) when a measured 0 would put 0 kg into stock.
 */
const weightFieldsFor = (values: Record<string, any>): FieldDef[] =>
  measuredZero(values)
    ? weightFields.map((f) => (f.key === 'net_kg'
      ? { ...f, warn: true, hint: '0 kg goes into stock. Leave it empty if it is not weighed yet: the supplier weight is then used.' } : f))
    : isSet(values.qty_kg) && !isSet(values.net_kg)
      ? weightFields.map((f) => (f.key === 'net_kg' ? { ...f, hint: 'Supplier weight will be used.' } : f))
      : weightFields;

// after the moisture photo
export const qualityFields: FieldDef[] = [
  { key: 'quality_status', label: 'Quality status', type: 'chips', hint: 'Only Accepted adds to stock',
    choices: QUALITY_STATUSES.map((x) => ({ value: x, label: x, tone: statusTone(x) })) },
  { key: 'remarks', label: 'Remarks', type: 'multiline' },
];

const intakeFields = [...purchaseFields, ...materialFields, ...weightFields, ...qualityFields];

/** Form values from a saved entry (empty text where nothing is set). */
export const intakeValues = (rec: any = {}) =>
  Object.fromEntries(intakeFields.map((f) => [f.key, rec[f.key] ?? ''])) as Record<string, any>;

const signed = (n: number | null) => (n == null ? '-' : (n > 0 ? '+' : '') + fmt(n, 3));

/** The three sections of the form, with the weights and the total value shown live while typing. */
export function IntakeForm({ values, onChange, intakeId, files, onFiles }: {
  values: Record<string, any>; onChange: (key: string, v: any) => void;
  intakeId?: string | number | null; files: any[]; onFiles: (files: any[]) => void;
}) {
  const { data: suppliers } = useMasters('supplier');
  const { data: materials } = useMasters('material');
  /** A raw material's market price per kg from Master data, as text for the form, or '' when it has none. */
  const market = (materialId: any) => {
    const n = cleanNumber(materials?.find((m) => same(m.id, materialId))?.data?.price);
    return typeof n === 'number' ? String(n) : '';
  };
  const [rateFromMarket, setRateFromMarket] = useState(false); // the rate shown was filled from the market price
  // earlier entries, newest first, to copy from
  const { data: recent } = useQuery({ queryKey: ['intake', 'recent'], queryFn: () => api<any[]>('/intake/recent'), staleTime: 60_000 });
  // fields this form filled in by itself, with the value it put there. A field the user changes leaves this list,
  // so picking another supplier or material replaces only what the form filled, never what was typed.
  const auto = useRef<Record<string, any>>({});
  const [copied, setCopied] = useState<any>(null); // the entry the supplier's details were copied from

  const same = (a: any, b: any) => isSet(a) && String(a) === String(b);
  const lastOf = (supplierId: any, materialId?: any) => (recent ?? []).find((r) =>
    !same(r.id, intakeId) && same(r.supplier_id, supplierId) && (materialId === undefined || same(r.material_id, materialId)));

  const change = (key: string, v: any) => {
    onChange(key, v);
    delete auto.current[key]; // typed or picked by the user: never replaced by itself
    // fill a field only while it is empty or still holds what the form put there
    const fill = (k: string, x: any) => {
      const mine = !isSet(values[k]) || (k in auto.current && same(auto.current[k], values[k]));
      if (!mine) return;
      const val = isSet(x) ? x : '';
      if (String(val) !== String(values[k] ?? '')) onChange(k, val);
      if (isSet(val)) auto.current[k] = val; else delete auto.current[k];
    };
    if (key === 'rate_per_kg') setRateFromMarket(false);
    // the rate: what this supplier charged last time, else the material's market price in Master data
    const rateOf = (last: any, materialId: any) => {
      const r = isSet(last?.rate_per_kg) ? last.rate_per_kg : market(materialId);
      setRateFromMarket(!isSet(last?.rate_per_kg) && isSet(r));
      return r;
    };
    if (key === 'supplier_id') {
      const last = isSet(v) ? lastOf(v) : undefined;
      setCopied(last ?? null);
      // its village / city from master data first, else where it was last time
      const loc = suppliers?.find((s) => same(s.id, v))?.data?.location;
      // the material the form ends up with: the user's own pick stays, else the one copied from the last entry
      const ownMaterial = isSet(values.material_id) && !('material_id' in auto.current && same(auto.current.material_id, values.material_id));
      const material = ownMaterial ? values.material_id : last?.material_id;
      for (const k of FROM_SUPPLIER) {
        fill(k, k === 'supplier_location' ? loc || last?.[k] : k === 'rate_per_kg' ? rateOf(last, material) : last?.[k]);
      }
    }
    if (key === 'material_id') {
      // another material: its grade and rate from the last time it came from this supplier (none = cleared, if the form
      // filled them); no earlier entry gives a rate: the material's market price
      const last = isSet(v) && isSet(values.supplier_id) ? lastOf(values.supplier_id, v) : undefined;
      for (const k of FROM_MATERIAL) fill(k, k === 'rate_per_kg' ? rateOf(last, v) : last?.[k]);
    }
  };
  const supplierHint = copied
    ? `Copied from its last intake (${dateStr(copied.purchase_date ?? copied.created_at)}, ${copied.lot_no}). Change anything that is different.`
    : undefined;
  const rateHint = rateFromMarket && isSet(values.rate_per_kg) && 'rate_per_kg' in auto.current
    ? withLink('Market price of this material', 'Change it in Master data > Raw Materials', '/masters?kind=material') : undefined;
  const fields = materialFields.map((f) => (f.key === 'supplier_id' && supplierHint ? { ...f, hint: supplierHint }
    : f.key === 'rate_per_kg' && rateHint ? { ...f, hint: rateHint } : f));
  const diff = intakeDiff(values);
  return (
    <>
      <Txt bold color={colors.primary}>Purchase Details</Txt>
      {/* a field sizes itself for the form grid, so the photos sit in a grid of their own */}
      <View style={styles.formGrid}>
        <IntakePhotos intakeId={intakeId} kind="invoice" label="Invoice image" files={files} onChange={onFiles} />
      </View>
      <FormFields fields={purchaseFields} values={values} onChange={change} />

      <Txt bold color={colors.primary} style={styles.sectionTitle}>Raw Material Details</Txt>
      <FormFields fields={fields} values={values} onChange={change} />

      <Txt bold color={colors.primary} style={styles.sectionTitle}>Weight Information</Txt>
      <FormFields fields={weightFieldsFor(values)} values={values} onChange={change} />
      <View style={styles.formGrid}>
        <IntakePhotos intakeId={intakeId} kind="moisture" label="Moisture photo" files={files} onChange={onFiles} />
      </View>
      <FormFields fields={qualityFields} values={values} onChange={change} />
      <View style={styles.statRow}>
        <Stat label="Difference (measured - supplier)" value={signed(diff)} unit="kg" tone={diff != null && diff < 0 ? 'bad' : undefined} />
        <Stat label="Weight for stock" value={fmt(intakeNet(values), 3)} unit="kg" />
        <Stat label="Total purchase value" value={money(intakeTotal(values))} />
      </View>
    </>
  );
}
