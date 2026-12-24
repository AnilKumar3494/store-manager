import React, { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ShareChart, TrendChart } from '@/lib/charts';
import { DateRange } from '@/lib/form';
import { colors, styles } from '@/lib/theme';
import { Banner, Screen, Stat, Tabs, Txt, errText, fmt, money, toYmd } from '@/lib/ui';

interface Share { id: number | null; name: string | null; value: any; batches: number }
interface Data {
  totals: { batches: number; input_kg: any; oil_litres: any; cake_kg: any; wastage_kg: any; total_minutes: number; yield_pct: any };
  oils: Share[]; materials: Share[]; ganugas: Share[]; bulls: Share[]; bull_hours: Share[];
  days: { day: string; input_kg: any; oil_litres: any; batches: number }[];
}

interface SalesShare { id: number | string | null; name: string | null; value: any; sales: number }
interface SalesData {
  totals: { sales: number; total_value: any; paid: any; not_paid: any; gst_total: any; round_off: any; litres: any; kg: any; received: any };
  days: { day: string; value: any; sales: number }[];
  products: SalesShare[]; customers: SalesShare[]; channels: SalesShare[]; modes: SalesShare[];
}

/** The two tabs: Production first and the default; ?tab=sales in the link opens Sales. */
const TABS = [
  { value: 'production', label: 'Production' },
  { value: 'sales', label: 'Sales' },
];

/** The last 30 days, today included (the device's date). */
const last30 = () => {
  const d = new Date();
  const to = toYmd(d);
  d.setDate(d.getDate() - 29);
  return [toYmd(d), to];
};

const shares = (rows?: { name: string | null; value: any }[]) => (rows ?? []).map((r) => ({ label: r.name ?? 'Not set', value: Number(r.value) || 0 }));

/** A green heading over a group of charts. */
const Section = ({ title }: { title: string }) => <Txt bold color={colors.primary}>{title}</Txt>;

const has = (v: any) => v != null && Number(v) !== 0;
const litresKg = (t: any) => [t.litres != null && `${fmt(t.litres, 3)}\u00a0L`, t.kg != null && `${fmt(t.kg, 3)}\u00a0kg`].filter(Boolean).join(' · ');

// Production, top to bottom: how much (the figures), how it went day by day, what was made, who did the work.
function ProductionTab({ from, to }: { from: string; to: string }) {
  const { data, error } = useQuery({
    queryKey: ['dashboard', 'production', from, to],
    queryFn: () => api<Data>(`/dashboard/production?from=${from}&to=${to}`),
    staleTime: 0,
  });
  const t = data?.totals;
  const days = data?.days ?? [];
  return (
    <>
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      {t ? (
        <View style={styles.statRow}>
          <Stat label="Batches" value={fmt(t.batches, 0)} />
          <Stat label="Input" value={fmt(t.input_kg, 3)} unit="kg" />
          <Stat label="Oil" value={fmt(t.oil_litres, 3)} unit="L" />
          <Stat label="Oil cake" value={fmt(t.cake_kg, 3)} unit="kg" />
          <Stat label="Oil yield" value={t.yield_pct == null ? '-' : `${fmt(t.yield_pct)}%`} />
          <Stat label="Hours run" value={fmt((t.total_minutes ?? 0) / 60, 1)} unit="h" />
        </View>
      ) : null}
      {data && !error ? (
        <>
          <Section title="Day by Day" />
          <View style={styles.chartGrid}>
            <TrendChart title="Daily production" days={days.map((d) => d.day)} series={[
              { label: 'Input', unit: 'kg', values: days.map((d) => Number(d.input_kg) || 0) },
              { label: 'Oil', unit: 'L', values: days.map((d) => Number(d.oil_litres) || 0) },
            ]} />
          </View>

          <Section title="What Was Made" />
          <View style={styles.chartGrid}>
            <ShareChart title="Oil by product" items={shares(data.oils)} unit="L" />
            <ShareChart title="Raw material used" items={shares(data.materials)} unit="kg" />
          </View>

          <Section title="Who Did the Work" />
          <View style={styles.chartGrid}>
            <ShareChart title="Oil by Ganuga" items={shares(data.ganugas)} unit="L" />
            <ShareChart title="Oil by bull" items={shares(data.bulls)} unit="L" />
            <ShareChart title="Hours worked by bull" items={shares(data.bull_hours)} unit="h" digits={1}
              empty="No batch in this period has a start and end time." />
          </View>
        </>
      ) : null}
    </>
  );
}

// Sales, top to bottom: the figures, sales day by day, what sold and through which channel, who bought, money received.
// Every figure as the server stored it (the same queries as Reports > Sales).
function SalesTab({ from, to }: { from: string; to: string }) {
  const { data, error } = useQuery({
    queryKey: ['dashboard', 'sales', from, to],
    queryFn: () => api<SalesData>(`/dashboard/sales?from=${from}&to=${to}`),
    staleTime: 0,
  });
  const t = data?.totals;
  const days = data?.days ?? [];
  const empty = 'No sales in this period.';
  return (
    <>
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      {t ? (
        <View style={styles.statRow}>
          <Stat label="Sales" value={fmt(t.sales, 0)} />
          <Stat wide label="Total value" value={money(t.total_value)} />
          <Stat wide label="Paid" value={money(t.paid)} />
          <Stat wide label="Not paid yet" value={money(t.not_paid)} tone={has(t.not_paid) ? 'warn' : undefined} />
          <Stat wide label="Sold" value={litresKg(t) || '-'} />
        </View>
      ) : null}
      {data && !error ? (
        <>
          <Section title="Day by Day" />
          <View style={styles.chartGrid}>
            <TrendChart title="Daily sales" days={days.map((d) => d.day)} format={money} empty={empty}
              series={[{ label: 'Sales value', values: days.map((d) => Number(d.value) || 0) }]} />
          </View>

          <Section title="What Sold" />
          <View style={styles.chartGrid}>
            <ShareChart title="Sales by product" items={shares(data.products)} format={money} empty={empty}
              note={has(t!.round_off) ? `Line amounts with GST. The round-off (${money(t!.round_off)}) belongs to no product, so these add up to the total value less it.` : 'Line amounts with GST.'} />
            <ShareChart title="Sales by channel" items={shares(data.channels)} format={money} empty={empty} />
          </View>

          <Section title="Who Bought" />
          <View style={styles.chartGrid}>
            <ShareChart title="Sales by customer" items={shares(data.customers)} format={money} empty={empty} />
          </View>

          <Section title="Money Received" />
          <View style={styles.chartGrid}>
            <ShareChart title="Money received by payment type" items={shares(data.modes)} format={money}
              empty="No payment recorded against these sales."
              note={Number(t!.received) !== Number(t!.paid)
                ? `Payments recorded against these sales (${money(t!.received)}). More than Paid (${money(t!.paid)}) when a sale was paid more than its total.`
                : 'Payments recorded against these sales, whatever day they came in.'} />
          </View>
        </>
      ) : null}
    </>
  );
}

export default function Dashboard() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const { isAdmin } = useAuth(); // a manager sees the Production tab only (dev-logins)
  const tab = isAdmin && params.tab === 'sales' ? 'sales' : 'production';
  const setTab = (x: string) => router.setParams({ tab: x === 'sales' ? 'sales' : undefined });
  const [[from, to], setRange] = useState(last30);
  return (
    <Screen title="Dashboard" subtitle={`${tab === 'sales' ? 'Sales' : 'Production'} for the dates picked (the last 30 days to start). Clear both dates to see every day.`}>
      {isAdmin ? <Tabs options={TABS} value={tab} onChange={setTab} /> : null}
      <DateRange from={from} to={to} onChange={(a, b) => setRange([a, b])} />
      {/* only the tab shown is fetched */}
      {tab === 'sales' ? <SalesTab from={from} to={to} /> : <ProductionTab from={from} to={to} />}
    </Screen>
  );
}
