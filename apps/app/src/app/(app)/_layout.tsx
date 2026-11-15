import React from 'react';
import { Pressable, View } from 'react-native';
import { Slot, router, usePathname } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, font, styles } from '@/lib/theme';
import { Txt, useTablet, useWide } from '@/lib/ui';

interface NavItem { href: string; label: string; tab?: boolean; short?: string } // short: the label on the phone tab bar

// Phone tab bar (store manager): Intake, Stock, Production, then More with everything else.
export const NAV: NavItem[] = [
  { href: '/', label: 'Dashboard' },
  { href: '/intake', label: 'Raw material intake', short: 'Intake', tab: true },
  { href: '/stock', label: 'Stock', tab: true },
  { href: '/production', label: 'Production', tab: true },
  { href: '/dispatch', label: 'Dispatch' },
  { href: '/closing', label: 'Daily closing' },
  { href: '/reports', label: 'Reports' },
  { href: '/masters', label: 'Master data' },
  { href: '/audit', label: 'Audit log' },
  { href: '/form-demo', label: 'Form inputs (demo)' }, // review-only; remove when real forms exist
];

const isActive = (path: string, href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(href + '/'));

export default function AppShell() {
  const path = usePathname();
  const wide = useWide();
  const tablet = useTablet();

  if (wide) {
    return (
      <View style={styles.shellWide}>
        <View style={[styles.sidebar, tablet && styles.sidebarSlim]}>
          <Txt size={font.lg} bold color={colors.white}>Oil Store</Txt>
          <Txt size={font.xs} color={colors.sidebarMuted} style={styles.sidebarSub}>Store Manager</Txt>
          {NAV.map((n) => (
            <Pressable key={n.href} onPress={() => router.navigate(n.href as any)}
              style={[styles.sidebarItem, isActive(path, n.href) && styles.sidebarItemActive]}>
              <Txt color={colors.white} bold={isActive(path, n.href)}>{n.label}</Txt>
            </Pressable>
          ))}
        </View>
        <View style={styles.fill}><Slot /></View>
      </View>
    );
  }

  const tabs = NAV.filter((n) => n.tab);
  const moreActive = !tabs.some((t) => isActive(path, t.href));
  return (
    <SafeAreaView style={styles.shellPhone} edges={['top', 'bottom']}>
      <View style={styles.fill}><Slot /></View>
      <View style={styles.tabBar}>
        {[...tabs, { href: '/more', label: 'More' } as NavItem].map((t) => {
          const active = t.href === '/more' ? moreActive : isActive(path, t.href);
          return (
            <Pressable key={t.href} onPress={() => router.navigate(t.href as any)}
              style={[styles.tab, active && styles.tabActive]}>
              <Txt size={font.xs} bold={active} color={active ? colors.primary : colors.muted}>{t.short ?? t.label}</Txt>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}
