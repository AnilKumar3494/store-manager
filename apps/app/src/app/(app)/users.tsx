// Users (admin only, dev-logins): who can sign in and with which role, when each was last seen and from which device,
// and every sign-in try. Add a user, change name / phone / role, reset a password, make inactive (asks first).
// There is always at least one active admin (the server refuses the change that would leave none).
import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLES, roleLabel } from '@oilstore/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ChipField } from '@/lib/form';
import { colors, font, styles } from '@/lib/theme';
import { Badge, Banner, Btn, Card, Collapsible, DataList, Input, Screen, Txt, dateTime, errText, type Col } from '@/lib/ui';

const ROLE_CHOICES = ROLES.map((r) => ({ value: r.value, label: r.label, tone: r.value === 'admin' ? 'info' as const : 'neutral' as const }));

/** "Chrome on Windows", "Expo Go on Android": enough to tell devices apart. */
export function deviceName(ua?: string | null) {
  if (!ua) return 'Unknown device';
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iOS/i.test(ua) ? 'iPhone / iPad' : /Windows/i.test(ua) ? 'Windows'
    : /Mac OS|Macintosh/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : '';
  const app = /okhttp|Expo|Dalvik|CFNetwork/i.test(ua) ? 'Phone app' : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome'
    : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return os ? `${app} on ${os}` : app;
}

type Form = { id?: number; username: string; name: string; phone: string; role: string; password: string; active?: boolean };
const empty: Form = { username: '', name: '', phone: '', role: 'manager', password: '' };

export default function Users() {
  const qc = useQueryClient();
  const { user: me } = useAuth();
  const { data: users, error } = useQuery({ queryKey: ['users'], queryFn: () => api<any[]>('/users') });
  const { data: logins } = useQuery({ queryKey: ['users', 'logins'], queryFn: () => api<any[]>('/users/logins') });
  const [form, setForm] = useState<Form | null>(null);
  const [bad, setBad] = useState<{ field?: string; text: string } | null>(null);
  const [asking, setAsking] = useState<'inactive' | 'active' | 'reset' | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [notice, setNotice] = useState('');
  const set = (k: keyof Form, v: any) => { setForm((f) => (f ? { ...f, [k]: v } : f)); if (bad?.field === k) setBad(null); };
  const open = (u: any) => {
    setForm(u ? { id: u.id, username: u.username, name: u.name ?? '', phone: u.phone ?? '', role: u.role, password: '', active: u.active } : { ...empty });
    setBad(null); setAsking(null); setNewPassword(''); setNotice('');
  };
  const done = (msg: string) => { qc.invalidateQueries({ queryKey: ['users'] }); setNotice(msg); setForm(null); setAsking(null); setNewPassword(''); };
  const fail = (e: any) => setBad({ field: e?.data?.field, text: errText(e) });

  const save = useMutation({
    mutationFn: (f: Form) => (f.id
      ? api(`/users/${f.id}`, { method: 'PUT', body: { name: f.name, phone: f.phone, role: f.role } })
      : api('/users', { method: 'POST', body: f })),
    onSuccess: (_r, f) => done(f.id ? `Saved ${f.name || f.username}.` : `Added ${f.name || f.username}. They can sign in with username "${f.username.trim().toLowerCase()}" and the password you typed.`),
    onError: fail,
  });
  const change = useMutation({
    mutationFn: (body: any) => api(`/users/${form!.id}`, { method: 'PUT', body }),
    onSuccess: (_r, body) => done(body.password ? `Password reset for ${form!.name || form!.username}. Their devices are signed out; give them the new password.`
      : body.active ? `${form!.name || form!.username} can sign in again.` : `${form!.name || form!.username} can no longer sign in.`),
    onError: fail,
  });

  const cols: Col[] = [
    { key: 'name', label: 'Name', flex: 2, primary: true, render: (r) => (
      <View>
        <Txt bold>{r.name ?? r.username}{r.id === me?.id ? <Txt muted size={font.xs}> (you)</Txt> : null}</Txt>
        <Txt muted size={font.xs}>{r.username}{r.phone ? ` · ${r.phone}` : ''}</Txt>
      </View>) },
    { key: 'role', label: 'Role', render: (r) => <Badge label={roleLabel(r.role)} tone={r.role === 'admin' ? 'info' : 'neutral'} /> },
    { key: 'active', label: 'Status', render: (r) => <Badge label={r.active ? 'Active' : 'Inactive'} tone={r.active ? 'ok' : 'warn'} /> },
    { key: 'last_seen_at', label: 'Last Seen', flex: 2, render: (r) => (
      <View>
        <Txt>{r.last_seen_at ? dateTime(r.last_seen_at) : 'Never signed in'}</Txt>
        {r.last_seen_at ? <Txt muted size={font.xs}>{deviceName(r.last_device)}{r.last_ip ? ` · ${r.last_ip}` : ''}{r.devices ? ` · ${r.devices} signed-in ${r.devices === 1 ? 'device' : 'devices'}` : ''}</Txt> : null}
      </View>) },
  ];
  const loginCols: Col[] = [
    { key: 'ts', label: 'When', render: (r) => <Txt>{dateTime(r.ts)}</Txt> },
    { key: 'username', label: 'Who', render: (r) => <Txt>{r.name ?? r.username ?? '-'}</Txt> },
    { key: 'ok', label: 'Result', render: (r) => <Badge label={r.ok ? 'Signed In' : 'Wrong Password'} tone={r.ok ? 'ok' : 'bad'} /> },
    { key: 'ip', label: 'Device', flex: 2, render: (r) => <Txt muted>{deviceName(r.user_agent)}{r.ip ? ` · ${r.ip}` : ''}</Txt> },
  ];

  const editing = form?.id != null;
  return (
    <Screen title="Users" subtitle="Who can sign in, with which role. Admins see everything and approve changes; managers do the day-to-day work."
      scrollTop={form ? form.id ?? 'new' : null} actions={<Btn label="+ Add User" onPress={() => open(null)} />}>
      {notice ? <Banner tone="ok">{notice}</Banner> : null}
      {error ? <Banner tone="bad">{errText(error)}</Banner> : null}

      {form ? (
        <Card style={styles.formCard}>
          <Txt bold color={colors.primary} style={styles.sectionTitle}>{editing ? `Edit ${form.name || form.username}` : 'Add User'}</Txt>
          {bad && !bad.field ? <Banner tone="bad">{bad.text}</Banner> : null}
          <View style={styles.formGrid}>
            <Input label="Name" value={form.name} onChangeText={(v) => set('name', v)} placeholder="Full name" />
            {editing ? <Input label="Username" value={form.username} editable={false} hint="A username cannot be changed." />
              : <Input label="Username" value={form.username} onChangeText={(v) => set('username', v)} autoCapitalize="none" autoCorrect={false}
                  placeholder="e.g. ravi" hint="What they type to sign in. Capitals do not matter." error={bad?.field === 'username' ? bad.text : undefined} />}
            <Input label="Phone" value={form.phone} onChangeText={(v) => set('phone', v)} keyboardType="phone-pad" />
            <ChipField label="Role" value={form.role} onChange={(v) => set('role', v)} choices={ROLE_CHOICES}
              hint={form.role === 'admin' ? 'Sees everything, approves changes, manages users.' : 'Day-to-day work: no money figures, sales reports, approvals or users.'} />
            {!editing ? (
              <Input label="First Password" value={form.password} onChangeText={(v) => set('password', v)} autoCapitalize="none" autoCorrect={false}
                hint="Give it to them; they can change it in My Account." error={bad?.field === 'password' ? bad.text : undefined} />
            ) : null}
          </View>
          <View style={styles.screenActions}>
            <Btn label={editing ? 'Save Changes' : 'Add User'} loading={save.isPending} onPress={() => save.mutate(form)} />
            <Btn kind="ghost" label="Cancel" onPress={() => setForm(null)} />
          </View>

          {editing ? (
            <>
              <Txt bold color={colors.primary} style={styles.sectionTitle}>Password and Access</Txt>
              <View style={styles.screenActions}>
                <Btn small kind="ghost" label="Reset Password" onPress={() => setAsking('reset')} />
                {form.active
                  ? <Btn small kind="caution" label="Make Inactive" onPress={() => setAsking('inactive')} />
                  : <Btn small label="Make Active" onPress={() => setAsking('active')} />}
              </View>
              {asking === 'reset' ? (
                <Banner tone="warn">
                  <Txt bold color={colors.warn}>Reset {form.name || form.username}'s password?</Txt>
                  <Txt color={colors.warn}>Every device they are signed in on is signed out. Give them the new password.</Txt>
                  <View style={styles.formGrid}>
                    <Input label="New Password" value={newPassword} onChangeText={setNewPassword} autoCapitalize="none" autoCorrect={false}
                      error={bad?.field === 'password' ? bad.text : undefined} />
                  </View>
                  <View style={styles.screenActions}>
                    <Btn small kind="caution" label="Reset Password" loading={change.isPending}
                      onPress={() => (newPassword.trim() ? change.mutate({ password: newPassword }) : setBad({ field: 'password', text: 'Type the new password.' }))} />
                    <Btn small kind="ghost" label="Cancel" onPress={() => setAsking(null)} />
                  </View>
                </Banner>
              ) : null}
              {asking === 'inactive' ? (
                <Banner tone="warn">
                  <Txt bold color={colors.warn}>Make {form.name || form.username} inactive?</Txt>
                  <Txt color={colors.warn}>They are signed out everywhere and can no longer sign in. What they saved stays, with their name.</Txt>
                  <View style={styles.screenActions}>
                    <Btn small kind="caution" label="Make Inactive" loading={change.isPending} onPress={() => change.mutate({ active: false })} />
                    <Btn small kind="ghost" label="Cancel" onPress={() => setAsking(null)} />
                  </View>
                </Banner>
              ) : null}
              {asking === 'active' ? (
                <Banner tone="ok">
                  <Txt bold color={colors.ok}>Make {form.name || form.username} active again?</Txt>
                  <Txt color={colors.ok}>They can sign in again with their password.</Txt>
                  <View style={styles.screenActions}>
                    <Btn small label="Make Active" loading={change.isPending} onPress={() => change.mutate({ active: true })} />
                    <Btn small kind="ghost" label="Cancel" onPress={() => setAsking(null)} />
                  </View>
                </Banner>
              ) : null}
            </>
          ) : null}
        </Card>
      ) : null}

      <DataList rows={users} cols={cols} onPress={open} empty="No users yet." />

      <Collapsible title="Recent Sign-ins" summary={logins ? `Last ${logins.length}` : undefined} style={styles.sectionTitle}>
        <Txt muted size={font.sm}>Every sign-in try, right or wrong, with the device and its internet address.</Txt>
        <DataList rows={logins} cols={loginCols} empty="Nobody has signed in yet." />
      </Collapsible>
    </Screen>
  );
}

