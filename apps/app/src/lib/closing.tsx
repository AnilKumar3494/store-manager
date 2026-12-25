// Daily Closing (dev-daily-closing): pieces shared by the list of days and the day page.
import React from 'react';
import { View } from 'react-native';
import { colors, styles } from './theme';
import { Badge, Txt, money } from './ui';

/** Closed / Reopened / Not Closed, plus Changed Since Closed. */
export function ClosingBadges({ status, changed }: { status?: string; changed?: number }) {
  return (
    <View style={styles.badgeRow}>
      {status === 'closed' ? <Badge label="Closed" tone="ok" /> : status === 'reopened' ? <Badge label="Reopened" tone="warn" /> : <Badge label="Not Closed" />}
      {changed ? <Badge label="Changed Since Closed" tone="warn" /> : null}
    </View>
  );
}

/** "+₹50" / "-₹150" / "₹0": counted minus expected. */
export const signedMoney = (d: number) => (d > 0 ? `+${money(d)}` : money(d));

/** Counted - expected, in yellow when it is not zero. */
export const DiffText = ({ d }: { d: number | null | undefined }) =>
  d == null ? <Txt muted>-</Txt> : <Txt bold oneLine color={d ? colors.warn : undefined}>{signedMoney(d)}</Txt>;

/** "24 Dec 2026, 9:10 pm" */
export const whenText = (v: any) => (v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');
