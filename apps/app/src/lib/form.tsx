// Form building blocks. Nothing here is required or validated: every field may be left empty.
import React, { createContext, useContext, useState } from 'react';
import { Modal, Platform, Pressable, Text, View, type KeyboardTypeOptions } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MASTER_KINDS } from '@oilstore/shared';
import { api } from './api';
import { colors, styles } from './theme';
import { DateField, TimeField } from './pickers';
import { Banner, Btn, Card, Field, Input, StockPill, Txt, errText, titleCase, tones, type StockLevel, type Tone } from './ui';

export { DateField, TimeField };

// tone: the colour of its chip once picked. detail: shown at the right of its line in a 'list' field (e.g. a quantity);
// with detailTone it is a coloured pill (green = some left, red = none)
export interface Choice { value: string | number; label: string; tone?: Tone; detail?: string; detailTone?: Tone }

/**
 * The field the last save was refused for, and why: { field: 'moisture_pct', text: 'Moisture % is not a number: "abc"' }.
 * A screen provides it around its form; FormFields shows that field in red with the message under it.
 */
// line: which line of a form with lines (a sale's items), payment: which payment line of a new sale; both from 0
export interface BadField { field?: string; text?: string; line?: number; payment?: number }
export const BadFieldContext = createContext<BadField>({});

/**
 * Error state of one form. `show(e)` after a refused save (the server names the field in `field`),
 * `clear(key)` when a field changes: the red goes once that field is touched (`clear()` = always).
 */
export function useBadField() {
  const [bad, setBad] = useState<BadField>({});
  return {
    bad,
    show: (e: any) => setBad({
      field: e?.data?.field, text: errText(e), line: typeof e?.data?.line === 'number' ? e.data.line : undefined,
      payment: typeof e?.data?.payment === 'number' ? e.data.payment : undefined,
    }),
    clear: (key?: string) => setBad((b) => (key && b.field !== key ? b : {})),
  };
}

const ADD_NEW = '__add_new__';

/** A name as compared for "already in this list": case, spaces around it and doubled spaces inside ignored. */
const nameKey = (x: any) => String(x ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * A yellow warning for a name typed into a master data list, or null: no name yet, or the same name already in the
 * list (`items` = the whole list, inactive ones too; `exceptId` = the item being edited, which does not count).
 * Only a warning: the name saves either way.
 */
export function nameWarning(name: any, items: any[] | undefined, exceptId?: number | null): string | null {
  const key = nameKey(name);
  if (!key) return 'No name yet. It still saves, but it will be hard to find in lists and dropdowns.';
  const same = (items ?? []).filter((x) => x.id !== exceptId && nameKey(x.name) === key);
  if (!same.length) return null;
  const oldest = [...same].sort((x, y) => x.id - y.id); // the first one entered is the one people know
  const first = oldest.find((x) => x.active) ?? oldest[0];
  const more = same.length > 1 ? ` and ${same.length - 1} more` : '';
  return `Already in this list: ${String(first.name).trim()}${first.active ? '' : ' (inactive)'}${more}`;
}

/**
 * A small window over the form to add an item to a master data list by name, without leaving the form
 * (nothing typed so far is lost). `data` is stored with it (e.g. a product's type). Details can be
 * filled in later in Master data. Nothing is required: an empty name saves too.
 */
function AddMaster({ kind, data, open, onClose, onAdded }: {
  kind: string; data?: Record<string, any>; open: boolean; onClose: () => void; onAdded: (id: number) => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const single = MASTER_KINDS.find((k) => k.kind === kind)?.single ?? 'Item';
  const { data: items } = useMasters(kind, true, open); // the whole list, inactive too: to warn about a name already in it
  const warning = nameWarning(name, items);
  const close = () => { setName(''); setError(''); onClose(); };
  const save = useMutation({
    mutationFn: () => api('/masters', { body: { kind, name: name.trim(), data: data ?? {} } }),
    onSuccess: async (rec) => {
      await qc.invalidateQueries({ queryKey: ['masters'] }); // the dropdowns know the new item before it is picked
      onAdded(rec.id);
      close();
    },
    onError: (e) => setError(errText(e)),
  });
  const add = () => { setError(''); save.mutate(); };
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.modalBack} onPress={close}>
        {/* a tap inside the window must not close it */}
        <Pressable onPress={() => {}} style={styles.modalBox}>
          <Card style={styles.formCard}>
            <Txt bold>New {single}</Txt>
            {error ? <Banner tone="bad">{error}</Banner> : null}
            {/* in a grid like every form, so the field does not stretch to fill the window's height */}
            <View style={styles.formGrid}>
              <Input label="Name" value={name} onChangeText={setName} autoFocus onSubmitEditing={add} warn={!!warning}
                hint={warning ?? 'Saved to Master data and picked here. Add more details there later.'} />
            </View>
            <View style={styles.screenActions}>
              <Btn label="Add" loading={save.isPending} onPress={add} />
              <Btn label="Cancel" kind="ghost" onPress={close} />
            </View>
          </Card>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/**
 * Dropdown using the platform's own picker (Android dialog, iOS wheel, browser <select>).
 * `addNew`: a master data kind; the list then ends with "+ Add new…", which opens a small window to add one.
 */
export function SelectField({ label, hint, value, onChange, choices, placeholder = 'Select…', error, addNew, addData }: {
  label?: string; hint?: React.ReactNode; value?: string | number | null; onChange: (v: string | number) => void;
  choices: Choice[]; placeholder?: string; error?: string; addNew?: string; addData?: Record<string, any>;
}) {
  const web = Platform.OS === 'web';
  const [adding, setAdding] = useState(false);
  const picker = (
    <Picker selectedValue={String(value ?? '')} style={[web ? styles.input : styles.pickerNative, web && error ? styles.inputBad : null]}
      // the picker hands back text; give the caller the choice's own value (or '' for none)
      onValueChange={(v) => (v === ADD_NEW ? setAdding(true) : onChange(choices.find((c) => String(c.value) === String(v))?.value ?? ''))}>
      <Picker.Item label={placeholder} value="" />
      {choices.map((c) => <Picker.Item key={String(c.value)} label={c.label} value={String(c.value)} />)}
      {addNew ? <Picker.Item label="+ Add new…" value={ADD_NEW} /> : null}
    </Picker>
  );
  return (
    <Field label={label} hint={hint} error={error}>
      {web ? picker : <View style={[styles.pickerBox, error ? styles.inputBad : null]}>{picker}</View>}
      {addNew ? <AddMaster kind={addNew} data={addData} open={adding} onClose={() => setAdding(false)} onAdded={onChange} /> : null}
    </Field>
  );
}

/** One choice out of a few, shown as chips. The picked chip takes its own colour; tapping it again clears it. */
export function ChipField({ label, hint, value, onChange, choices, error }: {
  label?: string; hint?: React.ReactNode; value?: string | number | null; onChange: (v: string | number) => void; choices: Choice[]; error?: string;
}) {
  return (
    <Field label={label} hint={hint} error={error}>
      <View style={styles.chipField}>
        {choices.map((c) => {
          const on = String(c.value) === String(value ?? '');
          return (
            <Pressable key={String(c.value)} onPress={() => onChange(on ? '' : c.value)}
              style={[styles.chip, on && { backgroundColor: c.tone ? tones[c.tone][1] : colors.primary }]}>
              <Text style={[styles.chipLabel, { color: on ? colors.white : colors.text }]}>{titleCase(c.label)}</Text>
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
export function ListField({ label, hint, value, onChange, choices, error }: {
  label?: string; hint?: React.ReactNode; value?: string | number | null; onChange: (v: string | number) => void; choices: Choice[]; error?: string;
}) {
  return (
    <Field label={label} hint={hint} wide error={error}>
      <View style={styles.pickList}>
        {choices.map((c) => {
          const on = String(c.value) === String(value ?? '');
          return (
            <Pressable key={String(c.value)} onPress={() => onChange(on ? '' : c.value)}
              style={[styles.pickLine, on && styles.pickLineOn]}>
              <Text style={[styles.text, styles.pickName, on && styles.pickOn]}>{c.label}</Text>
              {c.detail && c.detailTone ? <StockPill compact level={{ tone: c.detailTone, label: c.detail }} />
                : c.detail ? <Text style={[styles.text, styles.pickOn]}>{c.detail}</Text> : null}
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
export function useMasters(kind: string, all = false, enabled = true) {
  return useQuery({
    queryKey: ['masters', kind, all],
    queryFn: () => api<any[]>(`/masters?kind=${kind}${all ? '&all=1' : ''}`),
    staleTime: 60_000,
    enabled,
  });
}

/** Dropdown filled from a master data list, ending with "+ Add new…". The value is the item's id. */
export function MasterSelect({ kind, label, hint, value, onChange, error }: {
  kind: string; label?: string; hint?: React.ReactNode; value?: string | number | null; onChange: (v: string | number) => void; error?: string;
}) {
  const { data } = useMasters(kind);
  const choices = (data ?? []).map((m) => ({ value: m.id as number, label: (m.name as string) ?? `#${m.id}` }));
  return <SelectField label={label} hint={hint} value={value} onChange={onChange} choices={choices} error={error} addNew={kind} />;
}

export interface FieldDef {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'time' | 'select' | 'chips' | 'list' | 'master' | 'multiline';
  choices?: Choice[]; // for type 'select', 'chips' and 'list'
  master?: string;    // for type 'master': which list, e.g. 'supplier'. On a 'select': adds "+ Add new…" for that list
  addData?: Record<string, any>; // stored with an item added through "+ Add new…" (e.g. a product's type)
  hint?: React.ReactNode;
  warn?: boolean;     // the hint is a caution, shown in yellow (text and date fields)
  placeholder?: string;
  now?: boolean;      // for type 'time': a "Now" button that fills in the device's current time
  keyboard?: KeyboardTypeOptions; // for text fields: which keypad a phone opens (the value stays plain text)
  stock?: StockLevel | null; // for number fields: how much there is, as a coloured pill under the box
}

/**
 * Renders a list of fields in a grid that wraps: one column on phones, several on wide screens.
 * `pairs` keeps the fields together two by two, so each pair stays on one row (e.g. a product and its quantity).
 */
export function FormFields({ fields, values, onChange, pairs }: {
  fields: FieldDef[]; values: Record<string, any>; onChange: (key: string, v: any) => void; pairs?: boolean;
}) {
  const bad = useContext(BadFieldContext);
  const one = (f: FieldDef) => {
    const v = values[f.key] ?? '';
    const set = (x: any) => onChange(f.key, x);
    const error = bad.field === f.key ? bad.text : undefined;
    if (f.type === 'date') return <DateField key={f.key} label={f.label} hint={f.hint} value={v} onChange={set} error={error} warn={f.warn} />;
    if (f.type === 'time') return <TimeField key={f.key} label={f.label} hint={f.hint} value={v} onChange={set} now={f.now} error={error} />;
    if (f.type === 'master') return <MasterSelect key={f.key} kind={f.master ?? ''} label={f.label} hint={f.hint} value={v} onChange={set} error={error} />;
    if (f.type === 'chips') return <ChipField key={f.key} label={f.label} hint={f.hint} value={v} choices={f.choices ?? []} onChange={set} error={error} />;
    if (f.type === 'list') return <ListField key={f.key} label={f.label} hint={f.hint} value={v} choices={f.choices ?? []} onChange={set} error={error} />;
    if (f.type === 'select') return (
      <SelectField key={f.key} label={f.label} hint={f.hint} value={v} choices={f.choices ?? []} onChange={set}
        placeholder={f.placeholder} error={error} addNew={f.master} addData={f.addData} />
    );
    return (
      <Input key={f.key} label={f.label} hint={f.hint} value={String(v)} onChangeText={set} placeholder={f.placeholder} error={error} warn={f.warn} stock={f.stock}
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
