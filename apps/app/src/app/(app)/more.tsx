import React from 'react';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { roleLabel } from '@oilstore/shared';
import { useAuth } from '@/lib/auth';
import { styles } from '@/lib/theme';
import { Btn, Card, Screen, Txt } from '@/lib/ui';
import { navFor, useNavLabel } from './_layout';
import { useNotificationCount } from '@/lib/notifications';

export default function More() {
  const { user, isAdmin, signOut } = useAuth();
  const labelOf = useNavLabel();
  const waiting = useNotificationCount();
  return (
    <Screen title="More">
      {/* admins: notifications first (dev-notifications) */}
      {isAdmin ? (
        <Pressable onPress={() => router.navigate('/notifications' as any)}>
          <Card><Txt bold>🔔 Notifications{waiting ? ` (${waiting})` : ''}</Txt></Card>
        </Pressable>
      ) : null}
      {navFor(isAdmin).filter((n) => !n.tab).map((n) => (
        <Pressable key={n.href} onPress={() => router.navigate(n.href as any)}>
          <Card><Txt bold>{labelOf(n)}</Txt></Card>
        </Pressable>
      ))}
      {/* who is signed in on this phone */}
      <Card>
        <Txt bold>{user?.name ?? user?.username}</Txt>
        <Txt muted>{roleLabel(user?.role)} · {user?.username}</Txt>
        <View style={styles.screenActions}>
          <Btn small kind="ghost" label="My Account" onPress={() => router.navigate('/account' as any)} />
          <Btn small kind="ghost" label="Sign Out" onPress={signOut} />
        </View>
      </Card>
    </Screen>
  );
}
