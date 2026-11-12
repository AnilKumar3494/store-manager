import React from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  useWindowDimensions, type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';
import { BREAKPOINT, colors, radius, space } from './theme';

export const useWide = () => useWindowDimensions().width >= BREAKPOINT;

export const fmt = (v: any, digits = 2): string => {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(v);
  if (Number.isNaN(n)) return String(v);
  return n.toLocaleString('en-IN', { maximumFractionDigits: digits });
};
export const money = (v: any) => (v === null || v === undefined ? '-' : '₹' + fmt(v));
export const today = () => new Date().toISOString().slice(0, 10);
export const dateStr = (v: any) => (v ? String(v).slice(0, 10) : '-');
export const dateTime = (v: any) => (v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '-');

export function Txt({ children, style, bold, muted, size, color, numberOfLines }: {
  children?: React.ReactNode; style?: StyleProp<TextStyle>; bold?: boolean; muted?: boolean;
  size?: number; color?: string; numberOfLines?: number;
}) {
  return (
    <Text numberOfLines={numberOfLines} style={[
      { color: muted ? colors.muted : colors.text, fontSize: size ?? 15 },
      bold && { fontWeight: '700' }, color ? { color } : null, style,
    ]}>{children}</Text>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Screen({ title, subtitle, actions, children }: {
  title: string; subtitle?: string; actions?: React.ReactNode; children: React.ReactNode;
}) {
  const wide = useWide();
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: wide ? space.xl : space.lg, paddingBottom: 96, alignItems: 'center' }}
      keyboardShouldPersistTaps="handled">
      <View style={{ width: '100%', maxWidth: 1180, gap: space.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.sm }}>
          <View style={{ flexShrink: 1 }}>
            <Txt size={wide ? 26 : 22} bold>{title}</Txt>
            {subtitle ? <Txt muted>{subtitle}</Txt> : null}
          </View>
          {actions ? <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>{actions}</View> : null}
        </View>
        {children}
      </View>
    </ScrollView>
  );
}

type BtnKind = 'primary' | 'ghost' | 'danger' | 'accent';
export function Btn({ label, onPress, kind = 'primary', small, disabled, loading, style }: {
  label: string; onPress?: () => void; kind?: BtnKind; small?: boolean; disabled?: boolean; loading?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg = { primary: colors.primary, ghost: 'transparent', danger: colors.danger, accent: colors.accent }[kind];
  const fg = kind === 'ghost' ? colors.primary : '#fff';
  return (
    <Pressable onPress={onPress} disabled={disabled || loading}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
        paddingVertical: small ? 7 : 11, paddingHorizontal: small ? 12 : 18 },
        kind === 'ghost' && { borderWidth: 1, borderColor: colors.primary }, style]}>
      {loading ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontWeight: '600', fontSize: small ? 13 : 15 }}>{label}</Text>}
    </Pressable>
  );
}

const tones = {
  ok: ['#DDF1E6', colors.ok], warn: ['#FBEBCF', colors.warn], bad: ['#F8DEDB', colors.danger],
  info: ['#E1ECF7', '#255A8F'], neutral: [colors.chip, colors.muted],
} as const;
export type Tone = keyof typeof tones;

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  const [bg, fg] = tones[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start' }}>
      <Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export const statusTone = (st?: string | null): Tone =>
  ({ Accepted: 'ok', posted: 'ok', approved: 'ok', Paid: 'ok', Pending: 'warn', pending: 'warn', Unpaid: 'bad',
     Partial: 'warn', Rejected: 'bad', rejected: 'bad', submitted: 'warn' } as Record<string, Tone>)[st ?? ''] ?? 'neutral';

export function Banner({ tone = 'info', children }: { tone?: Tone; children: React.ReactNode }) {
  const [bg, fg] = tones[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: radius, padding: space.md, gap: space.sm }}>
      {typeof children === 'string' ? <Text style={{ color: fg, fontWeight: '600' }}>{children}</Text> : children}
    </View>
  );
}

export function Stat({ label, value, unit, tone, onPress }: {
  label: string; value: React.ReactNode; unit?: string; tone?: Tone; onPress?: () => void;
}) {
  const fg = tone ? tones[tone][1] : colors.text;
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={[s.card, { flexGrow: 1, flexBasis: 150, minWidth: 140 }]}>
      <Txt muted size={13}>{label}</Txt>
      <Txt size={26} bold color={fg}>{value}<Txt muted size={13}> {unit}</Txt></Txt>
    </Pressable>
  );
}

export function Chips({ options, value, onChange }: {
  options: { value: string; label: string }[]; value: string; onChange: (v: string) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)}
          style={[s.chip, value === o.value && { backgroundColor: colors.primary }]}>
          <Text style={{ color: value === o.value ? '#fff' : colors.text, fontWeight: '600' }}>{o.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

export interface Col {
  key: string;
  label: string;
  render?: (row: any) => React.ReactNode;
  flex?: number;
  align?: 'left' | 'right';
  primary?: boolean; // used as the card title on phones
  hideOnPhone?: boolean;
}

/** A table on wide screens, a stack of cards on phones. */
export function DataList({ rows, cols, onPress, empty = 'Nothing here yet.' }: {
  rows: any[] | undefined; cols: Col[]; onPress?: (row: any) => void; empty?: string;
}) {
  const wide = useWide();
  if (!rows) return <ActivityIndicator style={{ margin: space.xl }} color={colors.primary} />;
  if (!rows.length) return <Card><Txt muted>{empty}</Txt></Card>;
  const cell = (c: Col, r: any) => (c.render ? c.render(r) : <Txt>{r[c.key] === null || r[c.key] === undefined || r[c.key] === '' ? '-' : String(r[c.key])}</Txt>);

  if (!wide) {
    const primary = cols.find((c) => c.primary) ?? cols[0];
    return (
      <View style={{ gap: space.sm }}>
        {rows.map((r, i) => (
          <Pressable key={r.id ?? r.item_key ?? i} onPress={onPress ? () => onPress(r) : undefined} style={s.card}>
            <View style={{ marginBottom: 4 }}>{cell(primary, r)}</View>
            {cols.filter((c) => c !== primary && !c.hideOnPhone).map((c) => (
              <View key={c.key} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 2 }}>
                <Txt muted size={13}>{c.label}</Txt>
                <View style={{ flexShrink: 1, alignItems: 'flex-end' }}>{cell(c, r)}</View>
              </View>
            ))}
          </Pressable>
        ))}
      </View>
    );
  }
  return (
    <View style={[s.card, { padding: 0, overflow: 'hidden' }]}>
      <View style={[s.tr, { backgroundColor: colors.primary }]}>
        {cols.map((c) => (
          <View key={c.key} style={{ flex: c.flex ?? 1, alignItems: c.align === 'right' ? 'flex-end' : 'flex-start' }}>
            <Txt bold size={13} color="#fff">{c.label}</Txt>
          </View>
        ))}
      </View>
      {rows.map((r, i) => (
        <Pressable key={r.id ?? r.item_key ?? i} onPress={onPress ? () => onPress(r) : undefined}
          style={({ hovered }: any) => [s.tr, { backgroundColor: hovered && onPress ? colors.chip : i % 2 ? colors.rowAlt : '#fff' }]}>
          {cols.map((c) => (
            <View key={c.key} style={{ flex: c.flex ?? 1, alignItems: c.align === 'right' ? 'flex-end' : 'flex-start' }}>{cell(c, r)}</View>
          ))}
        </Pressable>
      ))}
    </View>
  );
}

export function KV({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 5, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border }}>
      <Txt muted>{label}</Txt>
      <View style={{ flexShrink: 1, alignItems: 'flex-end' }}>{typeof value === 'string' || typeof value === 'number' ? <Txt>{value}</Txt> : value}</View>
    </View>
  );
}

export function Input(props: React.ComponentProps<typeof TextInput> & { label?: string }) {
  const { label, style, ...rest } = props;
  return (
    <View style={{ gap: 4, flexGrow: 1, flexBasis: 220 }}>
      {label ? <Txt muted size={13}>{label}</Txt> : null}
      <TextInput placeholderTextColor="#9AA59D" {...rest} style={[s.input, style]} />
    </View>
  );
}

export function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
      <Input label="From (YYYY-MM-DD)" value={from} onChangeText={(v) => onChange(v, to)} placeholder="any" />
      <Input label="To (YYYY-MM-DD)" value={to} onChangeText={(v) => onChange(from, v)} placeholder="any" />
    </View>
  );
}

export const errText = (e: any) => (e?.message as string) ?? 'Something went wrong';

const s = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius, padding: space.lg, borderWidth: 1, borderColor: colors.border, gap: 2 },
  btn: { borderRadius: 8, alignItems: 'center', justifyContent: 'center', minHeight: 40 },
  chip: { backgroundColor: colors.chip, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, paddingHorizontal: space.lg, gap: space.md },
  input: {
    borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 15, color: colors.text, backgroundColor: '#fff', minHeight: 42,
  },
});
