// Form building blocks. Nothing here is required or validated: every field may be left empty.
import React, { useState } from 'react';
import { Platform, Pressable, Text, View, type KeyboardTypeOptions } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { colors, styles } from './theme';
import { DateField, TimeField } from './pickers';
import { Field, Input, tones, type Tone } from './ui';

export { DateField, TimeField };

// tone: the colour of its chip once picked. detail: shown at the right of its line in a 'list' field (e.g. a quantity)
export interface Choice { value: string | number; label: string; tone?: Tone; detail?: string }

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

/** One choice out of a few, shown as chips. The picked chip takes its own colour; tapping it again clears it. */
export function ChipField({ label, hint, value, onChange, choices }: {
  label?: string; hint?: string; value?: string | number | null; onChange: (v: string | number) => void; choices: Choice[];
}) {
  return (
    <Field label={label} hint={hint}>
      <View style={styles.chipField}>
        {choices.map((c) => {
          const on = String(c.value) === String(value ?? '');
          return (
            <Pressable key={String(c.value)} onPress={() => onChange(on ? '' : c.value)}
              style={[styles.chip, on && { backgroundColor: c.tone ? tones[c.tone][1] : colors.primary }]}>
              <Text style={[styles.chipLabel, { color: on ? colors.white : colors.text }]}>{c.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </Field>
  );
}

/**
 * One choice out of a few, each on its own full line: the name wraps instead of being cut off, and
 * `detail` stays visible at the right. For choices too long for a dropdown. Tapping the picked line clears it.
 */
export function ListField({ label, hint, value, onChange, choices }: {
  label?: string; hint?: string; value?: string | number | null; onChange: (v: string | number) => void; choices: Choice[];
}) {
  return (
    <Field label={label} hint={hint} wide>
      <View style={styles.pickList}>
        {choices.map((c) => {
          const on = String(c.value) === String(value ?? '');
          return (
            <Pressable key={String(c.value)} onPress={() => onChange(on ? '' : c.value)}
              style={[styles.pickLine, on && styles.pickLineOn]}>
              <Text style={[styles.text, styles.pickName, on && styles.pickOn]}>{c.label}</Text>
              {c.detail ? <Text style={[styles.text, styles.pickOn]}>{c.detail}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    </Field>
  );
}

export function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  return (
    <View style={styles.dateRange}>
      <DateField label="From" value={from} onChange={(v) => onChange(v, to)} />
      <DateField label="To" value={to} onChange={(v) => onChange(from, v)} />
    </View>
  );
}

/** One master data list (e.g. 'supplier'). `all` also includes inactive items. */
export function useMasters(kind: string, all = false) {
  return useQuery({
    queryKey: ['masters', kind, all],
    queryFn: () => api<any[]>(`/masters?kind=${kind}${all ? '&all=1' : ''}`),
    staleTime: 60_000,
  });
}

/** Dropdown filled from a master data list. The value is the item's id. */
export function MasterSelect({ kind, label, hint, value, onChange }: {
  kind: string; label?: string; hint?: string; value?: string | number | null; onChange: (v: string | number) => void;
}) {
  const { data } = useMasters(kind);
  const choices = (data ?? []).map((m) => ({ value: m.id as number, label: (m.name as string) ?? `#${m.id}` }));
  return <SelectField label={label} hint={hint} value={value} onChange={onChange} choices={choices} />;
}

export interface FieldDef {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'time' | 'select' | 'chips' | 'list' | 'master' | 'multiline';
  choices?: Choice[]; // for type 'select', 'chips' and 'list'
  master?: string;    // for type 'master': which list, e.g. 'supplier'
  hint?: string;
  placeholder?: string;
  now?: boolean;      // for type 'time': a "Now" button that fills in the device's current time
  keyboard?: KeyboardTypeOptions; // for text fields: which keypad a phone opens (the value stays plain text)
}

/**
 * Renders a list of fields in a grid that wraps: one column on phones, several on wide screens.
 * `pairs` keeps the fields together two by two, so each pair stays on one row (e.g. a product and its quantity).
 */
export function FormFields({ fields, values, onChange, pairs }: {
  fields: FieldDef[]; values: Record<string, any>; onChange: (key: string, v: any) => void; pairs?: boolean;
}) {
  const one = (f: FieldDef) => {
    const v = values[f.key] ?? '';
    const set = (x: any) => onChange(f.key, x);
    if (f.type === 'date') return <DateField key={f.key} label={f.label} hint={f.hint} value={v} onChange={set} />;
    if (f.type === 'time') return <TimeField key={f.key} label={f.label} hint={f.hint} value={v} onChange={set} now={f.now} />;
    if (f.type === 'master') return <MasterSelect key={f.key} kind={f.master ?? ''} label={f.label} hint={f.hint} value={v} onChange={set} />;
    if (f.type === 'chips') return <ChipField key={f.key} label={f.label} hint={f.hint} value={v} choices={f.choices ?? []} onChange={set} />;
    if (f.type === 'list') return <ListField key={f.key} label={f.label} hint={f.hint} value={v} choices={f.choices ?? []} onChange={set} />;
    if (f.type === 'select') return <SelectField key={f.key} label={f.label} hint={f.hint} value={v} choices={f.choices ?? []} onChange={set} placeholder={f.placeholder} />;
    return (
      <Input key={f.key} label={f.label} hint={f.hint} value={String(v)} onChangeText={set} placeholder={f.placeholder}
        keyboardType={f.keyboard ?? (f.type === 'number' ? 'decimal-pad' : 'default')}
        multiline={f.type === 'multiline'} wide={f.type === 'multiline'} />
    );
  };
  if (!pairs) return <View style={styles.formGrid}>{fields.map(one)}</View>;
  // each pair is a small grid of its own, so its two fields fill it and fold to one column on a phone
  const two = fields.reduce<FieldDef[][]>((a, f, i) => (i % 2 ? a[a.length - 1].push(f) : a.push([f]), a), []);
  return (
    <View style={styles.formGrid}>
      {two.map((p) => <View key={p[0].key} style={styles.formPair}>{p.map(one)}</View>)}
    </View>
  );
}

/** Form state: `const [values, set, setAll] = useValues({...})`, then `set('key', value)`. */
export function useValues<T extends Record<string, any>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const set = (k: string, v: any) => setValues((p) => ({ ...p, [k]: v }));
  return [values, set, setValues] as const;
}
