// Invoice of a sale on phones and tablets: the API's printable page turned into a PDF file, to share
// (WhatsApp, email, Drive...) or to print. The web version is invoice.web.tsx.
import React, { useState } from 'react';
import { View } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
// The legacy file API on purpose: its cacheDirectory is the app's own folder in Expo Go too, the one
// expo-sharing may read. A file moved with the newer File / Paths API was refused there
// ("Not allowed to read file under given URL").
import * as FileSystem from 'expo-file-system/legacy';
import { withToken, apiBase } from './api';
import { styles } from './theme';
import { Banner, Btn } from './ui';

const page = async (id: number | string) => {
  const res = await fetch(withToken(`${apiBase()}/sales/${id}/invoice`));
  if (!res.ok) throw new Error('Could not load the invoice. Check your connection and try again.');
  return res.text();
};

/** "Invoice_SI-0003.pdf" (no spaces, only characters every app accepts in a file name). */
const fileName = (invoiceNo?: string | null, id?: number | string) =>
  `Invoice_${String(invoiceNo || id).replace(/[^A-Za-z0-9._-]/g, '-')}.pdf`;

/** A copy of the PDF under a readable name in the app's cache, or null when that cannot be made. */
const named = async (uri: string, name: string) => {
  if (!FileSystem.cacheDirectory) return null;
  try {
    const dest = FileSystem.cacheDirectory + name;
    await FileSystem.deleteAsync(dest, { idempotent: true });
    await FileSystem.copyAsync({ from: uri, to: dest });
    return dest;
  } catch { return null; }
};

/** "Share PDF" and "Print" for a saved sale. The invoice shows the sale as saved. */
export function InvoiceActions({ id, invoiceNo }: { id: number | string; invoiceNo?: string | null }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const run = (what: string, fn: () => Promise<void>) => async () => {
    setError(''); setBusy(what);
    try { await fn(); } catch (e: any) { setError(e?.message ?? 'Something went wrong'); } finally { setBusy(''); }
  };
  const share = run('share', async () => {
    const { uri } = await Print.printToFileAsync({ html: await page(id) });
    if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
    const name = fileName(invoiceNo, id);
    const options = { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: name };
    const copy = await named(uri, name);
    if (copy) {
      try { await Sharing.shareAsync(copy, options); return; } catch {} // refused: share the printer's own file
    }
    await Sharing.shareAsync(uri, options);
  });
  const print = run('print', async () => Print.printAsync({ html: await page(id) }));
  return (
    <>
      <View style={styles.screenActions}>
        <Btn small label="Share PDF" loading={busy === 'share'} onPress={share} />
        <Btn small kind="ghost" label="Print" loading={busy === 'print'} onPress={print} />
      </View>
      {error ? <Banner tone="bad">{error}</Banner> : null}
    </>
  );
}
