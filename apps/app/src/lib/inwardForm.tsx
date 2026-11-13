// Shared by the new-entry and detail screens of Inward. Nothing is required.
import React from 'react';
import { View } from 'react-native';
import { GRADES, MATERIAL_TYPES, QUALITY_STATUSES, inwardNet, inwardTotal } from '@oilstore/shared';
import { FormFields, useMasters, type FieldDef } from './form';
import { styles } from './theme';
import { Stat, fmt, money } from './ui';

const choice = (a: string[]) => a.map((x) => ({ value: x, label: x }));

export const inwardFields: FieldDef[] = [
  { key: 'purchase_date', label: 'Purchase date', type: 'date' },
  { key: 'invoice_no', label: 'Purchase invoice no.' },
  { key: 'material_id', label: 'Raw material', type: 'master', master: 'material' },
  { key: 'material_type', label: 'Material type', type: 'select', choices: choice(MATERIAL_TYPES) },
  { key: 'grade', label: 'Grade', type: 'select', choices: choice(GRADES) },
  { key: 'qty_kg', label: 'Quantity purchased (kg)', type: 'number' },
  { key: 'moisture_pct', label: 'Moisture %', type: 'number' },
  { key: 'rate_per_kg', label: 'Rate per kg (₹)', type: 'number' },
  { key: 'supplier_id', label: 'Supplier', type: 'master', master: 'supplier' },
  { key: 'supplier_location', label: 'Supplier location' },
  { key: 'vehicle_no', label: 'Vehicle number' },
  { key: 'gross_kg', label: 'Gross weight (kg)', type: 'number' },
  { key: 'tare_kg', label: 'Tare weight (kg)', type: 'number' },
  { key: 'net_kg', label: 'Net weight (kg)', type: 'number', hint: 'Leave empty to use gross - tare, or the quantity' },
  { key: 'quality_status', label: 'Quality status', type: 'select', choices: choice(QUALITY_STATUSES), hint: 'Only Accepted adds to stock' },
  { key: 'location_id', label: 'Storage location', type: 'master', master: 'location' },
  { key: 'remarks', label: 'Remarks', type: 'multiline' },
];

/** Form values from a saved entry (empty text where nothing is set). */
export const inwardValues = (rec: any = {}) =>
  Object.fromEntries(inwardFields.map((f) => [f.key, rec[f.key] ?? ''])) as Record<string, any>;

/** The 16 input fields, with net weight and total value shown live while typing. */
export function InwardForm({ values, onChange }: { values: Record<string, any>; onChange: (key: string, v: any) => void }) {
  const { data: suppliers } = useMasters('supplier');
  const change = (key: string, v: any) => {
    onChange(key, v);
    // picking a supplier fills its village / city, if that is still empty
    if (key === 'supplier_id' && !values.supplier_location) {
      const loc = suppliers?.find((s) => String(s.id) === String(v))?.data?.location;
      if (loc) onChange('supplier_location', loc);
    }
  };
  return (
    <>
      <FormFields fields={inwardFields} values={values} onChange={change} />
      <View style={styles.statRow}>
        <Stat label="Net weight" value={fmt(inwardNet(values), 3)} unit="kg" />
        <Stat label="Total purchase value" value={money(inwardTotal(values))} />
      </View>
    </>
  );
}
