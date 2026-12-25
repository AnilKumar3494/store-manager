// Export CSV and Print in a browser (dev-exports). The CSV is fetched with the sign-in header and saved as a file
// (the token never goes into an address); Print opens the API's printable page in a new tab with the print window,
// as View Invoice does (that page needs ?token= because a new tab cannot send a header). Phones: exports.tsx.
import React, { useState } from 'react';
import { View } from 'react-native';
import { apiBase, getToken, withToken } from './api';
import { styles } from './theme';
import { Banner, Btn } from './ui';
import { exportQuery, fileNameOf, type ExportProps } from './exportsShared';

export type { ExportProps };

export function ExportActions({ name, params, print, label = 'Export CSV', extra }: ExportProps) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const qs = exportQuery(params);
  const download = async (what: string) => {
    setError(''); setBusy(what);
    try {
      const t = getToken();
      const res = await fetch(`${apiBase()}/export/${what}${qs}`, { headers: t ? { authorization: `Bearer ${t}` } : {} });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileNameOf(res.headers.get('content-disposition'), `${what}.csv`);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e: any) { setError(e?.message ?? 'Export failed'); } finally { setBusy(''); }
  };
  const open = () => window.open(withToken(`${apiBase()}/print/${name}${qs}${qs ? '&' : '?'}print=1`), '_blank');
  return (
    <>
      <View style={styles.screenActions}>
        <Btn small kind="ghost" label={label} loading={busy === name} onPress={() => download(name)} />
        {extra ? <Btn small kind="ghost" label={extra.label} loading={busy === extra.name} onPress={() => download(extra.name)} /> : null}
        {print ? <Btn small kind="ghost" label="Print / Save PDF" onPress={open} /> : null}
      </View>
      {error ? <Banner tone="bad">{error}</Banner> : null}
    </>
  );
}
