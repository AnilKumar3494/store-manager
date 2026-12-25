import React from 'react';
import {
  ActivityIndicator, Platform, Pressable, ScrollView, Text, TextInput, View,
  useWindowDimensions, type LayoutChangeEvent, type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';
import { router } from 'expo-router';
import { BATCH_STATUSES } from '@oilstore/shared';
import { BREAKPOINT, BREAKPOINT_FULL, colors, font, rem, size, space, styles } from './theme';

export const useWide = () => useWindowDimensions().width >= BREAKPOINT;
/** Sidebar layout but not much room: tablets held upright */
export const useTablet = () => { const w = useWindowDimensions().width; return w >= BREAKPOINT && w < BREAKPOINT_FULL; };

export const fmt = (v: any, digits = 2): string => {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(v);
  if (Number.isNaN(n)) return String(v);
  return n.toLocaleString('en-IN', { maximumFractionDigits: digits });
};
/** Headings in Title Case: "Oil by type" -> "Oil by Type". Small joining words stay lower case (except first), units in brackets are left as written. */
const SMALL = new Set(['a', 'an', 'and', 'or', 'of', 'by', 'in', 'on', 'to', 'the', 'per', 'for', 'at', 'from', 'vs', 'x']);
// units stay as written wherever they stand ("500 ml", "Min 50 kg", "₹80 / kg")
const UNITS = new Set(['ml', 'kg', 'g', 'l', 'mm', 'cm', 'km', 'hr', 'hrs', 'min', 'pcs']);
/**
 * Title Case for labels, buttons, chips, badges and headings: every word starts with a capital, except small joining
 * words (not first), units, and anything that is not a plain word (e-mail, web address, number).
 * The rest of each word is left as written, so GST, UPI, SI-0003 stay as they are. Not for sentences (hints, notes).
 */
export const titleCase = (s: any): any => (typeof s !== 'string' ? s : s.split(' ').map((w, i) => {
  const bare = w.replace(/[^\p{L}]/gu, '').toLowerCase();
  if (/[@/.]\p{L}/u.test(w) || UNITS.has(bare) || (i > 0 && SMALL.has(bare))) return w;
  return w.replace(/^([^\p{L}\p{N}]*)(\p{Ll})/u, (_, lead, c) => lead + c.toUpperCase()); // after a "+" or "₹", never after a digit ("3rd")
}).join(' '));
/** "₹6,435", "₹93.30": whole rupees without paise, otherwise always two digits of paise. */
export const money = (v: any) => {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(v);
  if (Number.isNaN(n)) return String(v);
  return (n < 0 ? '-\u2060₹' : '₹') + Math.abs(n).toLocaleString('en-IN', Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
const pad2 = (n: number) => String(n).padStart(2, '0');
/** Date -> 'YYYY-MM-DD' in the device's own time zone */
export const toYmd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** Date -> 'HH:MM' (24 hour) in the device's own time zone */
export const toHm = (d: Date) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
export const today = () => toYmd(new Date());
export const dateStr = (v: any) => (v ? String(v).slice(0, 10) : '-');
/** "13 Nov 2026" from YYYY-MM-DD. */
export const dateLong = (v: any) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '-');
export const dateTime = (v: any) => (v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '-');
/**
 * Who saved a record (dev-logins), from `who` on a detail response: " by Ravi · last changed by Asha, 24 Dec 2026, 3:10 pm".
 * Saves made before logins have no name: " (before logins)".
 */
export function savedBy(who: any) {
  if (!who) return '';
  const first = who.created_by ? ` by ${who.created_by}` : ' (before logins)';
  const last = who.changed_at ? ` · last changed by ${who.changed_by ?? 'someone before logins'}, ${dateTime(who.changed_at)}` : '';
  return first + last;
}

/** Text. `size` is in rem; use the `font` tokens from theme. */
/** Where a production batch stands, as a pill: Open (amber), Closed (green) or Draft (grey). */
export function BatchStatus({ status }: { status?: string | null }) {
  const tone: Tone = status === 'closed' ? 'ok' : status === 'open' ? 'warn' : 'neutral';
  return <Badge label={BATCH_STATUSES.find((s) => s.value === status)?.label ?? 'Draft'} tone={tone} />;
}

/** A batch's name in words ("13 Nov 2026 · Batch 2") with its fixed number small and grey under it. */
export function BatchName({ r }: { r: any }) {
  const no = r.batch_no ?? `#${r.id}`;
  return (
    <View>
      <Txt bold>{r.batch_name ?? no}</Txt>
      {r.batch_name ? <Txt muted size={font.xs}>{no}</Txt> : null}
    </View>
  );
}

/** A number and the short word after it ("2,992 L", "12 Dec", "5 batches") are joined, so a line never breaks between them. */
const glue = (c: React.ReactNode): React.ReactNode =>
  typeof c === 'string' ? c.replace(/(\d) (?=[^\s\d]{1,8}(?=[\s.,;:)]|$))/g, '$1\u00A0')
    : Array.isArray(c) ? c.map(glue) : c;

/** `oneLine`: never wraps (a figure). Browsers keep it on one line; phones shrink the font to fit. */
export function Txt({ children, style, bold, muted, size, color, numberOfLines, oneLine }: {
  children?: React.ReactNode; style?: StyleProp<TextStyle>; bold?: boolean; muted?: boolean;
  size?: number; color?: string; numberOfLines?: number; oneLine?: boolean;
}) {
  const native = oneLine && Platform.OS !== 'web';
  return (
    <Text numberOfLines={native ? 1 : numberOfLines} adjustsFontSizeToFit={native || undefined} minimumFontScale={native ? 0.5 : undefined}
      style={[
        styles.text, muted && { color: colors.muted }, size ? { fontSize: rem(size) } : null,
        bold && { fontWeight: '700' }, color ? { color } : null, oneLine && styles.oneLine, style,
      ]}>{glue(children)}</Text>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** `scrollTop`: when this changes to something set, the screen scrolls back to the top (e.g. a form opened there). */
export function Screen({ title, subtitle, actions, scrollTop, children }: {
  title: string; subtitle?: string; actions?: React.ReactNode; scrollTop?: any; children: React.ReactNode;
}) {
  const wide = useWide();
  const scroller = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  React.useEffect(() => { if (scrollTop) scroller.current?.scrollTo({ y: 0, animated: true }); }, [scrollTop]);
  return (
    <ScrollView ref={scroller} style={styles.screenScroll} contentContainerStyle={[styles.screenContent, wide && styles.screenContentWide]}
      keyboardShouldPersistTaps="handled">
      <View style={styles.screenInner}>
        <View style={styles.screenHeader}>
          <View style={styles.screenTitleBox}>
            <Txt size={wide ? font.xl : font.lg} bold>{titleCase(title)}</Txt>
            {subtitle ? <Txt muted>{subtitle}</Txt> : null}
          </View>
          {actions ? <View style={styles.screenActions}>{actions}</View> : null}
        </View>
        {children}
      </View>
    </ScrollView>
  );
}

// caution: yellow outline on a soft yellow, for something to look at (e.g. an inactive item)
type BtnKind = 'primary' | 'ghost' | 'danger' | 'accent' | 'caution';
export function Btn({ label, onPress, kind = 'primary', small, disabled, loading, style }: {
  label: string; onPress?: () => void; kind?: BtnKind; small?: boolean; disabled?: boolean; loading?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg = { primary: colors.primary, ghost: 'transparent', danger: colors.danger, accent: colors.accent, caution: colors.warnSoft }[kind];
  const fg = kind === 'ghost' ? colors.primary : kind === 'caution' ? colors.warn : colors.white;
  return (
    <Pressable onPress={onPress} disabled={disabled || loading}
      style={({ pressed }) => [styles.btn, small && styles.btnSmall, { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 },
        kind === 'ghost' && styles.btnGhost, kind === 'caution' && styles.btnCaution, style]}>
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[styles.btnLabel, small && styles.btnLabelSmall, { color: fg }]}>{titleCase(label)}</Text>}
    </Pressable>
  );
}

export const tones = {
  ok: ['#DDF1E6', colors.ok], warn: [colors.warnSoft, colors.warn], bad: ['#F8DEDB', colors.danger],
  info: ['#E1ECF7', colors.info], neutral: [colors.chip, colors.muted],
} as const;
export type Tone = keyof typeof tones;

/** A small pill. With onPress it can be tapped (a chip). */
export function Badge({ label, tone = 'neutral', onPress }: { label: string; tone?: Tone; onPress?: () => void }) {
  const [bg, fg] = tones[tone];
  const pill = (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeLabel, { color: fg }]}>{titleCase(label)}</Text>
    </View>
  );
  return onPress ? <Pressable onPress={onPress}>{pill}</Pressable> : pill;
}

export const statusTone = (st?: string | null): Tone =>
  ({ Accepted: 'ok', posted: 'ok', approved: 'ok', Paid: 'ok', Released: 'ok', 'On hold': 'warn', 'Needs review': 'warn', Pending: 'warn', pending: 'warn', Unpaid: 'bad',
     Partial: 'warn', Rejected: 'bad', rejected: 'bad', submitted: 'warn' } as Record<string, Tone>)[st ?? ''] ?? 'neutral';

export function Banner({ tone = 'info', children }: { tone?: Tone; children: React.ReactNode }) {
  const [bg, fg] = tones[tone];
  return (
    <View style={[styles.banner, { backgroundColor: bg }]}>
      {typeof children === 'string' ? <Text style={[styles.bannerLabel, { color: fg }]}>{children}</Text> : children}
    </View>
  );
}

/** A figure tile. `wide`: more room, for money with paise. */
export function Stat({ label, value, unit, tone, onPress, wide }: {
  label: string; value: React.ReactNode; unit?: string; tone?: Tone; onPress?: () => void; wide?: boolean;
}) {
  const fg = tone ? tones[tone][1] : colors.text;
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={[styles.card, styles.stat, wide && styles.statWide, styles.fitFigure]}>
      <Txt muted size={font.sm}>{titleCase(label)}</Txt>
      <Txt size={font.xl} bold color={fg} oneLine>{value}<Txt muted size={font.sm}> {unit}</Txt></Txt>
    </Pressable>
  );
}

export function Chips({ options, value, onChange }: {
  options: { value: string; label: string }[]; value: string; onChange: (v: string) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)}
          style={[styles.chip, value === o.value && styles.chipActive]}>
          <Text style={[styles.chipLabel, { color: value === o.value ? colors.white : colors.text }]}>{titleCase(o.label)}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** The main switch of a screen (bigger than Chips, underlined): same props as Chips. */
export function Tabs({ options, value, onChange }: {
  options: { value: string; label: string }[]; value: string; onChange: (v: string) => void;
}) {
  return (
    <View style={styles.screenTabs}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="tab"
          accessibilityState={{ selected: value === o.value }}
          style={[styles.screenTab, value === o.value && styles.screenTabActive]}>
          <Text style={[styles.screenTabLabel, value === o.value && styles.screenTabLabelActive]}>{titleCase(o.label)}</Text>
        </Pressable>
      ))}
    </View>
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
  min?: number; // narrowest this column may get in the table, in rem (default: size.colMin per flex unit)
}

/** Phones and tablets (the app itself, or a browser on a touch screen). They always get cards, never a table. */
const isTouch = () => Platform.OS !== 'web' || (typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches);

const colMin = (c: Col) => rem(c.min ?? size.colMin * (c.flex ?? 1));

/**
 * Cards on phones and tablets (any touch screen), in as many columns as fit.
 * A table only on a mouse-driven screen, and only when the list has room for every column.
 * `detail` may return something to show under a row (inside its card), e.g. while the row is opened; null = nothing.
 */
export function DataList({ rows, cols, onPress, detail, empty = 'Nothing here yet.' }: {
  rows: any[] | undefined; cols: Col[]; onPress?: (row: any) => void; detail?: (row: any) => React.ReactNode;
  empty?: React.ReactNode;
}) {
  const wide = useWide();
  const [width, setWidth] = React.useState(0);
  if (!rows) return <ActivityIndicator style={styles.loader} color={colors.primary} />;
  if (!rows.length) return <Card><Txt muted>{empty}</Txt></Card>;
  const cell = (c: Col, r: any) => (c.render ? c.render(r) : <Txt>{r[c.key] === null || r[c.key] === undefined || r[c.key] === '' ? '-' : String(r[c.key])}</Txt>);

  const gap = rem(space.md);
  const tableNeeds = cols.reduce((sum, c) => sum + colMin(c), 0) + gap * (cols.length - 1) + rem(space.lg) * 2;
  const asTable = !isTouch() && (width ? width >= tableNeeds : wide);
  const measure = (e: LayoutChangeEvent) => setWidth(Math.floor(e.nativeEvent.layout.width));

  if (!asTable) {
    const primary = cols.find((c) => c.primary) ?? cols[0];
    // as many card columns as fit (1 on phones, 2 or more on tablets)
    const perRow = Math.max(1, Math.floor((width + gap) / (rem(size.cardMin) + gap)));
    const card = (r: any) => {
      const more = detail?.(r);
      return (
        <Pressable onPress={onPress ? () => onPress(r) : undefined} style={styles.card}>
          <View style={styles.cardTitle}>{cell(primary, r)}</View>
          {cols.filter((c) => c !== primary && !c.hideOnPhone).map((c) => (
            <View key={c.key} style={styles.cardLine}>
              <Txt muted size={font.sm}>{titleCase(c.label)}</Txt>
              <View style={styles.cardValue}>{cell(c, r)}</View>
            </View>
          ))}
          {more ? <View style={styles.cardDetail}>{more}</View> : null}
        </Pressable>
      );
    };
    return (
      <View onLayout={measure}>
        <View style={styles.cardGrid}>
          {rows.map((r, i) => (
            <View key={r.id ?? r.item_key ?? i} style={[styles.cardCell, { width: `${100 / perRow}%` }]}>{card(r)}</View>
          ))}
        </View>
      </View>
    );
  }
  const cellStyle = (c: Col) => [{ flex: c.flex ?? 1, minWidth: colMin(c) }, c.align === 'right' ? styles.cellEnd : styles.cellStart];
  return (
    <View onLayout={measure} style={[styles.card, styles.cardFlush]}>
      <View style={[styles.tr, styles.trHead]}>
        {cols.map((c) => (
          <View key={c.key} style={cellStyle(c)}>
            <Txt bold size={font.sm} color={colors.white}>{titleCase(c.label)}</Txt>
          </View>
        ))}
      </View>
      {rows.map((r, i) => {
        const more = detail?.(r);
        return (
          <React.Fragment key={r.id ?? r.item_key ?? i}>
            <Pressable onPress={onPress ? () => onPress(r) : undefined}
              style={({ hovered }: any) => [styles.tr, { backgroundColor: hovered && onPress ? colors.chip : i % 2 ? colors.rowAlt : colors.white }]}>
              {cols.map((c) => (
                <View key={c.key} style={cellStyle(c)}>{cell(c, r)}</View>
              ))}
            </Pressable>
            {more ? <View style={styles.trDetail}>{more}</View> : null}
          </React.Fragment>
        );
      })}
    </View>
  );
}

/**
 * Cards of one's own making in a grid: as many columns as fit cards of at least `min` rem (one on phones).
 * Cards in a row are as tall as the tallest. Loading spinner while `items` is undefined, `empty` when none.
 */
export function CardGrid<T>({ items, render, keyOf, min = size.cardMin, empty = 'Nothing here yet.' }: {
  items: T[] | undefined; render: (item: T) => React.ReactNode; keyOf: (item: T, i: number) => string | number;
  min?: number; empty?: React.ReactNode;
}) {
  const [width, setWidth] = React.useState(0);
  if (!items) return <ActivityIndicator style={styles.loader} color={colors.primary} />;
  if (!items.length) return <Card><Txt muted>{empty}</Txt></Card>;
  const gap = rem(space.sm);
  const perRow = Math.max(1, Math.floor((width + gap) / (rem(min) + gap)));
  return (
    <View onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))}>
      <View style={styles.cardGrid}>
        {items.map((it, i) => (
          <View key={keyOf(it, i)} style={[styles.cardCell, { width: `${100 / perRow}%` }]}>{render(it)}</View>
        ))}
      </View>
    </View>
  );
}

/** A small figure tile inside a card: label above, value with its unit. `strong` tints it (the headline figure), `wide` gives money room. */
export function Metric({ label, value, unit, tone, strong, wide }: {
  label: string; value: React.ReactNode; unit?: string; tone?: Tone; strong?: boolean; wide?: boolean;
}) {
  return (
    <View style={[styles.metric, strong && styles.metricStrong, wide && styles.metricWide, styles.fitFigure]}>
      <Txt muted size={font.xs}>{label}</Txt>
      <Txt oneLine bold color={tone ? tones[tone][1] : undefined}>{value}{unit && value !== '-' ? <Txt muted size={font.xs}> {unit}</Txt> : null}</Txt>
    </View>
  );
}

/** A thin bar showing a share (0 to 100). */
export function Meter({ pct }: { pct: number | null | undefined }) {
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  return <View style={styles.meter}><View style={[styles.meterFill, { width: `${p}%` }]} /></View>;
}

/** A report card (Reports screen): tappable when `onPress` is given. */
export function ReportCard({ onPress, children }: { onPress?: () => void; children: React.ReactNode }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress}
      style={({ pressed }) => [styles.card, styles.reportCard, pressed && styles.reportCardPressed]}>
      {children}
    </Pressable>
  );
}

export function KV({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <View style={styles.kv}>
      <Txt muted>{titleCase(label)}</Txt>
      <View style={styles.cardValue}>{typeof value === 'string' || typeof value === 'number' ? <Txt>{value}</Txt> : value}</View>
    </View>
  );
}

/**
 * Label above, control in the middle, optional hint below. Every form control sits in one of these.
 * `error`: why the last save was refused for this field, shown in red in place of the hint.
 * `warn`: the hint is a caution (shown in yellow), e.g. more than a lot holds.
 */
export function Field({ label, hint, wide, error, warn, stock, children }: {
  label?: string; hint?: React.ReactNode; wide?: boolean; error?: string; warn?: boolean; stock?: StockLevel | null; children: React.ReactNode;
}) {
  return (
    <View style={[styles.field, wide && styles.fieldWide]}>
      {label ? <Txt muted size={font.sm}>{titleCase(label)}</Txt> : null}
      {children}
      {stock ? <StockPill level={stock} /> : null}
      {error ? <Text style={styles.fieldError}>{error}</Text>
        : hint ? (warn ? <Text style={styles.fieldWarn}>{hint}</Text> : <Txt muted size={font.xs}>{hint}</Txt>) : null}
    </View>
  );
}

export function Input(props: React.ComponentProps<typeof TextInput> & {
  label?: string; hint?: React.ReactNode; wide?: boolean; error?: string; warn?: boolean; stock?: StockLevel | null;
}) {
  const { label, hint, wide, error, warn, stock, style, ...rest } = props;
  return (
    <Field label={label} hint={hint} wide={wide} error={error} warn={warn} stock={stock}>
      <TextInput placeholderTextColor={colors.placeholder} {...rest}
        style={[styles.input, rest.multiline && styles.inputMultiline, error ? styles.inputBad : null, style]} />
    </Field>
  );
}

/**
 * A section that folds away: tap its title to open or close it. Closed, `summary` says what is inside
 * (e.g. "5% off · GST 5%"), so nothing set there is hidden from view. `forceOpen` keeps it open (a refused
 * save names a field inside). `style` goes on the whole section (e.g. styles.sectionTitle for the space above).
 */
export function Collapsible({ title, summary, initiallyOpen = false, forceOpen, right, style, children }: {
  title: string; summary?: React.ReactNode; initiallyOpen?: boolean; forceOpen?: boolean;
  right?: React.ReactNode; // shown at the end of the title row whether open or not (e.g. a Remove button)
  style?: StyleProp<ViewStyle>; children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(initiallyOpen);
  const shown = open || !!forceOpen;
  return (
    <View style={[styles.collapse, style]}>
      <View style={styles.collapseHead}>
        <Pressable onPress={() => setOpen(!shown)} style={styles.collapseToggle}
          accessibilityRole="button" accessibilityState={{ expanded: shown }}>
          <Txt bold color={colors.primary}>{shown ? '▾' : '▸'}  {titleCase(title)}</Txt>
          {!shown && summary ? <Txt muted size={font.sm} style={styles.collapseSummary}>{summary}</Txt> : null}
        </Pressable>
        {right}
      </View>
      {shown ? children : null}
    </View>
  );
}

/** One change: "Quantity   15 L → 10 L" (the old value muted and struck through, the new one bold). Approval cards, Activity. */
export function ChangeRow({ label, was, now }: { label: string; was?: string; now?: string }) {
  return (
    <View style={styles.changeRow}>
      <Txt muted size={font.sm} style={styles.changeLabel}>{titleCase(label)}</Txt>
      {was !== undefined ? <Txt muted style={styles.changeOld}>{was}</Txt> : null}
      {was !== undefined && now !== undefined ? <Txt muted>→</Txt> : null}
      {now !== undefined ? <Txt bold>{now}</Txt> : null}
    </View>
  );
}

/** How much of something there is, as a coloured pill: green = enough, yellow = short, red = none. */
export interface StockLevel { tone: Tone; label: string; detail?: string }

/** The pill under a quantity field (or at the right of a lot line): the amount bold, then what it means. */
export function StockPill({ level, compact }: { level: StockLevel; compact?: boolean }) {
  const [bg, fg] = tones[level.tone];
  return (
    <View style={[styles.stockPill, compact && styles.stockPillCompact, { backgroundColor: bg }]}>
      <Text style={[styles.stockPillLabel, { color: fg }]}>{titleCase(level.label)}</Text>
      {level.detail ? <Text style={[styles.stockPillDetail, { color: fg }]}>{level.detail}</Text> : null}
    </View>
  );
}

/**
 * The pill for a quantity about to be taken out: `have` = what there is now, `use` = what this entry takes
 * (0 or not a number = nothing typed yet), `word` = "in stock" / "left in this lot", `after` = "after this sale".
 * Enough: green "35 kg in stock" · "19 kg after this sale". More than there is: yellow "Short by 5 kg" · "35 kg in stock".
 * Nothing there: red "Out of stock".
 */
export function stockLevel(have: number, use: number, unit: string, word = 'in stock', after = 'after this'): StockLevel {
  const u = unit ? ` ${unit}` : '';
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  const taking = Number.isFinite(use) && use > 0 ? use : 0;
  const left = r3(have - taking);
  if (have <= 0) {
    return { tone: 'bad', label: word === 'in stock' ? 'Out of stock' : 'None left',
      detail: taking ? `Short by ${fmt(r3(taking - have), 3)}${u}` : have < 0 ? `${fmt(have, 3)}${u} on record` : undefined };
  }
  if (left < 0) return { tone: 'warn', label: `Short by ${fmt(-left, 3)}${u}`, detail: `${fmt(have, 3)}${u} ${word}` };
  return { tone: 'ok', label: `${fmt(have, 3)}${u} ${word}`, detail: taking ? `→ ${fmt(left, 3)}${u} ${after}` : undefined };
}

/**
 * A link to another screen inside a line of text (a hint, a note): underlined, in the primary colour.
 * Use `withLink` to put it on its own line under the text.
 */
export function GoTo({ href, children }: { href: string; children: React.ReactNode }) {
  return <Text style={styles.link} accessibilityRole="link" onPress={() => router.push(href as any)}>{children}</Text>;
}

/** "Some text" with a link on the line under it, for a hint or a note. */
export const withLink = (text: React.ReactNode, link: string, href: string) => (
  <>{text}{text ? '\n' : ''}<GoTo href={href}>{link}</GoTo></>
);

export const errText = (e: any) => (e?.message as string) ?? 'Something went wrong';
