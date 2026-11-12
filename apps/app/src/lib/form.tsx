import React, { useState } from 'react';
import { FlatList, Modal, Pressable, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { colors, radius, space } from './theme';
import { Btn, Input, Txt } from './ui';

export interface Choice { value: string | number; label: string }

export interface FieldDef {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'time' | 'select' | 'master' | 'multiline';
  master?: string;        // master kind for type 'master'
  choices?: Choice[];     // for type 'select' (or computed lists)
  hint?: string;
  placeholder?: string;
}

export function useMasters(kind: string, all = false) {
  return useQuery({
    queryKey: ['masters', kind, all],
    queryFn: () => api<any[]>(`/masters?kind=${kind}${all ? '&all=1' : ''}`),
    staleTime: 60_000,
  });
}

function SelectField({ label, value, onChange, choices, hint }: {
  label: string; value: any; onChange: (v: any) => void; choices: Choice[]; hint?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const current = choices.find((c) => String(c.value) === String(value ?? ''));
  const list = choices.filter((c) => c.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <View style={{ gap: 4, flexGrow: 1, flexBasis: 220 }}>
      <Txt muted size={13}>{label}</Txt>
      <Pressable onPress={() => { setQ(''); setOpen(true); }}
        style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, minHeight: 42, justifyContent: 'center', backgroundColor: '#fff' }}>
        <Txt color={current ? colors.text : '#9AA59D'}>{current ? current.label : 'Select…'}</Txt>
      </Pressable>
      {hint ? <Txt muted size={12}>{hint}</Txt> : null}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: '#0008', justifyContent: 'center', alignItems: 'center', padding: space.lg }}>
          <Pressable onPress={() => {}} style={{ backgroundColor: '#fff', borderRadius: radius, padding: space.lg, width: '100%', maxWidth: 440, maxHeight: '80%', gap: space.sm }}>
            <Txt bold size={17}>{label}</Txt>
            {choices.length > 8 ? (
              <TextInput value={q} onChangeText={setQ} placeholder="Search" autoFocus
                style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10, fontSize: 15 }} />
            ) : null}
            <FlatList data={list} keyExtractor={(c) => String(c.value)}
              ListEmptyComponent={<Txt muted>No options. Add them under Masters.</Txt>}
              renderItem={({ item }) => (
                <Pressable onPress={() => { onChange(item.value); setOpen(false); }}
                  style={{ paddingVertical: 12, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: colors.border,
                    backgroundColor: String(item.value) === String(value ?? '') ? colors.chip : undefined }}>
                  <Txt>{item.label}</Txt>
                </Pressable>
              )} />
            <View style={{ flexDirection: 'row', gap: space.sm, justifyContent: 'flex-end' }}>
              <Btn label="Clear" kind="ghost" small onPress={() => { onChange(''); setOpen(false); }} />
              <Btn label="Close" small onPress={() => setOpen(false)} />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function MasterSelect({ f, value, onChange }: { f: FieldDef; value: any; onChange: (v: any) => void }) {
  const { data } = useMasters(f.master!);
  const choices = (data ?? []).map((m) => ({ value: m.id, label: m.name ?? `#${m.id}` }));
  return <SelectField label={f.label} value={value} onChange={onChange} choices={choices} hint={f.hint} />;
}

export function FormFields({ fields, values, onChange }: {
  fields: FieldDef[]; values: Record<string, any>; onChange: (key: string, v: any) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
      {fields.map((f) => {
        const v = values[f.key] ?? '';
        if (f.type === 'master') return <MasterSelect key={f.key} f={f} value={v} onChange={(x) => onChange(f.key, x)} />;
        if (f.type === 'select') return <SelectField key={f.key} label={f.label} value={v} choices={f.choices ?? []} hint={f.hint} onChange={(x) => onChange(f.key, x)} />;
        return (
          <View key={f.key} style={{ flexGrow: 1, flexBasis: f.type === 'multiline' ? '100%' : 220 }}>
            <Input label={f.label} value={String(v)} onChangeText={(x) => onChange(f.key, x)}
              keyboardType={f.type === 'number' ? 'decimal-pad' : 'default'}
              multiline={f.type === 'multiline'} numberOfLines={f.type === 'multiline' ? 3 : 1}
              placeholder={f.placeholder ?? (f.type === 'date' ? 'YYYY-MM-DD' : f.type === 'time' ? 'HH:MM' : undefined)}
              style={f.type === 'multiline' ? { minHeight: 70, textAlignVertical: 'top' } : undefined} />
            {f.hint ? <Txt muted size={12} style={{ marginTop: 3 }}>{f.hint}</Txt> : null}
          </View>
        );
      })}
    </View>
  );
}

export function useValues<T extends Record<string, any>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const set = (k: string, v: any) => setValues((p) => ({ ...p, [k]: v }));
  return [values, set, setValues] as const;
}
