// Small charts drawn with react-native-svg (web, Android, iOS): pie, bar and line, plus the card around them
// (title, Pie / Bar / Line switch, legend). Colours and sizes come from theme.ts (chartColors, chart).
// Tapping a slice, bar, point or legend line picks it and shows its figures under the chart.
import React, { useState } from 'react';
import { Pressable, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, G, Line, Path, Polyline, Text as SvgText } from 'react-native-svg';
import { chart, chartColors, chartFont, colors, font, rem, styles } from './theme';
import { Card, Txt, fmt } from './ui';

/** One slice / bar of a share chart. */
export interface Share { label: string; value: number }
/** One series of a trend chart: values line up with the chart's x labels. */
export interface Series { label: string; unit?: string; values: number[] }
export type ChartKind = 'pie' | 'bar' | 'line';

const KIND_LABELS: Record<ChartKind, string> = { pie: 'Pie', bar: 'Bar', line: 'Line' };
const MAX_SLICES = chartColors.series.length;
const color = (i: number, others?: boolean) => (others ? chartColors.others : chartColors.series[i % MAX_SLICES]);

/**
 * Items for a share chart: only values above zero (a pie cannot show nothing or less), biggest first,
 * and past eight the smallest folded into "Others". The same item keeps the same colour in Pie and Bar.
 */
function prepare(items: Share[]) {
  const kept = items.filter((x) => Number(x.value) > 0).map((x) => ({ label: x.label, value: Number(x.value) }))
    .sort((a, b) => b.value - a.value);
  if (kept.length <= MAX_SLICES) return kept.map((x) => ({ ...x, others: false }));
  const head = kept.slice(0, MAX_SLICES - 1).map((x) => ({ ...x, others: false }));
  const rest = kept.slice(MAX_SLICES - 1);
  return [...head, { label: `Others (${rest.length})`, value: rest.reduce((t, x) => t + x.value, 0), others: true }];
}

/**
 * Taps: shapes inside an Svg get no onPress (on the web it leaks touch props into the page), so each chart sits
 * in one Pressable and the tap's position says which slice / bar / day was hit. The Svg itself takes no
 * pointer events (styles.chartSvg), so the position is measured from the chart's own corner on every platform.
 */
// phones give locationX / locationY; a browser click has none, so its offsetX / offsetY are used
const tapAt = (e: GestureResponderEvent) => {
  const n = e.nativeEvent as any;
  return { x: Number(n.locationX ?? n.offsetX), y: Number(n.locationY ?? n.offsetY) };
};
/** The slot (bar group or day) under x, or null outside the plot. */
const slotAt = (x: number, left: number, slot: number, n: number) => {
  const i = Math.floor((x - left) / slot);
  return i >= 0 && i < n ? i : null; // NaN (no position) fails both tests
};

/** Width of the box a chart is drawn in (svg needs numbers, so it is measured). */
function useWidth() {
  const [w, setW] = useState(0);
  return [w, (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width))] as const;
}

/** Money on an axis, short so it fits: ₹0, ₹500, ₹25k, ₹2.5L, ₹1.2Cr (Indian lakh / crore). */
const axisMoney = (v: number) => {
  const short = (n: number, d: number, u: string) => `₹${fmt(n / d, n / d < 10 && n % d ? 1 : 0)}${u}`;
  return v >= 1e7 ? short(v, 1e7, 'Cr') : v >= 1e5 ? short(v, 1e5, 'L') : v >= 1e3 ? short(v, 1e3, 'k') : `₹${fmt(v, 0)}`;
};

/** Round axis top: 1, 2, 2.5 or 5 times a power of ten, at or above the largest value. */
function niceMax(v: number) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}

// ---------- pie ----------
function Pie({ items, picked, onPick }: { items: ReturnType<typeof prepare>; picked: number | null; onPick: (i: number | null) => void }) {
  const d = rem(chart.pie);
  const r = d / 2 - rem(chart.gap);
  const c = d / 2;
  const total = items.reduce((t, x) => t + x.value, 0);
  let a = -Math.PI / 2; // start at the top, go clockwise
  // which slice a tap fell in: its angle from the top, clockwise, against the running share
  const hit = (e: GestureResponderEvent) => {
    const { x, y } = tapAt(e);
    if (!(Math.hypot(x - c, y - c) <= r)) return onPick(null); // outside the circle, or no position
    const f = (((Math.atan2(y - c, x - c) + Math.PI / 2) / (Math.PI * 2)) + 1) % 1;
    let acc = 0;
    onPick(Math.max(0, items.findIndex((s) => (acc += s.value / total) >= f)));
  };
  return (
    <Pressable onPress={hit}>
    <Svg width={d} height={d} style={styles.chartSvg}>
      {items.length === 1 ? (
        <Circle cx={c} cy={c} r={r} fill={color(0, items[0].others)} />
      ) : items.map((x, i) => {
        const sweep = (x.value / total) * Math.PI * 2;
        const [a0, a1] = [a, (a += sweep)];
        const big = sweep > Math.PI ? 1 : 0;
        const p = (t: number) => `${c + r * Math.cos(t)} ${c + r * Math.sin(t)}`;
        return (
          <Path key={i} d={`M ${c} ${c} L ${p(a0)} A ${r} ${r} 0 ${big} 1 ${p(a1)} Z`} fill={color(i, x.others)}
            stroke={chartColors.gap} strokeWidth={rem(chart.gap)} strokeLinejoin="round"
            opacity={picked == null || picked === i ? 1 : 0.45} />
        );
      })}
    </Svg>
    </Pressable>
  );
}

// ---------- axes shared by bar and line ----------
function Axes({ w, h, max, xLabels, tickFmt = (v) => fmt(v, 1) }: {
  w: number; h: number; max: number; xLabels?: { x: number; label: string }[]; tickFmt?: (v: number) => string;
}) {
  const [left, top, bottom] = [rem(chart.axisLeft), rem(chart.padTop), h - rem(chart.axisBottom)];
  const tick = rem(chart.tick);
  return (
    <G>
      {[0, 0.5, 1].map((f) => {
        const y = bottom - (bottom - top) * f;
        return (
          <G key={f}>
            <Line x1={left} x2={w - rem(chart.padRight)} y1={y} y2={y} stroke={f === 0 ? chartColors.axis : chartColors.grid} strokeWidth={1} />
            <SvgText x={left - rem(chart.dotOn)} y={y + tick / 3} fontSize={tick} fontFamily={chartFont} fill={colors.muted} textAnchor="end">
              {tickFmt(max * f)}
            </SvgText>
          </G>
        );
      })}
      {xLabels?.map((l, i) => (
        <SvgText key={i} x={l.x} y={h - tick / 3} fontSize={tick} fontFamily={chartFont} fill={colors.muted}
          textAnchor={i === 0 && xLabels.length > 1 ? 'start' : i === xLabels.length - 1 && xLabels.length > 1 ? 'end' : 'middle'}>
          {l.label}
        </SvgText>
      ))}
    </G>
  );
}

/**
 * Bars standing on the baseline with rounded tops. groups[g][s] = value of series s in group g.
 * Colour per series (fills[s]), or with byGroup per group (fills[g]: a share chart, one bar per item).
 */
function Bars({ w, groups, fills, byGroup, picked, onPick, xLabels, tickFmt }: {
  w: number; groups: number[][]; fills: string[]; byGroup?: boolean; picked: number | null; onPick: (g: number | null) => void;
  xLabels?: { at: number; label: string }[]; tickFmt?: (v: number) => string;
}) {
  const h = rem(chart.height);
  const [left, top, bottom, right] = [rem(chart.axisLeft), rem(chart.padTop), h - rem(chart.axisBottom), w - rem(chart.padRight)];
  const max = niceMax(Math.max(0, ...groups.flat()));
  const slot = (right - left) / Math.max(groups.length, 1);
  const per = groups[0]?.length || 1;
  const gap = rem(chart.barGap);
  const bw = Math.min(rem(chart.barMax), Math.max(1, (slot * 0.8 - gap * (per - 1)) / per));
  const pad = (slot - (bw * per + gap * (per - 1))) / 2; // the bars of a slot sit in its middle
  const rr = Math.min(rem(chart.barRadius), bw / 2);
  return (
    <Pressable onPress={(e) => onPick(slotAt(tapAt(e).x, left, slot, groups.length))}>
    <Svg width={w} height={h} style={styles.chartSvg}>
      <Axes w={w} h={h} max={max} tickFmt={tickFmt} xLabels={xLabels?.map((l) => ({ x: left + slot * (l.at + 0.5), label: l.label }))} />
      {groups.map((vals, g) => (
        <G key={g} opacity={picked == null || picked === g ? 1 : 0.45}>
          {vals.map((v, s) => {
            const bh = Math.max(0, ((bottom - top) * v) / max);
            const x = left + slot * g + pad + s * (bw + gap);
            const y = bottom - bh;
            const k = Math.min(rr, bh);
            // flat bottom on the baseline, rounded top corners
            return bh > 0 ? (
              <Path key={s} fill={fills[(byGroup ? g : s) % fills.length]}
                d={`M ${x} ${bottom} L ${x} ${y + k} Q ${x} ${y} ${x + k} ${y} L ${x + bw - k} ${y} Q ${x + bw} ${y} ${x + bw} ${y + k} L ${x + bw} ${bottom} Z`} />
            ) : null;
          })}
        </G>
      ))}
    </Svg>
    </Pressable>
  );
}

/** One line per series over the x labels, a dot on each point; tapping near a point picks that x. */
function Lines({ w, series, picked, onPick, xLabels, tickFmt }: {
  w: number; series: Series[]; picked: number | null; onPick: (i: number | null) => void; xLabels: { at: number; label: string }[];
  tickFmt?: (v: number) => string;
}) {
  const h = rem(chart.height);
  const [left, top, bottom, right] = [rem(chart.axisLeft), rem(chart.padTop), h - rem(chart.axisBottom), w - rem(chart.padRight)];
  const n = series[0]?.values.length ?? 0;
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const step = (right - left) / Math.max(n, 1);
  const xAt = (i: number) => left + step * (i + 0.5);
  const yAt = (v: number) => bottom - ((bottom - top) * Math.max(0, v)) / max;
  const showDots = step >= rem(chart.dotOn) * 2.5;
  return (
    <Pressable onPress={(e) => onPick(slotAt(tapAt(e).x, left, step, n))}>
    <Svg width={w} height={h} style={styles.chartSvg}>
      <Axes w={w} h={h} max={max} tickFmt={tickFmt} xLabels={xLabels.map((l) => ({ x: xAt(l.at), label: l.label }))} />
      {picked != null ? <Line x1={xAt(picked)} x2={xAt(picked)} y1={top} y2={bottom} stroke={chartColors.axis} strokeWidth={1} /> : null}
      {series.map((s, si) => (
        <G key={si}>
          {n > 1 ? (
            <Polyline points={s.values.map((v, i) => `${xAt(i)},${yAt(v)}`).join(' ')} fill="none"
              stroke={color(si)} strokeWidth={rem(chart.line)} strokeLinejoin="round" strokeLinecap="round" />
          ) : null}
          {s.values.map((v, i) => (showDots || n === 1 || picked === i ? (
            <Circle key={i} cx={xAt(i)} cy={yAt(v)} r={rem(picked === i ? chart.dotOn : chart.dot)} fill={color(si)}
              stroke={chartColors.gap} strokeWidth={rem(chart.gap)} />
          ) : null))}
        </G>
      ))}
    </Svg>
    </Pressable>
  );
}

// ---------- card parts ----------
function Switch({ kinds, value, onChange }: { kinds: ChartKind[]; value: ChartKind; onChange: (k: ChartKind) => void }) {
  return (
    <View style={styles.chartSwitch}>
      {kinds.map((k) => (
        <Pressable key={k} onPress={() => onChange(k)} accessibilityRole="button" accessibilityState={{ selected: value === k }}
          style={[styles.chartSwitchBtn, value === k && styles.chipActive]}>
          <Text style={[styles.chipLabel, styles.btnLabelSmall, { color: value === k ? colors.white : colors.text }]}>{KIND_LABELS[k]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function LegendLine({ fill, name, value, share, on, onPress }: {
  fill: string; name: string; value: string; share?: string; on?: boolean; onPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.legendLine, on && styles.legendLineOn]}>
      <View style={[styles.legendSwatch, { backgroundColor: fill }]} />
      <Txt style={styles.legendName} bold={on}>{name}</Txt>
      <Txt bold={on}>{value}</Txt>
      {share != null ? <Txt muted size={font.sm}>{share}</Txt> : null}
    </Pressable>
  );
}

function Head({ title, kinds, kind, setKind }: { title: string; kinds: ChartKind[]; kind: ChartKind; setKind: (k: ChartKind) => void }) {
  return (
    <View style={styles.chartHead}>
      <Txt bold>{title}</Txt>
      <Switch kinds={kinds} value={kind} onChange={setKind} />
    </View>
  );
}

/**
 * A share chart: how a total splits between items (oil per product, input per material...).
 * Pie by default, Bar on the switch. The legend gives every item its name, value and share of the total.
 */
export function ShareChart({ title, items, unit = '', digits = 3, empty = 'No batches in this period.', format, note }: {
  title: string; items: Share[]; unit?: string; digits?: number; empty?: string;
  format?: (v: number) => string; // the value as shown (e.g. money); default: the number with its unit
  note?: React.ReactNode; // a grey line under the legend
}) {
  const show = format ?? ((v: number) => `${fmt(v, digits)} ${unit}`.trim());
  const [kind, setKind] = useState<ChartKind>('pie');
  const [picked, setPicked] = useState<number | null>(null);
  const [w, onLayout] = useWidth();
  const data = prepare(items);
  const total = data.reduce((t, x) => t + x.value, 0);
  const pick = (i: number | null) => setPicked(i == null || picked === i ? null : i);
  const pctOf = (v: number) => `${fmt((v / total) * 100, 1)}%`;
  return (
    <Card style={styles.chartCard}>
      <Head title={title} kinds={['pie', 'bar']} kind={kind} setKind={setKind} />
      {!data.length ? <Txt muted>{empty}</Txt> : <>
        <View style={styles.chartBox} onLayout={onLayout}>
          {kind === 'pie' ? <Pie items={data} picked={picked} onPick={pick} />
            : w > 0 ? <Bars w={w} groups={data.map((x) => [x.value])} byGroup picked={picked} onPick={pick}
              fills={data.map((x, i) => color(i, x.others))} tickFmt={format ? axisMoney : undefined} /> : null}
        </View>
        <View style={styles.legend}>
          {data.map((x, i) => (
            <LegendLine key={i} fill={color(i, x.others)} name={x.label} value={show(x.value)}
              share={pctOf(x.value)} on={picked === i} onPress={() => pick(i)} />
          ))}
          {data.length > 1 ? <LegendLine fill="transparent" name="Total" value={show(total)} /> : null}
        </View>
        {note ? <Txt muted size={font.sm}>{note}</Txt> : null}
      </>}
    </Card>
  );
}

const shortDay = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

/**
 * A trend over days: one line (or bar) per series, on one shared axis. Line by default, Bar on the switch.
 * days = 'YYYY-MM-DD' for each point. The legend gives each series its total over the period,
 * or its value on the day picked.
 */
export function TrendChart({ title, days, series, digits = 3, empty = 'No batches in this period.', format }: {
  title: string; days: string[]; series: Series[]; digits?: number; empty?: string;
  format?: (v: number) => string; // values as shown (e.g. money); default: the number with its series' unit
}) {
  const show = (v: number, s: Series) => (format ? format(v) : `${fmt(v, digits)} ${s.unit ?? ''}`.trim());
  const tickFmt = format ? axisMoney : undefined;
  const [kind, setKind] = useState<ChartKind>('line');
  const [picked, setPicked] = useState<number | null>(null);
  const [w, onLayout] = useWidth();
  const pick = (i: number | null) => setPicked(i == null || picked === i ? null : i);
  const on = picked != null && picked < days.length ? picked : null;
  const n = days.length;
  const xLabels = n ? [...new Set([0, Math.floor((n - 1) / 2), n - 1])].map((at) => ({ at, label: shortDay(days[at]) })) : [];
  return (
    <Card style={[styles.chartCard, styles.chartCardWide]}>
      <Head title={title} kinds={['line', 'bar']} kind={kind} setKind={setKind} />
      {!n ? <Txt muted>{empty}</Txt> : <>
        <View style={styles.chartBox} onLayout={onLayout}>
          {w <= 0 ? null : kind === 'line'
            ? <Lines w={w} series={series} picked={on} onPick={pick} xLabels={xLabels} tickFmt={tickFmt} />
            : <Bars w={w} groups={days.map((_, i) => series.map((s) => s.values[i]))} fills={series.map((_, i) => color(i))}
                picked={on} onPick={pick} xLabels={xLabels} tickFmt={tickFmt} />}
        </View>
        <Txt muted size={font.sm} style={styles.chartPicked}>
          {on != null ? shortDay(days[on]) : `Total for ${n === 1 ? 'the day' : `${n} days`}. Tap a day to see it.`}
        </Txt>
        <View style={styles.legend}>
          {series.map((s, i) => (
            <LegendLine key={i} fill={color(i)} name={s.label}
              value={show(on != null ? s.values[on] : s.values.reduce((t, v) => t + v, 0), s)} />
          ))}
        </View>
      </>}
    </Card>
  );
}
