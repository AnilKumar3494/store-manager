// My Account (dev-logins): who is signed in, change your own password, sign out.
import React, { useState } from 'react';
import { View } from 'react-native';
import { roleLabel } from '@oilstore/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { styles } from '@/lib/theme';
import { Banner, Btn, Card, Input, KV, Screen, Txt, errText } from '@/lib/ui';

export default function Account() {
  const { user, signOut } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [bad, setBad] = useState<{ field?: string; text: string } | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const change = async () => {
    setBad(null); setDone(false); setBusy(true);
    try {
      await api('/auth/password', { method: 'POST', body: { current, next } });
      setCurrent(''); setNext(''); setDone(true);
    } catch (e: any) { setBad({ field: e?.data?.field, text: errText(e) }); } finally { setBusy(false); }
  };

  return (
    <Screen title="My Account" actions={<Btn kind="ghost" label="Sign Out" onPress={signOut} />}>
      <Card style={styles.formCard}>
        <KV label="Name" value={user?.name ?? '-'} />
        <KV label="Username" value={user?.username ?? '-'} />
        <KV label="Role" value={roleLabel(user?.role)} />
        <Txt muted>{user?.role === 'admin'
          ? 'Admins see everything, approve changes to finalised sales and manage users.'
          : 'Managers do the day-to-day work. Money figures, sales reports, approvals, users, prices and saving stock below zero are for admins.'}</Txt>
      </Card>
      <Card style={styles.formCard}>
        <Txt bold>Change Password</Txt>
        {done ? <Banner tone="ok">Password changed. Your other devices are signed out.</Banner> : null}
        {bad && !bad.field ? <Banner tone="bad">{bad.text}</Banner> : null}
        <View style={styles.formGrid}>
          <Input label="Current Password" value={current} onChangeText={(v) => { setCurrent(v); setDone(false); }} secureTextEntry
            autoCapitalize="none" error={bad?.field === 'current' ? bad.text : undefined} />
          <Input label="New Password" value={next} onChangeText={(v) => { setNext(v); setDone(false); }} secureTextEntry
            autoCapitalize="none" error={bad?.field === 'next' ? bad.text : undefined} />
        </View>
        <View style={styles.screenActions}>
          <Btn label="Change Password" loading={busy} onPress={change} />
        </View>
      </Card>
    </Screen>
  );
}
