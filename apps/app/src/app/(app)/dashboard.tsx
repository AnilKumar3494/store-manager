import React, { useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ShareChart, TrendChart } from '@/lib/charts';
import { DateRange } from '@/lib/form';
import { colors, styles } from '@/lib/theme';
import { Banner, Screen, Stat, Txt, errText, fmt, toYmd } from '@/lib/ui';

interface Share { id: number | null; name: string | null; value: any; batches: number }
interface Data {
  totals: { batches: number; input_kg: any; oil_litres: any; cake_kg: any; wastage_kg: any; total_minutes: number; yield_pct: any };
  oils: Share[]; materials: Share[]; ganugas: Share[]; bulls: Share[]; bull_hours: Share[];
  days: { day: string; input_kg: any; oil_litres: any; batches: number }[];
}

/** The last 30 days, today included (the device's date). */
const last30 = () => {
  const d = new Date();
  const to = toYmd(d);
  d.setDate(d.getDate() - 29);
  return [toYmd(d), to];
};

const shares = (rows?: Share[]) => (rows ?? []).map((r) => ({ label: r.name ?? 'Not set', value: Number(r.value) || 0 }));

/** A green heading over a group of charts. */
const Section = ({ title }: { title: string }) => <Txt bold color={colors.primary}>{title}</Txt>;

// The page reads top to bottom: how much (the figures), how it went day by day, what was made, who did the work.
export default function Dashboard() {
  const [[from, to], setRange] = useState(last30);
  const { data, error } = useQuery({
    queryKey: ['dashboard', from, to],
    queryFn: () => api<Data>(`/dashboard/production?from=${from}&to=${to}`),
    staleTime: 0,
  });
  const t = data?.totals;
  const days = data?.days ?? [];
  return (
    <Screen title="Dashboard" subtitle="Production for the dates picked (the last 30 days to start). Clear both dates to see every day.">
      <DateRange from={from} to={to} onChange={(a, b) => setRange([a, b])} />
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
      <Txt muted>Sales charts come with the Sales module.</Txt>
    </Screen>
  );
}
