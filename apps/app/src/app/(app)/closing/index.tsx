// Daily Closing: the list of days (dev-daily-closing). Each day with its sales, the cash expected and counted, and
// whether an admin closed it. Opens on the last 30 days (today included); clear both dates to see every day.
import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { MoreRows, usePaged } from '@/lib/paging';
import { ExportActions } from '@/lib/exports';
import { DateRange } from '@/lib/form';
import { font } from '@/lib/theme';
import { ClosingBadges, DiffText, whenText } from '@/lib/closing';
import { Banner, Btn, DataList, Screen, Txt, dateLong, errText, fmt, money, toYmd, today, type Col } from '@/lib/ui';

const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return toYmd(d); };
const weekday = (v: string) => new Date(`${v}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' });

const cols: Col[] = [
  { key: 'day', label: 'Day', min: 8, primary: true, render: (r) => (
    <View>
      <Txt bold>{dateLong(r.day)}</Txt>
      <Txt muted size={font.xs}>{r.day === today() ? 'Today' : weekday(r.day)}</Txt>
    </View>) },
  { key: 'sales', label: 'Sales', min: 7, align: 'right', render: (r) => (
    <View>
      <Txt bold oneLine>{money(r.total_value)}</Txt>
      <Txt muted size={font.xs}>{r.sales ? `${fmt(r.sales, 0)} sale${r.sales === 1 ? '' : 's'}` : 'No sales'}</Txt>
    </View>) },
  { key: 'cash_expected', label: 'Cash Expected', min: 7, align: 'right', render: (r) => <Txt oneLine>{money(r.cash_expected)}</Txt> },
  { key: 'cash_counted', label: 'Cash Counted', min: 7, align: 'right', render: (r) => <Txt oneLine>{r.cash_counted == null ? '-' : money(r.cash_counted)}</Txt> },
  { key: 'difference', label: 'Difference', min: 6.5, align: 'right', render: (r) => <DiffText d={r.difference} /> },
  { key: 'activity', label: 'Recorded', min: 8, hideOnPhone: true, render: (r) => (
    <Txt muted size={font.sm}>{[r.batches ? `${fmt(r.batches, 0)} batch${r.batches === 1 ? '' : 'es'}` : '', r.intake_entries ? `${fmt(r.intake_entries, 0)} intake` : '',
      r.stock_rows ? `${fmt(r.stock_rows, 0)} stock move${r.stock_rows === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ') || 'Nothing'}</Txt>) },
  { key: 'status', label: 'Status', min: 9, render: (r) => (
    <View>
      <ClosingBadges status={r.status} changed={r.changed} />
      {r.closed_by || r.closed_at ? <Txt muted size={font.xs}>{[r.closed_by, whenText(r.closed_at)].filter(Boolean).join(' · ')}</Txt> : null}
    </View>) },
];

export default function ClosingList() {
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(today());
  const list = usePaged(['closing', 'list', from, to], `/closing?from=${from}&to=${to}`);
  const { rows, error } = list;
  return (
    <Screen title="Daily Closing" subtitle="Each day's sales, money, production and stock in one place. An admin counts the cash and closes the day."
      actions={<Btn label="Today" onPress={() => router.navigate(`/closing/${today()}` as any)} />}>
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      <ExportActions name="closing" params={{ from, to }} print />
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      <DataList rows={error ? [] : rows} cols={cols} onPress={(r) => router.navigate(`/closing/${r.day}` as any)} empty="No days in these dates." />
      {!error && rows ? <MoreRows shown={rows.length} total={list.total} more={list.more} loading={list.loading} onMore={list.loadMore} /> : null}
    </Screen>
  );
}
