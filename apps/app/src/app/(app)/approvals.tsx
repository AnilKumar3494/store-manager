import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { space } from '@/lib/theme';
import { Badge, Banner, Btn, Card, Chips, Screen, Txt, dateTime, errText, statusTone } from '@/lib/ui';

const typeLabel: Record<string, string> = {
  output: 'Production output', adjustment: 'Damage / adjustment', override: 'Stock override', closing: 'Daily closing',
};

function describe(a: any): string {
  const p = a.payload ?? {};
  if (a.type === 'output') return `Batch ${p.batch_no ?? `#${a.ref_id}`}: add produced oil and oil cake to stock`;
  if (a.type === 'adjustment') return `${p.summary ?? ''}${p.reason ? ` · ${p.reason}` : ''}`;
  if (a.type === 'override') return p.summary ?? 'Issue beyond available stock';
  if (a.type === 'closing') return `Closing for ${p.closing_date ?? ''}: post stock count variances`;
  return '';
}

export default function Approvals() {
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const [status, setStatus] = useState('pending');
  const [error, setError] = useState('');
  const { data } = useQuery({ queryKey: ['approvals', status], queryFn: () => api<any[]>(`/approvals${status ? `?status=${status}` : ''}`) });

  const decide = useMutation({
    mutationFn: (x: { id: number; decision: string }) => api(`/approvals/${x.id}/decide`, { body: { decision: x.decision } }),
    onSuccess: () => qc.invalidateQueries(),
    onError: (e) => setError(errText(e)),
  });

  return (
    <Screen title="Approvals" subtitle={isAdmin ? 'Requests waiting for your decision' : 'Your requests and their status'}>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <Chips value={status} onChange={setStatus}
        options={[{ value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }, { value: '', label: 'All' }]} />
      {!data ? null : data.length === 0 ? <Card><Txt muted>Nothing here.</Txt></Card> : data.map((a) => (
        <Card key={a.id} style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
            <Txt bold>{typeLabel[a.type] ?? a.type}</Txt>
            <Badge label={a.status} tone={statusTone(a.status)} />
          </View>
          <Txt>{describe(a)}</Txt>
          <Txt muted size={13}>Requested by {a.requested_by_name ?? '-'} · {dateTime(a.created_at)}
            {a.decided_by_name ? ` · Decided by ${a.decided_by_name}` : ''}</Txt>
          {isAdmin && a.status === 'pending' ? (
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Btn label="Approve" small loading={decide.isPending} onPress={() => { setError(''); decide.mutate({ id: a.id, decision: 'approved' }); }} />
              <Btn label="Reject" small kind="danger" onPress={() => { setError(''); decide.mutate({ id: a.id, decision: 'rejected' }); }} />
            </View>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
