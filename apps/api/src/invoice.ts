// The printable invoice of a sale: one plain HTML page sized for A4. The browser's print window saves it as a PDF;
// the phone app turns the same page into a PDF file to share or print.
// Nothing here is required: a sale with nothing filled in still prints, with dashes.
import { balanceDue } from '@oilstore/shared';

const esc = (v: any) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));

const num = (v: any, digits = 2) =>
  v == null || v === '' || Number.isNaN(Number(v)) ? '-' : Number(v).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const qtyText = (v: any) =>
  v == null || v === '' ? '-' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const rupees = (v: any) => (v == null || v === '' ? '-' : `₹${num(v)}`);
const day = (v: any) => {
  if (!v) return '-';
  const [y, m, d] = String(v).slice(0, 10).split('-').map(Number);
  return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
};

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
  'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const upTo99 = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`);
const upTo999 = (n: number) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', upTo99(n % 100)].filter(Boolean).join(' ');

/** A whole number in Indian words: 1,20,500 -> "One Lakh Twenty Thousand Five Hundred". */
function indianWords(n: number): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7), lakh = Math.floor((n % 1e7) / 1e5), thousand = Math.floor((n % 1e5) / 1e3), rest = n % 1e3;
  if (crore) parts.push(`${indianWords(crore)} Crore`);
  if (lakh) parts.push(`${upTo99(lakh)} Lakh`);
  if (thousand) parts.push(`${upTo99(thousand)} Thousand`);
  if (rest) parts.push(upTo999(rest));
  return parts.join(' ');
}

/** "Rupees Seven Thousand Nine Hundred Eighty and Fifty Paise Only". */
export function amountInWords(v: any): string {
  const n = Number(v);
  if (v == null || Number.isNaN(n)) return '';
  const abs = Math.abs(n);
  const r = Math.floor(abs), p = Math.round((abs - r) * 100);
  return `${n < 0 ? 'Minus ' : ''}Rupees ${indianWords(r)}${p ? ` and ${upTo99(p)} Paise` : ''} Only`;
}

/** A party's address and contact from its master data entry, one line each; empty parts left out. */
function partyLines(p: any): string[] {
  const d = p?.data ?? {};
  // the same name twice (village and district both "Siddipet") is printed once
  const place = [...new Set([d.location, d.mandal, d.district].filter(Boolean))].join(', ');
  const state = [d.state, d.pin].filter(Boolean).join(' - ');
  return [d.address1, d.address2, place, state,
    [d.phone && `Phone: ${d.phone}`, d.email && `Email: ${d.email}`].filter(Boolean).join(' · '),
    d.gstin && `GSTIN: ${d.gstin}`].filter(Boolean);
}

/**
 * The production batch(es) a line came from, small under the product: "Batch B-20261204-001 · Grade A", or with the
 * quantity of each when it came from more than one. Uses the fixed batch number (the batch's name can renumber).
 * Nothing when the line is not tied to a batch.
 */
function batchText(l: any): string {
  const parts = (l.batches ?? []).filter((b: any) => b.batch_id != null);
  if (!parts.length) return '';
  const one = (b: any) => [b.batch_no ?? `#${b.batch_id}`, b.grade ? `Grade ${b.grade}` : ''].filter(Boolean).join(' · ');
  const text = parts.length === 1 ? `Batch ${one(parts[0])}`
    : `Batches ${parts.map((b: any) => `${one(b)} (${qtyText(b.qty)}${l.unit ? ` ${l.unit}` : ''})`).join(', ')}`;
  return `<div class="muted small">${esc(text)}</div>`;
}

export function invoiceHtml({ sale, lines, payments = [], customer, business, autoPrint }: {
  sale: any; lines: any[]; payments?: any[]; customer: any; business: any; autoPrint?: boolean;
}): string {
  const anyGst = lines.some((l) => Number(l.gst_pct) || Number(l.gst_amount));
  // a line's discount on the invoice = its own + its share of the sale's extra discount
  const lineOff = (l: any) => Number(l.discount ?? 0) + Number(l.extra_share ?? 0);
  const anyDiscount = lines.some((l) => lineOff(l));
  const anyExtra = lines.some((l) => Number(l.extra_share));
  const title = anyGst ? 'Tax Invoice' : 'Invoice';
  const fileTitle = `Invoice ${sale.invoice_no ?? `#${sale.id}`}${sale.customer_name ? ` - ${sale.customer_name}` : ''}`;

  const head = ['#', 'Product', 'Pack', 'Qty', 'Rate', ...(anyDiscount ? ['Discount'] : []), ...(anyGst ? ['Taxable', 'GST %', 'GST'] : []), 'Amount'];
  const rows = lines.map((l, i) => {
    const cells = [
      `<td>${i + 1}</td>`,
      `<td class="name">${esc(l.product_name ?? (l.product_id ? `Product #${l.product_id}` : '-'))}${batchText(l)}</td>`,
      `<td>${esc(l.packaging_size ?? '')}</td>`,
      `<td class="r">${qtyText(l.qty)} ${esc(l.unit ?? '')}</td>`,
      `<td class="r">${num(l.rate)}</td>`,
      ...(anyDiscount ? [`<td class="r">${lineOff(l) ? `${num(lineOff(l))}${l.discount_pct != null && !Number(l.extra_share) ? ` <span class="muted">(${num(l.discount_pct, Number.isInteger(Number(l.discount_pct)) ? 0 : 2)}%)</span>` : ''}` : '-'}</td>`] : []),
      ...(anyGst ? [`<td class="r">${num(l.taxable)}</td>`, `<td class="r">${l.gst_pct == null ? '-' : num(l.gst_pct, 0)}</td>`, `<td class="r">${num(l.gst_amount)}</td>`] : []),
      `<td class="r b">${num(l.amount)}</td>`,
    ];
    return `<tr>${cells.join('')}</tr>`;
  }).join('') || `<tr><td colspan="${head.length}" class="muted">No items.</td></tr>`;

  const totals = [
    ['Subtotal', rupees(sale.subtotal)],
    ...(anyDiscount ? [['Discount', `- ${rupees(sale.discount_total)}`]] : []),
    ...(anyGst ? [['GST', rupees(sale.gst_total)]] : []),
    ...(Number(sale.round_off) ? [['Round off', `${Number(sale.round_off) < 0 ? '- ' : '+ '}${rupees(Math.abs(Number(sale.round_off)))}`]] : []),
  ].map(([k, v]) => `<tr><td>${k}</td><td class="r">${v}</td></tr>`).join('');

  // the payments received, one row each ("Paid 9 Dec 2026 · Cash"), then what is still due, under the total
  const due = balanceDue(sale);
  const paidRows = payments.filter((p) => p.amount != null).map((p) =>
    `<tr><td>Paid${p.paid_on ? ` ${day(p.paid_on)}` : ''}${p.mode ? ` · ${esc(p.mode)}` : ''}</td><td class="r">${rupees(p.amount)}</td></tr>`).join('')
    + (sale.payment_status === 'Partial' && due ? `<tr><td><b>Balance due</b></td><td class="r"><b>${rupees(due)}</b></td></tr>` : '');
  const modes = [...new Set(payments.map((p) => p.mode).filter(Boolean))].join(', ') || null;

  const meta = [
    ['Invoice no.', sale.invoice_no], ['Date', day(sale.sale_date ?? sale.day)],
    ['Dispatch date', sale.dispatch_date ? day(sale.dispatch_date) : null], ['Channel', sale.channel], ['Payment', sale.payment_status], ['Paid by', modes],
  ].filter(([, v]) => v).map(([k, v]) => `<div><span class="muted">${k}</span> <b>${esc(v)}</b></div>`).join('');

  const seller = business
    ? `<div class="seller"><div class="biz">${esc(business.name)}</div>${partyLines(business).map((x) => `<div>${esc(x)}</div>`).join('')}</div>`
    : `<div class="seller"><div class="biz muted">Your business name</div><div class="muted">Add it in Master data &gt; Our business</div></div>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fileTitle)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #1B2A22; font-size: 13px; margin: 0; background: #F3F5F0; }
  .page { max-width: 800px; margin: 16px auto; background: #fff; padding: 28px; border: 1px solid #DCE2D8; border-radius: 10px; }
  .bar { max-width: 800px; margin: 16px auto 0; display: flex; gap: 8px; justify-content: flex-end; }
  .bar button { font: inherit; font-weight: 600; padding: 8px 14px; border-radius: 8px; border: 1px solid #1F6B4F; background: #1F6B4F; color: #fff; cursor: pointer; }
  .bar button.ghost { background: #fff; color: #1F6B4F; }
  .top { display: flex; justify-content: space-between; gap: 24px; border-bottom: 2px solid #1F6B4F; padding-bottom: 12px; }
  .biz { font-size: 20px; font-weight: 700; color: #1F6B4F; }
  h1 { font-size: 18px; margin: 0 0 6px; text-align: right; text-transform: uppercase; letter-spacing: 0.04em; }
  .meta { text-align: right; line-height: 1.6; }
  .muted { color: #667269; }
  .small { font-size: 11px; font-weight: 400; margin-top: 2px; }
  .party { margin: 16px 0; line-height: 1.5; }
  .party .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #667269; }
  .party .who { font-weight: 700; font-size: 15px; }
  table { width: 100%; border-collapse: collapse; }
  .items th { background: #1F6B4F; color: #fff; text-align: left; padding: 7px 6px; font-size: 12px; }
  .items td { padding: 7px 6px; border-bottom: 1px solid #DCE2D8; vertical-align: top; }
  .items th:not(:nth-child(2)):not(:nth-child(3)) { text-align: right; }
  .items th:first-child { text-align: left; }
  .r { text-align: right; white-space: nowrap; }
  .b { font-weight: 700; }
  .sum { display: flex; justify-content: space-between; gap: 24px; margin-top: 14px; }
  .words { flex: 1; line-height: 1.5; }
  .totals { width: 280px; }
  .totals td { padding: 4px 6px; }
  .totals .grand td { border-top: 2px solid #1F6B4F; font-size: 16px; font-weight: 700; padding-top: 8px; }
  .notes { margin-top: 18px; line-height: 1.5; }
  .sign { margin-top: 48px; display: flex; justify-content: flex-end; }
  .sign div { border-top: 1px solid #1B2A22; padding-top: 4px; min-width: 200px; text-align: center; }
  .foot { margin-top: 24px; text-align: center; color: #667269; font-size: 11px; }
  @media print { body { background: #fff; } .bar { display: none; } .page { margin: 0; border: 0; padding: 0; max-width: none; } }
</style></head>
<body>
<div class="bar"><button onclick="window.print()">Print / Save as PDF</button><button class="ghost" onclick="window.close()">Close</button></div>
<div class="page">
  <div class="top">
    ${seller}
    <div><h1>${title}</h1><div class="meta">${meta}</div></div>
  </div>
  <div class="party">
    <div class="label">Bill to</div>
    <div class="who">${esc(customer?.name ?? sale.customer_name ?? '-')}</div>
    ${partyLines(customer).map((x) => `<div>${esc(x)}</div>`).join('')}
  </div>
  <table class="items"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
  <div class="sum">
    <div class="words">${sale.total_value != null ? `<span class="muted">Amount in words</span><br><b>${esc(amountInWords(sale.total_value))}</b>` : ''}</div>
    <table class="totals">${totals}<tr class="grand"><td>Total</td><td class="r">${rupees(sale.total_value)}</td></tr>${paidRows}</table>
  </div>
  ${anyExtra ? `<div class="notes muted">The discount includes ${rupees(sale.extra_discount)} off the bill, shared across the items before GST.</div>` : ''}
  ${sale.delivery_details ? `<div class="notes"><span class="muted">Delivery details</span><br>${esc(sale.delivery_details)}</div>` : ''}
  ${sale.remarks ? `<div class="notes"><span class="muted">Remarks</span><br>${esc(sale.remarks)}</div>` : ''}
  <div class="sign"><div>Authorised signatory${business?.name ? `<br><span class="muted">for ${esc(business.name)}</span>` : ''}</div></div>
  <div class="foot">Thank you for your business.</div>
</div>
${autoPrint ? '<script>window.addEventListener("load", () => setTimeout(() => window.print(), 300));</script>' : ''}
</body></html>`;
}
