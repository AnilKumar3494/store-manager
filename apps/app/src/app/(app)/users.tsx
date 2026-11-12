import React, { useState } from 'react';
import { Redirect } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { FormFields, useValues, type FieldDef } from '@/lib/form';
import { Badge, Banner, Btn, Card, DataList, Screen, Txt, dateStr, errText } from '@/lib/ui';

const roleLabel: Record<string, string> = { admin: 'Admin', store_manager: 'Store manager' };

export default function Users() {
  const { isAdmin, user } = useAuth();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<any | null>(null);
  const [v, set, setAll] = useValues<Record<string, any>>({});
  const [error, setError] = useState('');
  const { data } = useQuery({ queryKey: ['users'], queryFn: () => api<any[]>('/users'), enabled: isAdmin });

  const fields: FieldDef[] = [
    { key: 'name', label: 'Full name' },
    ...(editing?.id ? [] : [{ key: 'username', label: 'Username' } as FieldDef]),
    { key: 'password', label: editing?.id ? 'New password (leave blank to keep)' : 'Password' },
    { key: 'role', label: 'Role', type: 'select', choices: [{ value: 'store_manager', label: 'Store manager' }, { value: 'admin', label: 'Admin' }] },
  ];

  const open = (u: any) => { setError(''); setEditing(u); setAll({ name: u.name ?? '', username: '', password: '', role: u.role ?? 'store_manager' }); };

  const save = useMutation({
    mutationFn: () => (editing?.id
      ? api(`/users/${editing.id}`, { method: 'PUT', body: { name: v.name, role: v.role, ...(v.password ? { password: v.password } : {}) } })
      : api('/users', { body: v })),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['users'] }); setEditing(null); },
    onError: (e) => setError(errText(e)),
  });
  const toggle = useMutation({
    mutationFn: (u: any) => api(`/users/${u.id}`, { method: 'PUT', body: { active: !u.active } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }),
    onError: (e) => setError(errText(e)),
  });

  if (!isAdmin) return <Redirect href="/" />;

  return (
    <Screen title="Users" subtitle="People who can sign in"
      actions={<Btn label="+ Add user" onPress={() => open({})} />}>
      {error && !editing ? <Banner tone="bad">{error}</Banner> : null}
      {editing ? (
        <Card style={{ gap: 12 }}>
          <Txt bold>{editing.id ? `Edit ${editing.username}` : 'New user'}</Txt>
          {error ? <Banner tone="bad">{error}</Banner> : null}
          <FormFields fields={fields} values={v} onChange={set} />
          <Btn label="Save" small loading={save.isPending} onPress={() => { setError(''); save.mutate(); }} />
          <Btn label="Cancel" kind="ghost" small onPress={() => setEditing(null)} />
        </Card>
      ) : null}
      <DataList rows={data} onPress={open} cols={[
        { key: 'name', label: 'Name', flex: 1.5, primary: true, render: (r) => <Txt bold>{r.name ?? r.username}</Txt> },
        { key: 'username', label: 'Username' },
        { key: 'role', label: 'Role', render: (r) => <Badge label={roleLabel[r.role] ?? r.role} tone={r.role === 'admin' ? 'info' : 'neutral'} /> },
        { key: 'created_at', label: 'Added', render: (r) => <Txt>{dateStr(r.created_at)}</Txt> },
        { key: 'active', label: 'Status', render: (r) => (
          r.id === user?.id ? <Badge label="You" tone="neutral" /> :
          <Btn small kind="ghost" label={r.active ? 'Active' : 'Disabled'} onPress={() => toggle.mutate(r)} />) },
      ]} />
    </Screen>
  );
}
