// Invoice of a sale in a browser: the API's printable page opens in a new tab with the print window,
// where "Save as PDF" makes the file to send. The phone version is invoice.tsx.
import React from 'react';
import { View } from 'react-native';
import { withToken, apiBase } from './api';
import { styles } from './theme';
import { Btn } from './ui';

/** "Print / Save PDF" and "View invoice" for a saved sale. The invoice shows the sale as saved. */
export function InvoiceActions({ id }: { id: number | string; invoiceNo?: string | null }) {
  const open = (print: boolean) => window.open(withToken(`${apiBase()}/sales/${id}/invoice${print ? '?print=1' : ''}`), '_blank');
  return (
    <View style={styles.screenActions}>
      <Btn small label="Print / Save PDF" onPress={() => open(true)} />
      <Btn small kind="ghost" label="View invoice" onPress={() => open(false)} />
    </View>
  );
}
