import React from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Redirect, Slot, router, usePathname } from 'expo-router';
import { roleLabel } from '@oilstore/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, font, styles } from '@/lib/theme';
import { Txt, useTablet, useWide } from '@/lib/ui';
import { NotificationBell, useNotificationCount } from '@/lib/notifications';

// short: the label on the phone tab bar; admin: shown to admins only (the server refuses the rest anyway)
interface NavItem { href: string; label: string; tab?: boolean; short?: string; admin?: boolean }

// Menu order (the user, 2026-12-02; Sales added after Intake on 2026-12-05): Production, Raw Material Intake, Sales,
// Reports, Stock, Dashboard, Master Data. Phone tab bar: the `tab` items in this order (Production, Intake, Sales, Stock),
// then More with everything else.
export const NAV: NavItem[] = [
  { href: '/production', label: 'Production', tab: true },
  { href: '/intake', label: 'Raw Material Intake', short: 'Intake', tab: true },
  { href: '/sales', label: 'Sales', tab: true },
  { href: '/closing', label: 'Daily Closing' }, // one day's figures, cash counted and closed by an admin (dev-daily-closing)
  { href: '/reports', label: 'Reports' },
  { href: '/stock', label: 'Stock', tab: true },
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/approvals', label: 'Approvals', admin: true }, // changes to finalised sales, waiting for an admin (2026-12-10)
  { href: '/activity', label: 'Activity', admin: true }, // who did what, from the audit log (dev-activity-log, 2026-12-24)
  { href: '/masters', label: 'Master Data' },
  { href: '/users', label: 'Users', admin: true }, // logins (dev-logins, 2026-12-24)
];
/** The menu a role sees. */
export const navFor = (admin: boolean) => NAV.filter((n) => admin || !n.admin);
/** Screens a manager cannot open (typed into the address bar): they go back to Production. */
const ADMIN_PATHS = ['/approvals', '/users', '/activity', '/notifications'];
// Dashboard, Sales, Daily closing and Audit log were "Coming soon" placeholders, taken out on 2026-11-18 until they are built.

/** An admin's menu says how many changes wait for approval: "Approvals (2)" (same query as the Approvals screen). */
export function useNavLabel() {
  const { isAdmin } = useAuth();
  const { data } = useQuery({ queryKey: ['reviews', 'pending'], queryFn: () => api<any>('/reviews?status=pending'), enabled: isAdmin });
  const waiting = data?.counts?.pending ?? 0;
  return (n: NavItem) => (n.href === '/approvals' && waiting ? `${n.label} (${waiting})` : n.label);
}

const isActive = (path: string, href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(href + '/'));

export default function AppShell() {
  const path = usePathname();
  const wide = useWide();
  const tablet = useTablet();
  const { user, loading, isAdmin, signOut } = useAuth();
  const labelOf = useNavLabel();
  const waiting = useNotificationCount(); // admins: shown on the phone's More tab
  if (loading) return <View style={styles.loginPage}><ActivityIndicator color={colors.primary} /></View>;
  if (!user) return <Redirect href="/login" />;
  if (!isAdmin && ADMIN_PATHS.some((p) => isActive(path, p))) return <Redirect href="/production" />;
  const nav = navFor(isAdmin);

  if (wide) {
    return (
      <View style={styles.shellWide}>
        <View style={[styles.sidebar, tablet && styles.sidebarSlim]}>
          <Txt size={font.lg} bold color={colors.white}>Oil Store</Txt>
          <Txt size={font.xs} color={colors.sidebarMuted} style={styles.sidebarSub}>Store Admin</Txt>
          {/* admins: the notification bell with its waiting count (dev-notifications) */}
          <NotificationBell active={isActive(path, '/notifications')} />
          {nav.map((n) => (
            <Pressable key={n.href} onPress={() => router.navigate(n.href as any)}
              style={[styles.sidebarItem, isActive(path, n.href) && styles.sidebarItemActive]}>
              <Txt color={colors.white} bold={isActive(path, n.href)}>{labelOf(n)}</Txt>
            </Pressable>
          ))}
          {/* who is signed in, at the bottom */}
          <View style={styles.sidebarUser}>
            <Txt color={colors.white} bold>{user.name ?? user.username}</Txt>
            <Txt size={font.xs} color={colors.sidebarMuted}>{roleLabel(user.role)}</Txt>
            <Pressable style={styles.sidebarLink} onPress={() => router.navigate('/account' as any)}>
              <Txt size={font.sm} color={colors.white}>My Account</Txt>
            </Pressable>
            <Pressable style={styles.sidebarLink} onPress={signOut}>
              <Txt size={font.sm} color={colors.white}>Sign Out</Txt>
            </Pressable>
          </View>
        </View>
        <View style={styles.fill}><Slot /></View>
      </View>
    );
  }

  const tabs = nav.filter((n) => n.tab);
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
              <Txt size={font.xs} bold={active} color={active ? colors.primary : colors.muted}>
                {t.href === '/more' && waiting ? `More (${waiting})` : t.short ?? t.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}
