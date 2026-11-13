// Shared by the new-batch and detail screens of Production. Nothing is required.
import React from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { GRADES, batchMinutes, yieldPct } from '@oilstore/shared';
import { api } from './api';
import { FormFields, type FieldDef } from './form';
import { styles } from './theme';
import { Stat, fmt } from './ui';

const choice = (a: string[]) => a.map((x) => ({ value: x, label: x }));

export const productionFields: FieldDef[] = [
  { key: 'production_date', label: 'Production date', type: 'date' },
  { key: 'ganuga_id', label: 'Ganuga', type: 'master', master: 'ganuga' },
  { key: 'employee_id', label: 'Employee', type: 'master', master: 'employee' },
  { key: 'bull_id', label: 'Bull', type: 'master', master: 'bull' },
  { key: 'lot_id', label: 'Source lot (inward)', type: 'select', hint: 'The purchase the material came from. Fills material and grade if empty.' },
  { key: 'material_id', label: 'Raw material', type: 'master', master: 'material' },
  { key: 'grade', label: 'Grade', type: 'select', choices: choice(GRADES) },
  { key: 'input_qty_kg', label: 'Input quantity (kg)', type: 'number', hint: 'Taken out of raw material stock' },
  { key: 'input_moisture', label: 'Input moisture %', type: 'number' },
  { key: 'start_time', label: 'Start time', type: 'time' },
  { key: 'end_time', label: 'End time', type: 'time' },
  { key: 'oil_product_id', label: 'Oil product', type: 'master', master: 'product' },
  { key: 'oil_litres', label: 'Oil output (litres)', type: 'number', hint: 'Added to finished goods stock' },
  { key: 'cake_product_id', label: 'Oil cake product', type: 'master', master: 'product' },
  { key: 'cake_kg', label: 'Oil cake output (kg)', type: 'number', hint: 'Added to finished goods stock' },
  { key: 'wastage_kg', label: 'Material wastage (kg)', type: 'number', hint: 'For the record only. Does not change stock.' },
  { key: 'damage_qty', label: 'Damage quantity', type: 'number', hint: 'For the record only. To take damaged stock out, use Stock > Adjust.' },
  { key: 'damage_reason', label: 'Damage reason' },
  { key: 'remarks', label: 'Remarks', type: 'multiline' },
];

/** Form values from a saved batch (empty text where nothing is set). */
export const productionValues = (rec: any = {}) =>
  Object.fromEntries(productionFields.map((f) => [f.key, rec[f.key] ?? ''])) as Record<string, any>;

/** "4 h 30 min", or "-" when not known. */
export const duration = (mins: number | null | undefined) =>
  mins == null ? '-' : `${Math.floor(mins / 60)} h ${mins % 60} min`;

/** The input fields, with production time and yields shown live while typing. */
export function ProductionForm({ values, onChange }: { values: Record<string, any>; onChange: (key: string, v: any) => void }) {
  const { data: lots } = useQuery({ queryKey: ['inward', '', ''], queryFn: () => api<any[]>('/inward?from=&to=') });
  const fields = productionFields.map((f) => (f.key !== 'lot_id' ? f : {
    ...f,
    choices: (lots ?? []).map((l) => ({
      value: l.id as number,
      label: [l.lot_no ?? `#${l.id}`, l.material_name, l.grade].filter(Boolean).join(' · '),
    })),
  }));
  const change = (key: string, v: any) => {
    onChange(key, v);
    // picking a lot fills its material and grade, if those are still empty
    if (key === 'lot_id') {
      const lot = lots?.find((l) => String(l.id) === String(v));
      if (lot?.material_id != null && !values.material_id) onChange('material_id', lot.material_id);
      if (lot?.grade && !values.grade) onChange('grade', lot.grade);
    }
  };
  return (
    <>
      <FormFields fields={fields} values={values} onChange={change} />
      <View style={styles.statRow}>
        <Stat label="Total production time" value={duration(batchMinutes(values.start_time, values.end_time))} />
        <Stat label="Oil yield" value={fmt(yieldPct(values.oil_litres, values.input_qty_kg))} unit="L per 100 kg" />
        <Stat label="Oil cake yield" value={fmt(yieldPct(values.cake_kg, values.input_qty_kg))} unit="%" />
      </View>
    </>
  );
}
