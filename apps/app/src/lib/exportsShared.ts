// What the web and phone export buttons share (dev-exports).
export interface ExportProps {
  name: string;                                   // the export (apps/api/src/exports.ts SPECS)
  params?: Record<string, string | undefined | null>; // the screen's filters, passed as they are
  print?: boolean;                                // also offer the printable page
  label?: string;                                 // default "Export CSV"
  extra?: { name: string; label: string };        // a second export with the same filters (e.g. Sale Items)
}
/** "?from=2026-12-01&to=2026-12-24" (empty filters left out), or "". */
export function exportQuery(params?: ExportProps['params']) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v != null && String(v) !== '') sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : '';
}
/** The file name a Content-Disposition header gives (filename* first), else the fallback. */
export function fileNameOf(header: string | null | undefined, fallback: string) {
  const h = String(header ?? '');
  const star = /filename\*=UTF-8''([^;]+)/i.exec(h);
  if (star) { try { return decodeURIComponent(star[1]); } catch {} }
  const plain = /filename="([^"]+)"/i.exec(h);
  return plain ? plain[1] : fallback;
}
