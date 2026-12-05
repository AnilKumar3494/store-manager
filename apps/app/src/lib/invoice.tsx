// Invoice of a sale on phones and tablets: the API's printable page turned into a PDF file, to share
// (WhatsApp, email, Drive...) or to print. The web version is invoice.web.tsx.
import React, { useState } from 'react';
import { View } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { apiBase } from './api';
import { styles } from './theme';
import { Banner, Btn } from './ui';

const page = async (id: number | string) => {
  const res = await fetch(`${apiBase()}/sales/${id}/invoice`);
  if (!res.ok) throw new Error('Could not load the invoice. Check your connection and try again.');
  return res.text();
};

/** "Invoice SI-0003.pdf" (only characters every app accepts in a file name). */
const fileName = (invoiceNo?: string | null, id?: number | string) =>
  `Invoice ${String(invoiceNo || `#${id}`).replace(/[^A-Za-z0-9 ._-]/g, '-')}.pdf`;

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
    let out = uri;
    try { // give the file a readable name; keep the printer's own name if that fails
      const dest = new File(Paths.cache, fileName(invoiceNo, id));
      await new File(uri).move(dest, { overwrite: true });
      out = dest.uri;
    } catch {}
    if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
    await Sharing.shareAsync(out, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: fileName(invoiceNo, id) });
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
