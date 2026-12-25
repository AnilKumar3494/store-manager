import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { intakeNet, measuredZero } from '@oilstore/shared';
import { DraftLinks } from '@/lib/drafts';
import { MoreRows, usePaged } from '@/lib/paging';
import { ExportActions } from '@/lib/exports';
import { DateRange } from '@/lib/form';
import { font, styles } from '@/lib/theme';
import { Badge, Banner, Btn, DataList, Screen, Txt, dateStr, dateTime, errText, fmt, money, statusTone, type Col } from '@/lib/ui';

export default function IntakeList() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [notice, setNotice] = useState('');
  const list = usePaged(['intake', 'list', from, to], `/intake?from=${from}&to=${to}`); // 50 at a time
  const { rows: data, error } = list;
  const qc = useQueryClient();
  // "Request review": the admins see it under Notifications (dev-notifications)
  const ask = useMutation({
    mutationFn: (r: any) => api(`/intake/${r.id}/review-request`, { body: {} }),
    onSuccess: (_x, r) => { qc.invalidateQueries({ queryKey: ['intake'] }); setNotice(`Review of ${r.lot_name ?? r.lot_no ?? 'this entry'} requested. The admins will see it under Notifications.`); },
    onError: (e) => setNotice(errText(e)),
  });

  const cols: Col[] = [
    { key: 'purchase_date', label: 'Date', min: 5.5, render: (r) => <Txt>{dateStr(r.purchase_date)}</Txt> },
    { key: 'material_name', label: 'Material', flex: 2, min: 8, primary: true, render: (r) => (
      <View>
        <Txt bold>{r.material_name ?? 'No material'}</Txt>
        <Txt muted size={font.xs}>{r.lot_no ?? `#${r.id}`}</Txt>
      </View>) },
    { key: 'grade', label: 'Grade', min: 3.5 },
    { key: 'supplier_name', label: 'Supplier', flex: 2, min: 7 },
    { key: 'invoice_no', label: 'Invoice', hideOnPhone: true },
    { key: 'net', label: 'Weight (kg)', min: 5, align: 'right', render: (r) => <Txt>{fmt(intakeNet(r), 3)}</Txt> },
    { key: 'moisture_pct', label: 'Moisture %', min: 5, align: 'right', render: (r) => <Txt>{fmt(r.moisture_pct)}</Txt> },
    { key: 'total_value', label: 'Value', min: 5.5, align: 'right', render: (r) => <Txt>{money(r.total_value)}</Txt> },
    { key: 'quality_status', label: 'Quality', min: 6.5, render: (r) => (r.quality_status ? <Badge label={r.quality_status} tone={statusTone(r.quality_status)} /> : <Txt muted>-</Txt>) },
    { key: 'posted', label: 'Stock', min: 8, render: (r) => (
      <View style={styles.badgeRow}>
      {r.posted ? <Badge label="In stock" tone="ok" />
        // sends a review request to the admins; once sent it says so (who and when on the entry itself)
        : r.quality_status === 'Needs review' ? (r.review_id
          ? <Badge label="Review Requested" tone="ok" />
          : <Badge label="Request Review" tone="info" onPress={() => ask.mutate(r)} />)
        : <Badge label="Not in stock" />}
      {/* measured weight typed as 0 with a supplier weight: 0 kg went into stock, often meant as "not weighed yet" */}
      {measuredZero(r) ? <Badge label="Measured 0 kg" tone="warn" /> : null}
      </View>) },
  ];

  return (
    <Screen title="Raw material intake" subtitle="Raw material purchases. Only Accepted entries add to stock."
      actions={<Btn label="+ New entry" onPress={() => router.navigate('/intake/new' as any)} />}>
      <DraftLinks prefixes={['intake:']} />
      <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      <ExportActions name="intake" params={{ from, to }} />
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      {notice ? <Banner tone="info">{notice}</Banner> : null}
      <DataList rows={error ? [] : data} cols={cols} onPress={(r) => router.navigate(`/intake/${r.id}` as any)} empty="No intake entries yet." />
      {!error && data ? <MoreRows shown={data.length} total={list.total} more={list.more} loading={list.loading} onMore={list.loadMore} /> : null}
    </Screen>
  );
}
