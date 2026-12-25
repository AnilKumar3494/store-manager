import React, { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ExportActions } from '@/lib/exports';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useShowMore } from '@/lib/paging';
import { DateRange } from '@/lib/form';
import { SalesReports } from '@/lib/salesReports';
import { colors, font, size, styles } from '@/lib/theme';
import {
  Badge, Banner, BatchName, BatchStatus, CardGrid, Chips, GoTo, Meter, Metric, ReportCard, Screen, Stat, Tabs, Txt,
  errText, fmt, money, today, type Tone,
} from '@/lib/ui';

/** The two main tabs: Sales first and the default; ?tab=production in the link opens Production. */
const TABS = [
  { value: 'sales', label: 'Sales' },
  { value: 'production', label: 'Production' },
];

const VIEWS = [
  { value: 'batches', label: 'Batch report' },
  { value: 'ganuga', label: 'Ganuga-wise' },
  { value: 'bulls', label: 'Bull-wise' },
  { value: 'products', label: 'Product-wise' },
  { value: 'wastage', label: 'Wastage & damage' },
];

const has = (v: any) => v != null && v !== '' && Number(v) !== 0;
const pct = (v: any) => (v == null ? '-' : `${fmt(v, 1)}%`);
/** "2 h 22 min", "45 min", or "-" when there is no time. */
const hm = (mins: any) => {
  const m = Math.round(Number(mins));
  if (!mins || !Number.isFinite(m) || m <= 0) return '-';
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};
/** The same, short, for the small figure tiles: "4h 30m", "45m". */
const hmShort = (mins: any) => hm(mins).replace(' h', 'h').replace(' min', 'm');
const hours = (mins: any) => fmt((Number(mins) || 0) / 60, 1);
/** "9 Nov 2026" from YYYY-MM-DD. */
const dayStr = (v: any) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '-');
/** "today", "yesterday", "12 days ago" (the device's date). */
const ago = (v: any) => {
  if (!v) return '';
  const d = Math.round((Date.parse(`${today()}T00:00:00`) - Date.parse(`${String(v).slice(0, 10)}T00:00:00`)) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};
const list = (names?: string[]) => (names ?? []).join(', ');

/** The highest value of a figure among the rows, or null when fewer than two have it (nothing to compare). */
const bestOf = (rows: any[], key: string) => {
  const vals = rows.map((r) => r[key]).filter((v) => v != null).map(Number);
  return vals.length >= 2 ? Math.max(...vals) : null;
};

/** Names on one grey line, separated by dots; a missing one that matters is said in the caution colour. */
function Meta({ parts }: { parts: (React.ReactNode | null | false)[] }) {
  const shown = parts.filter(Boolean);
  return (
    <View style={styles.reportMeta}>
      {shown.map((p, i) => (
        <React.Fragment key={i}>
          {i ? <Txt muted size={font.sm}>·</Txt> : null}
          {typeof p === 'string' ? <Txt muted size={font.sm}>{p}</Txt> : p}
        </React.Fragment>
      ))}
    </View>
  );
}
const missing = (text: string) => <Txt size={font.sm} color={colors.warn}>{text}</Txt>;

// ---------- Money (selling prices and lot rates as they are now; see reports.ts) ----------

/** Output value, seed cost and margin of one batch, or why one is missing (as on the batch's Value card). */
function BatchMoney({ r }: { r: any }) {
  if (!('output_value' in r)) return null; // a manager is sent no money (dev-logins)
  const hasOut = has(r.oil_litres) || has(r.cake_kg);
  const out = !hasOut ? '-' : r.unpriced && !Number(r.output_value) ? 'No price set' : money(r.output_value);
  const seed = !has(r.input_qty_kg) ? '-' : r.uncosted ? (r.lot_id == null ? 'No source lot' : 'The lot has no rate') : money(r.seed_cost);
  return (
    <View style={styles.metricRow}>
      <Metric wide label={r.unpriced && Number(r.output_value) ? 'Output value (part priced)' : 'Output value'} value={out}
        tone={r.unpriced ? 'warn' : undefined} />
      <Metric wide label="Seed cost" value={seed} tone={r.uncosted ? 'warn' : undefined} />
      <Metric wide label="Margin" value={r.margin == null ? '-' : money(r.margin)} strong tone={Number(r.margin) < 0 ? 'bad' : undefined} />
    </View>
  );
}

/** Output value, seed cost and margin of a group of batches (a Ganuga, a bull). */
function GroupMoney({ r }: { r: any }) {
  if (!('output_value' in r)) return null;
  const left = r.batches - r.margin_batches;
  return (
    <View>
      <View style={styles.metricRow}>
        <Metric wide label="Output value" value={money(r.output_value)} />
        <Metric wide label="Seed cost" value={r.seed_cost == null ? '-' : money(r.seed_cost)} />
        <Metric wide label="Margin" value={r.margin == null ? '-' : money(r.margin)} strong tone={Number(r.margin) < 0 ? 'bad' : undefined} />
      </View>
      {left > 0 ? <Txt muted size={font.xs}>Margin from {fmt(r.margin_batches, 0)} of {fmt(r.batches, 0)} batches</Txt> : null}
    </View>
  );
}

/** The grey note under the money tiles: what the figures use, and how many batches are left out and why. */
function MoneyNote({ t }: { t: any }) {
  if (!('output_value' in t)) return null;
  const left = [
    t.unpriced_batches ? `${fmt(t.unpriced_batches, 0)} ${t.unpriced_batches === 1 ? 'batch has' : 'batches have'} oil or oil cake with no selling price` : null,
    t.uncosted_batches ? `${fmt(t.uncosted_batches, 0)} ${t.uncosted_batches === 1 ? 'batch has' : 'batches have'} no source lot or no lot rate` : null,
  ].filter(Boolean);
  return (
    <Txt muted size={font.sm}>
      Money uses today's selling prices and lot rates, so changing a price changes past figures.
      {t.batches != null ? ` Margin counts only batches where both are known: ${fmt(t.margin_batches, 0)} of ${fmt(t.batches, 0)}.` : ''}
      {left.length ? `\nLeft out of the margin: ${left.join('; ')}.` : ''}
      {t.unpriced_batches || t.unpriced_products ? <>{'\n'}<GoTo href="/masters?kind=product">Set selling prices in Master data &gt; Products</GoTo></> : null}
      {t.uncosted_batches ? <>{'\n'}<GoTo href="/intake">Lot rates are on Raw Material Intake entries</GoTo></> : null}
    </Txt>
  );
}

// ---------- Batch report ----------

/** How the batch's oil yield compares with the period's other batches of the same material. */
function yieldNote(r: any): { label: string; tone: Tone } | null {
  if (r.yield_pct == null || r.material_avg_yield == null) return null;
  const d = Math.round((r.yield_pct - r.material_avg_yield) * 10) / 10;
  const of = `${r.material_name ?? 'this material'} average (${pct(r.material_avg_yield)})`;
  if (Math.abs(d) < 0.5) return { label: `About the ${of}`, tone: 'neutral' };
  return d > 0 ? { label: `${fmt(d, 1)} pts above the ${of}`, tone: 'ok' } : { label: `${fmt(-d, 1)} pts below the ${of}`, tone: 'warn' };
}

function BatchCard({ r }: { r: any }) {
  const lot = r.lot_name && r.material_name && r.lot_name.startsWith(`${r.material_name} · `)
    ? r.lot_name.slice(r.material_name.length + 3) : r.lot_name ?? r.lot_no;
  const time = [
    r.start_time && r.end_time ? `${r.start_time} – ${r.end_time}` : r.start_time ? `Started ${r.start_time}` : null,
    has(r.total_minutes) ? hm(r.total_minutes) : null,
    r.kg_per_hour != null ? `${fmt(r.kg_per_hour, 1)} kg/h` : null,
    r.input_moisture != null ? `Moisture ${fmt(r.input_moisture)}%` : null,
  ].filter(Boolean).join(' · ');
  const notes: { label: string; tone: Tone }[] = [];
  const y = yieldNote(r);
  if (y) notes.push(y);
  if (r.status === 'open' && !has(r.oil_litres) && !has(r.cake_kg)) notes.push({ label: 'Waiting for output', tone: 'warn' });
  if (r.status === 'closed' && !has(r.total_minutes)) notes.push({ label: 'No time recorded', tone: 'neutral' });
  if (has(r.wastage_kg)) notes.push({ label: `Wastage ${fmt(r.wastage_kg, 3)} kg`, tone: 'neutral' });
  return (
    <ReportCard onPress={() => router.navigate(`/production/${r.id}` as any)}>
      <View style={styles.reportHead}>
        <BatchName r={r} />
        <BatchStatus status={r.status} />
      </View>
      <Meta parts={[r.ganuga_name ?? missing('Choose Ganuga'), r.employee_name, r.bull_name && `Bull ${r.bull_name}`]} />
      <View>
        {r.material_name ? <Txt bold>{r.material_name}{r.grade ? ` · Grade ${r.grade}` : ''}</Txt> : missing('Choose material')}
        {lot ? <Txt muted size={font.xs}>Lot: {lot}</Txt> : null}
      </View>
      <View style={styles.metricRow}>
        <Metric label="Input" value={fmt(r.input_qty_kg, 3)} unit="kg" />
        <Metric label="Oil" value={fmt(r.oil_litres, 3)} unit="L" strong />
        <Metric label="Oil cake" value={fmt(r.cake_kg, 3)} unit="kg" />
        <Metric label="Oil yield" value={pct(r.yield_pct)} strong tone={y?.tone === 'warn' ? 'warn' : undefined} />
      </View>
      <BatchMoney r={r} />
      {time || notes.length ? (
        <View style={styles.reportFoot}>
          {time ? <Txt muted size={font.sm}>{time}</Txt> : null}
          {notes.length ? <View style={styles.badgeRow}>{notes.map((n) => <Badge key={n.label} label={n.label} tone={n.tone} />)}</View> : null}
        </View>
      ) : null}
    </ReportCard>
  );
}

// ---------- Ganuga-wise ----------

function GanugaCard({ r, rows, totals }: { r: any; rows: any[]; totals: any }) {
  const share = Number(totals.oil_litres) && has(r.oil_litres) ? Number(r.oil_litres) / Number(totals.oil_litres) * 100 : null;
  const bulls = r.bulls?.length ? `${r.bulls.length === 1 ? 'Bull' : 'Bulls'} ${list(r.bulls)}` : null;
  const badges: { label: string; tone: Tone }[] = [];
  const bestYield = bestOf(rows, 'yield_pct'), fastest = bestOf(rows, 'kg_per_hour');
  if (bestYield != null && r.yield_pct === bestYield) badges.push({ label: 'Best yield', tone: 'ok' });
  if (fastest != null && r.kg_per_hour === fastest) badges.push({ label: 'Fastest', tone: 'info' });
  if (r.timed_batches < r.batches) badges.push({ label: `No time on ${r.batches - r.timed_batches} of ${r.batches} batches`, tone: 'neutral' });
  return (
    <ReportCard>
      <View style={styles.reportHead}>
        {r.name ? <Txt bold>{r.name}</Txt> : <Txt bold color={colors.warn}>No Ganuga set</Txt>}
        {r.yield_pct != null ? <Badge label={`Yield ${pct(r.yield_pct)}`} tone="ok" /> : null}
      </View>
      <Meta parts={[r.employees?.length && `Worked by ${list(r.employees)}`, bulls]} />
      <View style={styles.metricRow}>
        <Metric label="Batches" value={fmt(r.batches, 0)} />
        <Metric label="Input" value={fmt(r.input_kg, 3)} unit="kg" />
        <Metric label="Oil" value={fmt(r.oil_litres, 3)} unit="L" strong />
        <Metric label="Oil cake" value={fmt(r.cake_kg, 3)} unit="kg" />
      </View>
      <GroupMoney r={r} />
      {share != null ? (
        <View>
          <Meter pct={share} />
          <Txt muted size={font.xs}>{pct(share)} of all oil in this period</Txt>
        </View>
      ) : null}
      <View style={styles.reportFoot}>
        <Txt muted size={font.sm}>
          {[has(r.total_minutes) && `${hm(r.total_minutes)} run`, r.kg_per_hour != null && `${fmt(r.kg_per_hour, 1)} kg/h`,
            has(r.wastage_kg) && `Wastage ${fmt(r.wastage_kg, 3)} kg`].filter(Boolean).join(' · ') || 'No time recorded'}
        </Txt>
        <Txt muted size={font.sm}>Last worked {dayStr(r.last_day)} ({ago(r.last_day)})</Txt>
        {badges.length ? <View style={styles.badgeRow}>{badges.map((b) => <Badge key={b.label} label={b.label} tone={b.tone} />)}</View> : null}
      </View>
    </ReportCard>
  );
}

// ---------- Bull-wise ----------

function BullCard({ r, rows }: { r: any; rows: any[] }) {
  const badges: { label: string; tone: Tone }[] = [];
  const most = bestOf(rows, 'total_minutes'), fastest = bestOf(rows, 'kg_per_hour');
  if (most && r.total_minutes === most) badges.push({ label: 'Most hours', tone: 'warn' });
  if (fastest != null && r.kg_per_hour === fastest) badges.push({ label: 'Fastest', tone: 'info' });
  if (r.timed_batches < r.batches) badges.push({ label: `No time on ${r.batches - r.timed_batches} of ${r.batches} batches`, tone: 'neutral' });
  return (
    <ReportCard>
      <View style={styles.reportHead}>
        {r.name ? <Txt bold>{r.name}</Txt> : <Txt bold color={colors.warn}>No bull set</Txt>}
        <Txt muted size={font.sm}>{fmt(r.batches, 0)} {r.batches === 1 ? 'batch' : 'batches'} · {fmt(r.days_worked, 0)} {r.days_worked === 1 ? 'day' : 'days'}</Txt>
      </View>
      <Meta parts={[r.ganugas?.length && `On ${list(r.ganugas)}`, r.employees?.length && `with ${list(r.employees)}`]} />
      <View style={styles.metricRow}>
        <Metric label="Worked" value={hmShort(r.total_minutes)} strong />
        <Metric label="Per batch" value={hmShort(r.avg_minutes)} />
        <Metric label="Per day" value={hmShort(r.minutes_per_day)} />
        <Metric label="Longest" value={hmShort(r.longest_minutes)} />
      </View>
      <GroupMoney r={r} />
      {r.time_share_pct ? (
        <View>
          <Meter pct={r.time_share_pct} />
          <Txt muted size={font.xs}>{pct(r.time_share_pct)} of all hours worked in this period</Txt>
        </View>
      ) : null}
      <View style={styles.reportFoot}>
        {has(r.input_kg) || has(r.oil_litres) ? (
          <Txt muted size={font.sm}>
            {[has(r.input_kg) && `${fmt(r.input_kg, 3)} kg crushed`, r.kg_per_hour != null && `${fmt(r.kg_per_hour, 1)} kg/h`,
              has(r.oil_litres) && `${fmt(r.oil_litres, 3)} L oil`, r.yield_pct != null && `yield ${pct(r.yield_pct)}`].filter(Boolean).join(' · ')}
          </Txt>
        ) : null}
        <Txt muted size={font.sm}>Last worked {dayStr(r.last_day)} ({ago(r.last_day)})</Txt>
        {badges.length ? <View style={styles.badgeRow}>{badges.map((b) => <Badge key={b.label} label={b.label} tone={b.tone} />)}</View> : null}
      </View>
    </ReportCard>
  );
}

// ---------- Product-wise ----------

function ProductCard({ r }: { r: any }) {
  const unit = r.part === 'oil' ? 'L' : 'kg';
  return (
    <ReportCard>
      <View style={styles.reportHead}>
        {r.name ? <Txt bold>{r.name}</Txt> : <Txt bold color={colors.warn}>{r.part === 'oil' ? 'No Oil Product Set' : 'No Oil Cake Product Set'}</Txt>}
        <Badge label={r.part === 'oil' ? 'Oil' : 'Oil Cake'} tone={r.part === 'oil' ? 'info' : 'neutral'} />
      </View>
      <View style={styles.metricRow}>
        <Metric label="Batches" value={fmt(r.batches, 0)} />
        <Metric label="Made" value={fmt(r.qty, 3)} unit={unit} strong />
        <Metric wide label="Selling price" value={r.price == null ? 'No price set' : `${money(r.price)} / ${unit}`} tone={r.price == null ? 'warn' : undefined} />
        <Metric wide label="Value" value={r.value == null ? '-' : money(r.value)} strong />
      </View>
      {r.share_pct != null ? (
        <View>
          <Meter pct={r.share_pct} />
          <Txt muted size={font.xs}>{pct(r.share_pct)} of all output value in this period</Txt>
        </View>
      ) : null}
      {r.price == null && r.id != null ? <Txt size={font.sm}><GoTo href="/masters?kind=product">Set its price in Master data &gt; Products</GoTo></Txt> : null}
    </ReportCard>
  );
}

// ---------- Wastage & damage ----------

function WastageCard({ r, totals }: { r: any; totals: any }) {
  const high = r.wastage_pct != null && totals.wastage_pct != null && r.wastage_pct > totals.wastage_pct + 0.5;
  return (
    <ReportCard onPress={() => router.navigate(`/production/${r.id}` as any)}>
      <View style={styles.reportHead}>
        <BatchName r={r} />
        {r.wastage_pct != null ? <Badge label={`${pct(r.wastage_pct)} of input`} tone={high ? 'warn' : 'neutral'} /> : null}
      </View>
      <Meta parts={[r.ganuga_name ?? missing('Choose Ganuga'), r.material_name ?? missing('Choose material')]} />
      <View style={styles.metricRow}>
        <Metric label="Wastage" value={fmt(r.wastage_kg, 3)} unit="kg" strong tone={high ? 'warn' : undefined} />
        <Metric label="Input" value={fmt(r.input_qty_kg, 3)} unit="kg" />
        <Metric label="Damage quantity" value={fmt(r.damage_qty, 3)} />
      </View>
      {r.damage_reason || high ? (
        <View style={styles.reportFoot}>
          {r.damage_reason ? <Txt size={font.sm}>Reason: {r.damage_reason}</Txt> : null}
          {high ? <View style={styles.badgeRow}><Badge label={`Above the period's ${pct(totals.wastage_pct)}`} tone="warn" /></View> : null}
        </View>
      ) : null}
    </ReportCard>
  );
}

/** Output value, seed cost and margin tiles, with the note under them. */
const MoneyTiles = ({ t }: { t: any }) => (!('output_value' in t) ? null : (
  <>
    <View style={styles.statRow}>
      <Stat wide label="Output value" value={money(t.output_value)} />
      <Stat wide label="Seed cost" value={money(t.seed_cost)} />
      <Stat wide label="Margin" value={money(t.margin)} tone={Number(t.margin) < 0 ? 'bad' : 'ok'} />
    </View>
    <MoneyNote t={t} />
  </>
));

/** The totals tiles of one view. */
function Totals({ view, t }: { view: string; t: any }) {
  if (view === 'products') return (
    <>
      <View style={styles.statRow}>
        <Stat label="Products" value={fmt(t.products, 0)} />
        <Stat label="Oil" value={fmt(t.oil_litres, 3)} unit="L" />
        <Stat label="Oil cake" value={fmt(t.cake_kg, 3)} unit="kg" />
        <Stat wide label="Output value" value={money(t.output_value)} />
      </View>
      <MoneyNote t={t} />
    </>
  );
  if (view === 'batches') return (
    <>
    <View style={styles.statRow}>
      <Stat label="Batches" value={fmt(t.batches, 0)} unit={t.open ? `${t.open} open` : undefined} />
      <Stat label="Input" value={fmt(t.input_kg, 3)} unit="kg" />
      <Stat label="Oil" value={fmt(t.oil_litres, 3)} unit="L" />
      <Stat label="Oil cake" value={fmt(t.cake_kg, 3)} unit="kg" />
      <Stat label="Oil yield" value={pct(t.yield_pct)} />
      <Stat label="Hours run" value={hours(t.total_minutes)} unit="h" />
      <Stat label="Crushing speed" value={fmt(t.kg_per_hour, 1)} unit="kg/h" />
    </View>
    <MoneyTiles t={t} />
    </>
  );
  if (view === 'ganuga') return (
    <>
    <View style={styles.statRow}>
      <Stat label="Ganugas" value={fmt(t.groups, 0)} />
      <Stat label="Batches" value={fmt(t.batches, 0)} />
      <Stat label="Oil" value={fmt(t.oil_litres, 3)} unit="L" />
      <Stat label="Oil yield" value={pct(t.yield_pct)} />
      <Stat label="Hours run" value={hours(t.total_minutes)} unit="h" />
      <Stat label="Crushing speed" value={fmt(t.kg_per_hour, 1)} unit="kg/h" />
    </View>
    <MoneyTiles t={t} />
    </>
  );
  if (view === 'bulls') return (
    <>
    <View style={styles.statRow}>
      <Stat label="Bulls" value={fmt(t.groups, 0)} />
      <Stat label="Batches" value={fmt(t.batches, 0)} />
      <Stat label="Hours worked" value={hours(t.total_minutes)} unit="h" />
      <Stat label="Per batch" value={hm(t.avg_minutes)} />
      <Stat label="Crushing speed" value={fmt(t.kg_per_hour, 1)} unit="kg/h" />
    </View>
    <MoneyTiles t={t} />
    </>
  );
  return (
    <View style={styles.statRow}>
      <Stat label="Batches" value={fmt(t.batches, 0)} />
      <Stat label="Wastage" value={fmt(t.wastage_kg, 3)} unit="kg" />
      <Stat label="Wastage of input" value={pct(t.wastage_pct)} />
      <Stat label="Damage quantity" value={fmt(t.damage_qty, 3)} />
    </View>
  );
}

const EMPTY: Record<string, string> = {
  batches: 'No batches in this period.',
  ganuga: 'No batches in this period.',
  bulls: 'No batches in this period.',
  products: 'No oil or oil cake made in this period.',
  wastage: 'No wastage or damage in this period.',
};

const NOTE: Record<string, string> = {
  batches: 'Each batch with what went in and what came out. Tap a batch to open it.',
  ganuga: 'One card per Ganuga, biggest oil output first.',
  bulls: 'One card per bull, most hours first. Hours come from the start and end times on each batch.',
  products: 'What the batches made, one card per oil and oil cake product, highest value first: quantity made x its selling price.',
  wastage: 'Batches with wastage, damage or a damage reason. For the record only: they do not change stock.',
};

export default function Reports() {
  // Sales opens first (the user, 2026-12-05); ?tab=production opens Production, ?tab=sales or none Sales.
  // A manager sees only Production, without money and without Product-wise (dev-logins).
  const { isAdmin } = useAuth();
  const params = useLocalSearchParams<{ tab?: string }>();
  const tab = !isAdmin || params.tab === 'production' ? 'production' : 'sales';
  const setTab = (t: string) => router.setParams({ tab: t === 'production' ? 'production' : undefined, view: undefined });
  const [view, setView] = useState('batches');
  // one date range for both tabs; empty = everything
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { data, error } = useQuery({
    queryKey: ['reports', view, from, to],
    queryFn: () => api<{ rows: any[]; totals: any }>(`/reports/${view}?from=${from}&to=${to}`),
    staleTime: 0,
    enabled: tab === 'production' && (isAdmin || view !== 'products'), // the Sales tab fetches its own
  });
  const rows = error ? [] : data?.rows;
  // 50 cards at a time (the totals cover every row); a new view or new dates start again from 50
  const [cards, moreCards] = useShowMore(data && !error ? rows : undefined, `${view}|${from}|${to}`);
  const render = (r: any) => {
    if (view === 'ganuga') return <GanugaCard r={r} rows={data!.rows} totals={data!.totals} />;
    if (view === 'bulls') return <BullCard r={r} rows={data!.rows} />;
    if (view === 'wastage') return <WastageCard r={r} totals={data!.totals} />;
    if (view === 'products') return <ProductCard r={r} />;
    return <BatchCard r={r} />;
  };
  return (
    <Screen title="Reports" subtitle={tab === 'sales'
      ? 'Sales and production reports. Leave the dates empty to see everything.'
      : `${isAdmin ? 'Sales and production' : 'Production'} reports. Leave the dates empty to see everything. Empty draft batches are left out.`}>
      {isAdmin ? <Tabs options={TABS} value={tab} onChange={setTab} /> : null}
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      {tab === 'sales' ? <SalesReports from={from} to={to} /> : <>
      <Chips options={isAdmin ? VIEWS : VIEWS.filter((v) => v.value !== 'products')} value={view} onChange={setView} />
      <Txt muted size={font.sm}>{NOTE[view]}</Txt>
      <ExportActions name={`report-${view}`} params={{ from, to }} print />
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      {data && !error ? <Totals view={view} t={data.totals} /> : null}
      {/* the rows belong to the view they were fetched for; while another view loads, show the spinner */}
      <CardGrid items={data && !error ? cards : error ? [] : undefined} render={render} min={size.reportCard}
        keyOf={(r: any, i) => `${view}-${r.id ?? 'none'}-${r.part ?? ''}-${i}`} empty={EMPTY[view]} />
      {moreCards}
      </>}
    </Screen>
  );
}
