// Form building blocks. Nothing here is required or validated: every field may be left empty.
import React, { useState } from 'react';
import { Platform, View } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { styles } from './theme';
import { DateField, TimeField } from './pickers';
import { Field, Input } from './ui';

export { DateField, TimeField };

export interface Choice { value: string | number; label: string }

/** Dropdown using the platform's own picker (Android dialog, iOS wheel, browser <select>). */
export function SelectField({ label, hint, value, onChange, choices, placeholder = 'Select…' }: {
  label?: string; hint?: string; value?: string | number | null; onChange: (v: string | number) => void;
  choices: Choice[]; placeholder?: string;
}) {
  const web = Platform.OS === 'web';
  const picker = (
    <Picker selectedValue={String(value ?? '')} style={web ? styles.input : styles.pickerNative}
      // the picker hands back text; give the caller the choice's own value (or '' for none)
      onValueChange={(v) => onChange(choices.find((c) => String(c.value) === String(v))?.value ?? '')}>
      <Picker.Item label={placeholder} value="" />
      {choices.map((c) => <Picker.Item key={String(c.value)} label={c.label} value={String(c.value)} />)}
    </Picker>
  );
  return <Field label={label} hint={hint}>{web ? picker : <View style={styles.pickerBox}>{picker}</View>}</Field>;
}

export function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  return (
    <View style={styles.dateRange}>
      <DateField label="From" value={from} onChange={(v) => onChange(v, to)} />
      <DateField label="To" value={to} onChange={(v) => onChange(from, v)} />
    </View>
  );
}

export interface FieldDef {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'time' | 'select' | 'multiline';
  choices?: Choice[]; // for type 'select'
  hint?: string;
  placeholder?: string;
}

/** Renders a list of fields in a grid that wraps: one column on phones, several on wide screens. */
export function FormFields({ fields, values, onChange }: {
  fields: FieldDef[]; values: Record<string, any>; onChange: (key: string, v: any) => void;
}) {
  return (
    <View style={styles.formGrid}>
      {fields.map((f) => {
        const v = values[f.key] ?? '';
        const set = (x: any) => onChange(f.key, x);
        if (f.type === 'date') return <DateField key={f.key} label={f.label} hint={f.hint} value={v} onChange={set} />;
        if (f.type === 'time') return <TimeField key={f.key} label={f.label} hint={f.hint} value={v} onChange={set} />;
        if (f.type === 'select') return <SelectField key={f.key} label={f.label} hint={f.hint} value={v} choices={f.choices ?? []} onChange={set} />;
        return (
          <Input key={f.key} label={f.label} hint={f.hint} value={String(v)} onChangeText={set} placeholder={f.placeholder}
            keyboardType={f.type === 'number' ? 'decimal-pad' : 'default'}
            multiline={f.type === 'multiline'} wide={f.type === 'multiline'} />
        );
      })}
    </View>
  );
}

/** Form state: `const [values, set, setAll] = useValues({...})`, then `set('key', value)`. */
export function useValues<T extends Record<string, any>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const set = (k: string, v: any) => setValues((p) => ({ ...p, [k]: v }));
  return [values, set, setValues] as const;
}
