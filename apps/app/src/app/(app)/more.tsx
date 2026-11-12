import React from 'react';
import { router } from 'expo-router';
import { Pressable } from 'react-native';
import { Card, Screen, Txt } from '@/lib/ui';
import { NAV } from './_layout';

export default function More() {
  return (
    <Screen title="More">
      {NAV.filter((n) => !n.tab).map((n) => (
        <Pressable key={n.href} onPress={() => router.navigate(n.href as any)}>
          <Card><Txt bold>{n.label}</Txt></Card>
        </Pressable>
      ))}
    </Screen>
  );
}
