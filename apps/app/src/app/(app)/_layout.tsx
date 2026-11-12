import React from 'react';
import { Pressable, View } from 'react-native';
import { Slot, router, usePathname } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, space } from '@/lib/theme';
import { Txt, useWide } from '@/lib/ui';

interface NavItem { href: string; label: string; tab?: boolean }

export const NAV: NavItem[] = [
  { href: '/', label: 'Dashboard', tab: true },
  { href: '/inward', label: 'Inward', tab: true },
  { href: '/stock', label: 'Stock' },
  { href: '/production', label: 'Production', tab: true },
  { href: '/dispatch', label: 'Dispatch', tab: true },
  { href: '/closing', label: 'Daily closing' },
  { href: '/reports', label: 'Reports' },
  { href: '/masters', label: 'Master data' },
  { href: '/audit', label: 'Audit log' },
];

const isActive = (path: string, href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(href + '/'));

export default function AppShell() {
  const path = usePathname();
  const wide = useWide();

  if (wide) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.bg }}>
        <View style={{ width: 232, backgroundColor: colors.primaryDark, padding: space.lg, gap: space.xs }}>
          <Txt size={22} bold color="#fff">Oil Store</Txt>
          <Txt size={12} color="#B9D3C7" style={{ marginBottom: space.lg }}>Store Manager</Txt>
          {NAV.map((n) => (
            <Pressable key={n.href} onPress={() => router.navigate(n.href as any)}
              style={{ paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8,
                backgroundColor: isActive(path, n.href) ? '#ffffff22' : 'transparent' }}>
              <Txt color="#fff" bold={isActive(path, n.href)}>{n.label}</Txt>
            </Pressable>
          ))}
        </View>
        <View style={{ flex: 1 }}><Slot /></View>
      </View>
    );
  }

  const tabs = NAV.filter((n) => n.tab);
  const moreActive = !tabs.some((t) => isActive(path, t.href));
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
      <View style={{ flex: 1 }}><Slot /></View>
      <View style={{ flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderColor: colors.border }}>
        {[...tabs, { href: '/more', label: 'More' }].map((t) => {
          const active = t.href === '/more' ? moreActive : isActive(path, t.href);
          return (
            <Pressable key={t.href} onPress={() => router.navigate(t.href as any)}
              style={{ flex: 1, alignItems: 'center', paddingVertical: 13, borderTopWidth: 3, borderColor: active ? colors.primary : 'transparent' }}>
              <Txt size={12} bold={active} color={active ? colors.primary : colors.muted}>{t.label}</Txt>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}
