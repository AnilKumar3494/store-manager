import React from 'react';
import { Redirect } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { DataList, Screen, Txt, dateTime } from '@/lib/ui';

/** Short, readable summary of what changed. */
function summary(a: any): string {
  const o = a.old_value ?? {}, n = a.new_value ?? {};
  if (a.old_value && a.new_value) {
    const changed = Object.keys(n).filter((k) => JSON.stringify(n[k]) !== JSON.stringify(o[k]) && k !== 'created_at');
    return changed.slice(0, 6).map((k) => `${k}: ${o[k] ?? '∅'} → ${n[k] ?? '∅'}`).join(' · ') || 'No field changes';
  }
  if (a.new_value) return Object.entries(n).filter(([k, x]) => x != null && !['id', 'created_at'].includes(k)).slice(0, 5).map(([k, x]) => `${k}: ${x}`).join(' · ');
  return '';
}

export default function Audit() {
  const { isAdmin } = useAuth();
  const { data } = useQuery({ queryKey: ['audit'], queryFn: () => api<any[]>('/audit'), enabled: isAdmin });
  if (!isAdmin) return <Redirect href="/" />;
  return (
    <Screen title="Audit log" subtitle="Who changed what, and when (latest 300)">
      <DataList rows={data} cols={[
        { key: 'ts', label: 'When', primary: true, render: (r) => <Txt bold>{dateTime(r.ts)}</Txt> },
        { key: 'user_name', label: 'User' },
        { key: 'action', label: 'Action' },
        { key: 'entity', label: 'Record', render: (r) => <Txt>{r.entity}{r.entity_id ? ` #${r.entity_id}` : ''}</Txt> },
        { key: 'details', label: 'Details', flex: 3, render: (r) => <Txt muted size={13}>{summary(r)}</Txt> },
      ]} />
    </Screen>
  );
}
