// Shared by the new-batch and detail screens of Production. Nothing is required.
import React from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { GRADES, batchMinutes, cleanNumber, rawKey, yieldPct } from '@oilstore/shared';
import { api } from './api';
import { FormFields, useMasters, type Choice, type FieldDef } from './form';
import { Photos } from './photos';
import { colors, styles } from './theme';
import { Stat, Txt, fmt, toYmd, today } from './ui';

const choice = (a: string[]) => a.map((x) => ({ value: x, label: x }));

// The form's five sections. Each is sized to fill its rows evenly: four, two or three fields across.
export const batchFields: FieldDef[] = [
  { key: 'production_date', label: 'Production date', type: 'date' },
  { key: 'ganuga_id', label: 'Ganuga', type: 'master', master: 'ganuga' },
  { key: 'employee_id', label: 'Employee', type: 'master', master: 'employee' },
  { key: 'bull_id', label: 'Bull', type: 'master', master: 'bull' },
];

// The raw material comes first: the lots and the products offered after it follow from it.
export const inputFields: FieldDef[] = [
  { key: 'material_id', label: 'Raw material', type: 'master', master: 'material', hint: 'Picks its oldest lot and its products for you' },
  { key: 'grade', label: 'Grade', type: 'select', choices: choice(GRADES) },
  // a list, not a dropdown: lot names are long, and the quantity left must stay visible on a phone
  { key: 'lot_id', label: 'Source lot (intake)', type: 'list' },
  { key: 'input_qty_kg', label: 'Input quantity (kg)', type: 'number', hint: 'Taken out of raw material stock' },
  { key: 'input_moisture', label: 'Production moisture %', type: 'number', hint: 'Measured at production, before crushing' },
];

export const timeFields: FieldDef[] = [
  { key: 'start_time', label: 'Start time', type: 'time', now: true },
  { key: 'end_time', label: 'End time', type: 'time', now: true },
];

// each product sits beside its quantity
export const outputFields: FieldDef[] = [
  { key: 'oil_product_id', label: 'Oil product', type: 'select' },
  { key: 'oil_litres', label: 'Oil output (litres)', type: 'number', hint: 'Added to finished goods stock' },
  { key: 'cake_product_id', label: 'Oil cake product', type: 'select' },
  { key: 'cake_kg', label: 'Oil cake output (kg)', type: 'number', hint: 'Added to finished goods stock' },
];

export const wastageFields: FieldDef[] = [
  { key: 'wastage_kg', label: 'Material wastage (kg)', type: 'number' },
  { key: 'damage_qty', label: 'Damage quantity', type: 'number' },
  { key: 'damage_reason', label: 'Damage reason' },
  { key: 'remarks', label: 'Remarks', type: 'multiline' },
];

const productionFields = [...batchFields, ...inputFields, ...timeFields, ...outputFields, ...wastageFields];

/**
 * Form values from a saved batch (empty text where nothing is set). Start and end show the clock time
 * as it was typed, so they always agree with the production date, whatever time zone the device is in.
 */
export const productionValues = (rec: any = {}) =>
  Object.fromEntries(productionFields.map((f) => [f.key, rec[f.key] ?? ''])) as Record<string, any>;

/** Minutes since midnight of an HH:MM text, or null. */
const minutes = (hm: any) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hm ?? ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** A clock time on a day as the moment it is on this device, written in UTC (ISO text). '' when there is no time. */
const moment = (ymd: string, hm: any, plusDays = 0): string => {
  const d = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(ymd);
  const t = minutes(hm);
  if (!d || t == null) return '';
  const at = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]) + plusDays, 0, t);
  return Number.isNaN(at.getTime()) ? '' : at.toISOString();
};

/**
 * What is sent to the server: the form values, plus the start and end as real moments (started_at /
 * ended_at), which the database keeps in UTC. The moment is the clock time on this device, on the
 * production date (no date: the day the batch was entered, today for a new one). An end before the
 * start is on the next day. `saved` is the batch as stored: a time that was not touched keeps the
 * moment it was saved with, so re-saving from a device in another time zone cannot shift it.
 */
export function batchBody(v: Record<string, any>, saved?: any) {
  const ymd = v.production_date || (saved?.created_at ? toYmd(new Date(saved.created_at)) : today());
  const a = minutes(v.start_time), b = minutes(v.end_time);
  const kept = (k: string) => !!saved && String(saved[k] ?? '') === String(v[k] ?? '');
  const keepStart = kept('production_date') && kept('start_time');
  const body: Record<string, any> = { ...v };
  if (!keepStart) body.started_at = moment(ymd, v.start_time);
  if (!(keepStart && kept('end_time'))) body.ended_at = moment(ymd, v.end_time, a != null && b != null && b < a ? 1 : 0);
  return body;
}

/** "4 h 30 min", or "-" when not known. */
export const duration = (mins: number | null | undefined) =>
  mins == null ? '-' : `${Math.floor(mins / 60)} h ${mins % 60} min`;

const set = (v: any) => v !== '' && v != null;
const same = (a: any, b: any) => set(a) && String(a) === String(b);

/**
 * The input fields, with production time and yields shown live while typing.
 * `saved` is the batch as it is stored (detail screen), used to name its lot when that lot has no stock left.
 */
export function ProductionForm({ values, onChange, saved, files, onFiles }: {
  values: Record<string, any>; onChange: (key: string, v: any) => void; saved?: any;
  files: any[]; onFiles: (files: any[]) => void; // the batch's photos (moisture meter)
}) {
  const { data: stock } = useQuery({ queryKey: ['stock'], queryFn: () => api<any[]>('/stock'), staleTime: 0 });
  const { data: products } = useMasters('product', true);

  // Lots that still hold stock, oldest first, per raw material (from the Stock page's own figures)
  const raw = (stock ?? []).filter((i) => i.group === 'raw');
  const item = raw.find((i) => i.item_key === rawKey(values.material_id));
  const lotsOf = (materialId: any): any[] => raw.find((i) => i.item_key === rawKey(materialId))?.lots ?? [];
  const owner = (lotId: any) => raw.find((i) => (i.lots ?? []).some((l: any) => same(l.lot_id, lotId)));
  const left = (l: any, unit?: string) => `${fmt(l.balance, 3)} ${unit ?? 'kg'} left`;

  // With a material: its lots. Without one: every lot, under its full name.
  const lotChoices: Choice[] = set(values.material_id)
    ? lotsOf(values.material_id).map((l) => ({ value: l.lot_id, label: l.short_name, detail: left(l, item?.unit) }))
    : raw.flatMap((i) => (i.lots ?? []).map((l: any) => ({ value: l.lot_id, label: l.lot_name ?? l.short_name, detail: left(l, i.unit) })));
  // The batch's own lot stays in the list when it is used up, or belongs to another material
  if (stock && set(values.lot_id) && !lotChoices.some((c) => same(c.value, values.lot_id))) {
    const o = owner(values.lot_id);
    const l = o?.lots.find((x: any) => same(x.lot_id, values.lot_id));
    const name = same(saved?.lot_id, values.lot_id) ? saved.lot_name ?? saved.lot_no : null;
    lotChoices.push(l
      ? { value: l.lot_id, label: l.lot_name ?? l.short_name, detail: left(l, o.unit) }
      : { value: values.lot_id, label: name ?? `Lot #${values.lot_id}`, detail: 'None left' });
  }
  const picked = owner(values.lot_id)?.lots.find((l: any) => same(l.lot_id, values.lot_id));

  // Products: only the ones that fit the material and the kind (oil / oil cake). A product with
  // nothing set in master data fits everything, so nothing is hidden by accident.
  const fits = (p: any, type: string) => {
    const d = p.data ?? {};
    if (set(d.product_type) && d.product_type !== type) return false;
    return !(set(values.material_id) && set(d.material_id) && !same(d.material_id, values.material_id));
  };
  const productChoices = (type: string, current: any): Choice[] => (products ?? [])
    .filter((p) => same(p.id, current) || (p.active && fits(p, type)))
    .map((p) => ({ value: p.id as number, label: (p.name as string) ?? `#${p.id}` }));
  /** The one product of this kind made from this material; '' when none or several are set up. */
  const only = (type: string, materialId: any) => {
    const m = (products ?? []).filter((p) => p.active && p.data?.product_type === type && same(p.data?.material_id, materialId));
    return m.length === 1 ? m[0].id : '';
  };

  // What the picked lot holds before and after this batch. On a saved batch the lot's figure already has this
  // batch's own earlier use taken out, so that is added back first (its stock rows against this lot).
  const lotHint = ((): Partial<FieldDef> | null => {
    if (!stock || !set(values.lot_id)) return null;
    const unit = owner(values.lot_id)?.unit || 'kg';
    const taken = -(saved?.ledger ?? [])
      .filter((r: any) => String(r.item_key).startsWith('raw:') && same(r.lot_id, values.lot_id))
      .reduce((s: number, r: any) => s + Number(r.qty_delta), 0);
    const before = Math.round(((picked?.balance ?? 0) + taken) * 1000) / 1000; // a lot not listed has none left
    const input = Number(cleanNumber(values.input_qty_kg));
    if (!set(values.input_qty_kg) || !Number.isFinite(input)) return { hint: `This lot has ${fmt(before, 3)} ${unit} left` };
    const after = Math.round((before - input) * 1000) / 1000;
    return after < 0
      ? { hint: `This lot has ${fmt(before, 3)} ${unit} left: ${fmt(-after, 3)} ${unit} more than it holds`, warn: true }
      : { hint: `This lot has ${fmt(before, 3)} ${unit} left · ${fmt(after, 3)} ${unit} after this batch` };
  })();
  // a product added from this form with "+ Add new…" is set up to fit: its type, and the batch's material
  const newProduct = (type: string) => ({ product_type: type, ...(set(values.material_id) ? { material_id: values.material_id } : {}) });

  // the fields of a section, with the choices and hints that depend on what is picked
  const live = (list: FieldDef[]) => list.map((f): FieldDef => {
    if (f.key === 'lot_id') {
      return {
        ...f, choices: lotChoices,
        hint: lotChoices.length
          ? 'The purchase it came from. Tap another lot to change it, or the picked one again for no lot.'
          : set(values.material_id) ? 'No lot of this material has stock left.' : 'No lot has stock left.',
      };
    }
    if (f.key === 'input_qty_kg' && lotHint) return { ...f, ...lotHint };
    // the lot's intake reading, to compare with; it is not filled in
    if (f.key === 'input_moisture' && picked?.moisture_pct != null) {
      return { ...f, hint: `Measured at production. This lot was ${fmt(picked.moisture_pct)}% at intake.` };
    }
    if (f.key === 'oil_product_id') return { ...f, choices: productChoices('oil', values.oil_product_id), master: 'product', addData: newProduct('oil') };
    if (f.key === 'cake_product_id') return { ...f, choices: productChoices('cake', values.cake_product_id), master: 'product', addData: newProduct('cake') };
    return f;
  });
  const section = (list: FieldDef[], pairs = false) => <FormFields fields={live(list)} values={values} onChange={change} pairs={pairs} />;

  const change = (key: string, v: any) => {
    const patch: Record<string, any> = { [key]: v };
    // the products follow the material: the one that fits is filled in, one made from another material is taken out
    const productsFor = (materialId: any) => {
      for (const [k, type] of [['oil_product_id', 'oil'], ['cake_product_id', 'cake']]) {
        const one = only(type, materialId);
        const cur = products?.find((p) => same(p.id, values[k]));
        if (one !== '') patch[k] = one;
        else if (set(cur?.data?.material_id) && !same(cur.data.material_id, materialId)) patch[k] = '';
      }
    };
    // moisture is never copied from intake: the batch records its own reading at production
    if (key === 'material_id') {
      // its oldest lot that still holds stock, and that lot's grade
      const lot = set(v) ? lotsOf(v)[0] : undefined;
      patch.lot_id = lot?.lot_id ?? '';
      if (lot?.grade) patch.grade = lot.grade;
      if (set(v)) productsFor(v);
    }
    if (key === 'lot_id' && set(v)) {
      // a lot brings its material and grade with it
      const o = owner(v);
      const lot = o?.lots.find((l: any) => same(l.lot_id, v));
      if (o && !same(o.id, values.material_id)) { patch.material_id = o.id; productsFor(o.id); }
      if (lot?.grade) patch.grade = lot.grade;
    }
    for (const [k, x] of Object.entries(patch)) onChange(k, x);
  };

  return (
    <>
      <Txt bold color={colors.primary}>Batch Details</Txt>
      {section(batchFields, true)}

      <Txt bold color={colors.primary} style={styles.sectionTitle}>Raw Material Used</Txt>
      {section(inputFields)}
      {/* a field sizes itself for the form grid, so the photos sit in a grid of their own */}
      <View style={styles.formGrid}>
        <Photos base="/production/files" owner="batch_id" ownerId={saved?.id} kind="moisture" label="Moisture photo"
          hint="The moisture meter reading at production" files={files} onChange={onFiles} />
      </View>

      <Txt bold color={colors.primary} style={styles.sectionTitle}>Production Time</Txt>
      {section(timeFields)}

      <Txt bold color={colors.primary} style={styles.sectionTitle}>Output</Txt>
      {section(outputFields, true)}

      <Txt bold color={colors.primary} style={styles.sectionTitle}>Wastage and Remarks</Txt>
      <Txt muted>
        For the record only: wastage and damage do not change stock. To take damaged stock out, use{' '}
        <Text style={styles.link} accessibilityRole="link" onPress={() => router.push('/stock/adjust' as any)}>Stock &gt; Adjust</Text>.
      </Txt>
      {section(wastageFields)}
      <View style={styles.statRow}>
        <Stat label="Total production time" value={duration(batchMinutes(values.start_time, values.end_time))} />
        <Stat label="Oil yield" value={fmt(yieldPct(values.oil_litres, values.input_qty_kg))} unit="L per 100 kg" />
        <Stat label="Oil cake yield" value={fmt(yieldPct(values.cake_kg, values.input_qty_kg))} unit="%" />
      </View>
    </>
  );
}
