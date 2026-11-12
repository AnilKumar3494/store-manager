import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { colors, space } from '@/lib/theme';
import { Badge, Banner, Btn, Card, DataList, Input, Screen, Txt, dateStr, errText, fmt, statusTone, today } from '@/lib/ui';

export default function Closing() {
  const { can, isAdmin } = useAuth();
  const qc = useQueryClient();
  const [date, setDate] = useState(today());
  const [physical, setPhysical] = useState<Record<string, string>>({});
  const [reason, setReason] = useState<Record<string, string>>({});
  const [meta, setMeta] = useState({ counted_by: '', verified_by: '', remarks: '' });
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  const { data: rows } = useQuery({ queryKey: ['closing-preview', date], queryFn: () => api<any[]>(`/closing/preview?date=${date}`) });
  const { data: history } = useQuery({ queryKey: ['closings'], queryFn: () => api<any[]>('/closings') });

  const submit = useMutation({
    mutationFn: () => api('/closings', { body: {
      closing_date: date, ...meta,
      lines: (rows ?? []).map((r) => ({
        item_key: r.item_key, name: r.name, unit: r.unit, book: r.book,
        physical: physical[r.item_key] === undefined || physical[r.item_key] === '' ? null : Number(physical[r.item_key]),
        reason: reason[r.item_key] ?? '',
      })),
    } }),
    onSuccess: () => { qc.invalidateQueries(); setPhysical({}); setReason({}); setMsg({ tone: 'ok', text: isAdmin ? 'Closing saved and posted.' : 'Closing submitted for admin approval.' }); },
    onError: (e) => setMsg({ tone: 'bad', text: errText(e) }),
  });

  const variance = (r: any) => {
    const p = physical[r.item_key];
    return p === undefined || p === '' ? null : Number(p) - r.book;
  };

  const cols = [
    { key: 'name', label: 'Item', flex: 1.6, primary: true, render: (r: any) => <Txt bold>{r.name} <Txt muted size={12}>({r.unit})</Txt></Txt> },
    { key: 'opening', label: 'Opening', align: 'right' as const, render: (r: any) => <Txt>{fmt(r.opening, 3)}</Txt> },
    { key: 'qty_in', label: 'In', align: 'right' as const, render: (r: any) => <Txt color={colors.ok}>{fmt(r.qty_in, 3)}</Txt> },
    { key: 'qty_out', label: 'Out', align: 'right' as const, render: (r: any) => <Txt color={colors.danger}>{fmt(r.qty_out, 3)}</Txt> },
    { key: 'book', label: 'Book stock', align: 'right' as const, render: (r: any) => <Txt bold>{fmt(r.book, 3)}</Txt> },
    { key: 'physical', label: 'Physical count', flex: 1.2, render: (r: any) => (
      <Input value={physical[r.item_key] ?? ''} onChangeText={(t) => setPhysical((p) => ({ ...p, [r.item_key]: t }))}
        keyboardType="decimal-pad" placeholder="count" style={{ minWidth: 90 }} />) },
    { key: 'variance', label: 'Variance', align: 'right' as const, render: (r: any) => {
      const x = variance(r);
      return <Txt bold color={x == null ? colors.muted : x === 0 ? colors.ok : colors.danger}>{x == null ? '-' : `${x > 0 ? '+' : ''}${fmt(x, 3)}`}</Txt>;
    } },
    { key: 'reason', label: 'Variance reason', flex: 1.3, render: (r: any) => (
      <Input value={reason[r.item_key] ?? ''} onChangeText={(t) => setReason((p) => ({ ...p, [r.item_key]: t }))} placeholder="reason" />) },
  ];

  return (
    <Screen title="Daily closing" subtitle="Book stock is calculated from the ledger. Enter physical counts to find variances.">
      {msg ? <Banner tone={msg.tone}>{msg.text}</Banner> : null}
      <View style={{ maxWidth: 260 }}><Input label="Closing date (YYYY-MM-DD)" value={date} onChangeText={setDate} /></View>
      <DataList rows={rows} cols={cols} />
      {can('closing.submit') ? (
        <Card style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            <Input label="Counted by" value={meta.counted_by} onChangeText={(t) => setMeta({ ...meta, counted_by: t })} />
            <Input label="Verified by" value={meta.verified_by} onChangeText={(t) => setMeta({ ...meta, verified_by: t })} />
            <Input label="Remarks" value={meta.remarks} onChangeText={(t) => setMeta({ ...meta, remarks: t })} />
          </View>
          <Txt muted size={13}>Variances are posted to the ledger once an admin approves the closing.</Txt>
          <Btn label={isAdmin ? 'Save and post closing' : 'Submit closing for approval'} loading={submit.isPending}
            onPress={() => { setMsg(null); submit.mutate(); }} />
        </Card>
      ) : null}

      <Txt bold size={17}>Previous closings</Txt>
      <DataList rows={history} empty="No closings yet." cols={[
        { key: 'closing_date', label: 'Date', primary: true, render: (r) => <Txt bold>{dateStr(r.closing_date)}</Txt> },
        { key: 'status', label: 'Status', render: (r) => <Badge label={r.status} tone={statusTone(r.status)} /> },
        { key: 'counted_by', label: 'Counted by' },
        { key: 'verified_by', label: 'Verified by' },
        { key: 'submitted_by_name', label: 'Submitted by' },
        { key: 'variance', label: 'Items with variance', align: 'right', render: (r) => (
          <Txt>{(r.lines as any[]).filter((l) => l.physical != null && Number(l.physical) !== Number(l.book)).length}</Txt>) },
      ]} />
    </Screen>
  );
}
