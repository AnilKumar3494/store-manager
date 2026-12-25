// Admin notifications (dev-notifications): the count for the bell, refreshed every 60 s and after any save (the
// MutationCache in app/_layout.tsx), and the bell itself. Managers fetch nothing (the server refuses them anyway).
import React from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { useAuth } from './auth';
import { colors, font, styles } from './theme';
import { Txt } from './ui';

/** How many notifications wait for this admin (0 for a manager). */
export function useNotificationCount() {
  const { isAdmin } = useAuth();
  const { data } = useQuery({
    queryKey: ['notifications', 'waiting', 'all'], enabled: isAdmin, refetchInterval: 60_000,
    queryFn: () => api<any>('/notifications?status=waiting'),
  });
  return isAdmin ? (data?.counts?.waiting ?? 0) : 0;
}

/** The bell in the sidebar header (wide screens): "Notifications" with the waiting count. */
export function NotificationBell({ active }: { active?: boolean }) {
  const { isAdmin } = useAuth();
  const n = useNotificationCount();
  if (!isAdmin) return null;
  return (
    <Pressable onPress={() => router.navigate('/notifications' as any)} style={[styles.bell, active && styles.sidebarItemActive]}
      accessibilityLabel={`Notifications, ${n} waiting`}>
      <Txt color={colors.white} bold={active}>🔔 Notifications</Txt>
      {n ? <View style={styles.bellCount}><Txt oneLine size={font.xs} bold color={colors.warn}>{String(n)}</Txt></View> : null}
    </Pressable>
  );
}
