// Export CSV and Print on phones and tablets (dev-exports): the file is downloaded into the app's cache folder with
// the sign-in header and handed to the share sheet (WhatsApp, e-mail, Drive, Files...). Print turns the API's printable
// page into a PDF (expo-print) and shares it, like Share PDF on an invoice. The browser version is exports.web.tsx.
import React, { useState } from 'react';
import { View } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
// the legacy file API on purpose: its cacheDirectory is the folder expo-sharing may read in Expo Go (see invoice.tsx)
import * as FileSystem from 'expo-file-system/legacy';
import { apiBase, getToken } from './api';
import { styles } from './theme';
import { Banner, Btn } from './ui';
import { exportQuery, fileNameOf, type ExportProps } from './exportsShared';

export type { ExportProps };

/** Only characters every app accepts in a file name. */
const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '_');

export function ExportActions({ name, params, print, label = 'Export CSV', extra }: ExportProps) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const qs = exportQuery(params);
  const headers = (): Record<string, string> => { const t = getToken(); return t ? { authorization: `Bearer ${t}` } : {}; };
  const run = (what: string, fn: () => Promise<void>) => async () => {
    setError(''); setBusy(what);
    try {
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
      await fn();
    } catch (e: any) { setError(e?.message ?? 'Something went wrong'); } finally { setBusy(''); }
  };
  const csv = (what: string) => run(what, async () => {
    if (!FileSystem.cacheDirectory) throw new Error('No folder to save the file in.');
    const tmp = `${FileSystem.cacheDirectory}export.csv`;
    const res = await FileSystem.downloadAsync(`${apiBase()}/export/${what}${qs}`, tmp, { headers: headers() });
    if (res.status !== 200) throw new Error(`Export failed (${res.status})`);
    const head = Object.entries(res.headers ?? {}).find(([k]) => k.toLowerCase() === 'content-disposition')?.[1];
    const dest = `${FileSystem.cacheDirectory}${safe(fileNameOf(head, `${what}.csv`))}`;
    await FileSystem.deleteAsync(dest, { idempotent: true });
    await FileSystem.moveAsync({ from: tmp, to: dest });
    await Sharing.shareAsync(dest, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: 'Export CSV' });
  });
  const pdf = run('print', async () => {
    const res = await fetch(`${apiBase()}/print/${name}${qs}`, { headers: headers() });
    if (!res.ok) throw new Error(`Could not load the report (${res.status}).`);
    const html = await res.text();
    const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? name;
    const { uri } = await Print.printToFileAsync({ html });
    const options = { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title };
    if (FileSystem.cacheDirectory) {
      try {
        const dest = `${FileSystem.cacheDirectory}${safe(title)}.pdf`;
        await FileSystem.deleteAsync(dest, { idempotent: true });
        await FileSystem.copyAsync({ from: uri, to: dest });
        await Sharing.shareAsync(dest, options);
        return;
      } catch {} // could not copy or share the named copy: share the printer's own file
    }
    await Sharing.shareAsync(uri, options);
  });
  return (
    <>
      <View style={styles.screenActions}>
        <Btn small kind="ghost" label={label} loading={busy === name} onPress={csv(name)} />
        {extra ? <Btn small kind="ghost" label={extra.label} loading={busy === extra.name} onPress={csv(extra.name)} /> : null}
        {print ? <Btn small kind="ghost" label="Share PDF" loading={busy === 'print'} onPress={pdf} /> : null}
      </View>
      {error ? <Banner tone="bad">{error}</Banner> : null}
    </>
  );
}
