import React from 'react';
import { Pressable } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { Btn, Card, Screen, Txt } from '@/lib/ui';
import { NAV } from './_layout';

export default function More() {
  const { user, isAdmin, logout } = useAuth();
  const items = NAV.filter((n) => !n.tab && (!n.admin || isAdmin));
  return (
    <Screen title="More" subtitle={`Signed in as ${user?.name ?? user?.username}`}>
      <Card style={{ padding: 0 }}>
        {items.map((n, i) => (
          <Pressable key={n.href} onPress={() => router.navigate(n.href as any)}
            style={{ padding: 16, borderTopWidth: i ? 1 : 0, borderColor: '#DCE2D8' }}>
            <Txt>{n.label}</Txt>
          </Pressable>
        ))}
      </Card>
      <Btn label="Sign out" kind="ghost" onPress={logout} />
    </Screen>
  );
}
