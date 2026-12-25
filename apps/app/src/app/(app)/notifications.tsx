// Notifications for admins (dev-notifications): what needs an admin's eye, worked out by the server when read
// (apps/api/src/notifications.ts). Chips per kind with their counts, Waiting / Done, a card per item with Open and
// Done / Undo. Done is this admin's own: another admin still sees the item. Items drop off once they stop being true.
import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { NOTIFICATION_KINDS } from '@oilstore/shared';
import { api } from '@/lib/api';
import { colors, font, styles } from '@/lib/theme';
import { Badge, Banner, Btn, Card, Chips, Screen, Txt, dateTime, errText, type Tone } from '@/lib/ui';

const TONE: Record<string, Tone> = { review: 'info', change: 'info', override: 'bad', low: 'warn', owed: 'warn', unclosed: 'neutral' };
const LABEL: Record<string, string> = Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k.value, k.label]));
const ONE: Record<string, string> = {
  review: 'Review Request', change: 'Change Waiting', override: 'Below Zero', low: 'Low Stock', owed: 'Not Paid', unclosed: 'Day Not Closed',
};

export default function Notifications() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<'waiting' | 'done'>('waiting');
  const [kind, setKind] = useState('');
  const { data, error } = useQuery({
    queryKey: ['notifications', status, kind || 'all'], refetchInterval: 60_000,
    queryFn: () => api<any>(`/notifications?status=${status}${kind ? `&kind=${kind}` : ''}`),
  });
  const counts = data?.counts;
  const per = status === 'done' ? counts?.done_kinds : counts?.kinds;
  const total = status === 'done' ? counts?.done : counts?.waiting;
  const kindChips = [{ value: '', label: total != null ? `All (${total})` : 'All' },
    ...NOTIFICATION_KINDS.map((k) => ({ value: k.value, label: per ? `${k.label} (${per[k.value] ?? 0})` : k.label }))];
  const statusChips = [
    { value: 'waiting', label: counts ? `Waiting (${counts.waiting})` : 'Waiting' },
    { value: 'done', label: counts ? `Done (${counts.done})` : 'Done' },
  ];
  const mark = useMutation({
    mutationFn: ({ keys, how }: { keys: string[]; how: 'done' | 'undo' }) => api('/notifications/' + how, { body: { keys } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const rows: any[] = data?.rows ?? [];
  return (
    <Screen title="Notifications"
      subtitle="What needs an admin's eye. Items drop off by themselves once they are dealt with; Done hides one for you only.">
      <Chips options={statusChips} value={status} onChange={(v) => setStatus(v as any)} />
      <Chips options={kindChips} value={kind} onChange={setKind} />
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}
      {mark.error ? <Banner tone="bad">{errText(mark.error)}</Banner> : null}
      {data && !rows.length ? (
        <Txt muted>{status === 'waiting' ? 'Nothing is waiting. All clear.' : 'Nothing marked done here.'}</Txt>
      ) : null}
      {rows.length > 1 && status === 'waiting' ? (
        <View style={styles.screenActions}>
          <Btn small kind="ghost" label={`Mark All ${rows.length} Done`} loading={mark.isPending}
            onPress={() => mark.mutate({ keys: rows.map((r) => r.key), how: 'done' })} />
        </View>
      ) : null}
      {rows.map((r) => (
        <Card key={r.key} style={styles.noteCard}>
          <View style={styles.noteHead}>
            <View style={styles.noteText}>
              <Txt bold size={font.md}>{r.title}</Txt>
              {r.detail ? <Txt muted size={font.sm}>{r.detail}</Txt> : null}
              <Txt muted size={font.xs}>{dateTime(r.at)}{r.done_at ? ` · marked done ${dateTime(r.done_at)}` : ''}</Txt>
            </View>
            <Badge label={ONE[r.kind] ?? LABEL[r.kind] ?? r.kind} tone={TONE[r.kind] ?? 'neutral'} />
          </View>
          <View style={styles.screenActions}>
            {r.link ? <Btn small label="Open" onPress={() => router.navigate(r.link as any)} /> : null}
            {r.done
              ? <Btn small kind="ghost" label="Undo" onPress={() => mark.mutate({ keys: [r.key], how: 'undo' })} />
              : <Btn small kind="ghost" label="Done" onPress={() => mark.mutate({ keys: [r.key], how: 'done' })} />}
          </View>
        </Card>
      ))}
      {rows.length ? <Txt muted size={font.xs} color={colors.muted}>
        Below zero: saves of the last 7 days. Not paid: sales more than 30 days old. Days not closed: the last 30 days, days with something recorded.
      </Txt> : null}
    </Screen>
  );
}
