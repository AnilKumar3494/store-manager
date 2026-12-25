// Approvals: changes to finalised records, waiting for an admin. Approve saves the change; Reject leaves the record as it
// is. No logins yet, so anyone who opens this screen can decide (it becomes admin-only once logins exist).
import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { REVIEW_STATUSES } from '@oilstore/shared';
import { api } from '@/lib/api';
import { ChangeSummary } from '@/lib/salesForm';
import { colors, font, styles } from '@/lib/theme';
import { Badge, Banner, Btn, Card, Chips, GoTo, Input, Screen, Txt, dateTime, errText, statusTone } from '@/lib/ui';

const CHIPS = [{ value: 'pending', label: 'Waiting' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }, { value: 'all', label: 'All' }];
const KIND: Record<string, { label: string; href: (id: number) => string }> = {
  sales: { label: 'Sale', href: (id) => `/sales/${id}` },
};

export default function Approvals() {
  const [status, setStatus] = useState('pending');
  const { data, error } = useQuery({ queryKey: ['reviews', status], queryFn: () => api<any>(`/reviews?status=${status}`) });
  const counts = data?.counts;
  const chips = CHIPS.map((c) => ({ ...c, label: counts ? `${c.label} (${counts[c.value] ?? 0})` : c.label }));
  return (
    <Screen title="Approvals" subtitle="Changes to finalised sales wait here. Approve saves the change; Reject leaves the sale as it is.">
      <Chips options={chips} value={status} onChange={setStatus} />
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      {data && !data.rows.length ? <Txt muted>{status === 'pending' ? 'Nothing is waiting for review.' : 'No requests here.'}</Txt> : null}
      {(data?.rows ?? []).map((r: any) => <Request key={r.id} r={r} />)}
    </Screen>
  );
}

/** One request: what it changes, why, and (while waiting) Approve / Reject with an optional note. */
function Request({ r }: { r: any }) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [short, setShort] = useState(''); // approving would take stock below zero
  const done = () => { qc.invalidateQueries({ queryKey: ['reviews'] }); qc.invalidateQueries({ queryKey: ['sales'] }); qc.invalidateQueries({ queryKey: ['stock'] }); };
  const decide = useMutation({
    mutationFn: ({ how, override }: { how: 'approve' | 'reject'; override?: boolean }) => api(`/reviews/${r.id}/${how}`, { body: { note, override } }),
    onSuccess: done,
    onError: (e: any) => (e?.data?.code === 'INSUFFICIENT_STOCK' ? setShort(errText(e)) : setError(errText(e))),
  });
  const go = (how: 'approve' | 'reject', override = false) => { setError(''); setShort(''); decide.mutate({ how, override }); };
  const kind = KIND[r.entity];
  const label = REVIEW_STATUSES.find((s) => s.value === r.status)?.label ?? r.status;
  const [noting, setNoting] = useState(false);
  // record_name is "SI-0211 · Sai Stores": the customer leads, the invoice goes on the small line
  const [invoice, ...rest] = String(r.record_name ?? `#${r.entity_id}`).split(' · ');
  const who = rest.join(' · ') || invoice;
  const meta = [`${kind?.label ?? r.entity} ${rest.length ? invoice : ''}`.trim(),
    `sent${r.requested_by_name ? ` by ${r.requested_by_name}` : ''} ${dateTime(r.requested_at)}`].join(' · ');
  return (
    <Card style={styles.reviewCard}>
      <View style={styles.reviewHead}>
        <View style={styles.reviewTitle}>
          <Txt bold size={font.md}>{kind ? <GoTo href={kind.href(r.entity_id)}>{who}</GoTo> : who}</Txt>
          <Txt muted size={font.sm}>{meta}</Txt>
          {r.decided_at ? <Txt muted size={font.sm}>{label}{r.decided_by_name ? ` by ${r.decided_by_name}` : ''} · {dateTime(r.decided_at)}</Txt> : null}
        </View>
        <Badge label={label} tone={statusTone(r.status)} />
      </View>
      <View style={styles.reviewReason}>
        <Txt>{r.reason ? `“${r.reason}”` : <Txt muted>No reason given</Txt>}</Txt>
      </View>
      {r.entity === 'sales' ? <ChangeSummary snapshot={r.snapshot} changes={r.changes} /> : null}
      {r.decision_note ? <Txt muted size={font.sm}>Admin note: {r.decision_note}</Txt> : null}
      {error ? <Banner tone="bad">{error}</Banner> : null}
      {r.status === 'pending' ? (
        <>
          {noting ? (
            <View style={styles.formGrid}>
              <Input label="Note (optional)" value={note} onChangeText={setNote} placeholder="Why it was approved or rejected" autoFocus />
            </View>
          ) : null}
          {short ? (
            <Banner tone="warn">
              <Txt bold color={colors.warn}>{short}. Approving this change would take stock below zero.</Txt>
              <View style={styles.screenActions}>
                <Btn small kind="danger" label="Approve anyway" loading={decide.isPending} onPress={() => go('approve', true)} />
                <Btn small kind="ghost" label="Cancel" onPress={() => setShort('')} />
              </View>
            </Banner>
          ) : (
            <View style={styles.reviewActions}>
              <Btn label="Approve" loading={decide.isPending && decide.variables?.how === 'approve'} onPress={() => go('approve')} />
              <Btn label="Reject" kind="danger" loading={decide.isPending && decide.variables?.how === 'reject'} onPress={() => go('reject')} />
              {!noting ? <Btn small kind="ghost" label="Add Note" onPress={() => setNoting(true)} /> : null}
            </View>
          )}
        </>
      ) : null}
    </Card>
  );
}
