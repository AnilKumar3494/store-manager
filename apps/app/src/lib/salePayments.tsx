// Payments of a sale: one line per payment received (date, amount, type, note). Nothing is required.
// The sale's payment status (Paid / Partial / Unpaid) and amount paid are worked out from them (paymentState in shared;
// the server stores them). Two forms of the same section:
// - NewPayments, on the new-sale form: payment lines kept with the form and saved with the sale;
// - SalePayments, on a saved sale: each payment is saved the moment it is recorded, on a final sale too
//   (a payment is not a change to the invoice), and one entered by mistake is removed (kept, marked removed).
import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PAYMENT_MODES, paymentState } from '@oilstore/shared';
import { api } from './api';
import { DraftBanner, useDraft } from './drafts';
import { BadFieldContext, FormFields, useBadField, type FieldDef } from './form';
import { colors, styles } from './theme';
import { Badge, Banner, Btn, DataList, Txt, errText, money, statusTone, today, type Col } from './ui';

export const payFields: FieldDef[] = [
  { key: 'paid_on', label: 'Date', type: 'date' },
  { key: 'amount', label: 'Amount (₹)', type: 'number' },
  { key: 'mode', label: 'Payment type', type: 'chips', choices: PAYMENT_MODES.map((x) => ({ value: x, label: x })) },
  { key: 'note', label: 'Note', placeholder: 'e.g. UPI reference, cheque number' },
];
const PAY_KEYS = payFields.map((f) => f.key);

/** A payment line on the form. `k` keeps it apart from the others. */
export interface PayRow { k: string; [field: string]: any }
let next = 0;
export const newPayment = (rec: Record<string, any> = {}): PayRow =>
  ({ k: `p${++next}`, ...Object.fromEntries(PAY_KEYS.map((key) => [key, rec[key] ?? ''])) });
/** What is sent to the server: the payment lines without the form's own key. */
export const paymentsBody = (rows: PayRow[]) => rows.map((r) => Object.fromEntries(PAY_KEYS.map((k) => [k, r[k]])));

const day = (v: any) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '-');

/** "Partial · Paid ₹755 · Balance due ₹695", what the payments come to against the total. */
function PaidLine({ total, payments }: { total: any; payments: any[] }) {
  const s = paymentState(total, payments);
  const owed = s.due > 0 && s.status !== null;
  return (
    <View style={styles.screenActions}>
      {s.status ? <Badge label={s.status} tone={statusTone(s.status)} /> : null}
      <Txt bold>Paid {money(s.paid ?? 0)}</Txt>
      {owed ? <Txt bold color={colors.warn}>Balance due {money(s.due)}</Txt> : null}
      {s.due < 0 ? <Txt muted>{money(-s.due)} more than the total</Txt> : null}
    </View>
  );
}

/**
 * The payments of a sale not saved yet. "+ Record Payment" adds an empty line (today, the customer's usual payment
 * type); "Pay Balance" adds a line for what is still due. Saved with the sale.
 */
export function NewPayments({ total, payments, onPayments, defaultMode }: {
  total: any; payments: PayRow[]; onPayments: (rows: PayRow[]) => void; defaultMode?: string;
}) {
  const bad = React.useContext(BadFieldContext);
  const due = paymentState(total, payments).due;
  const add = (amount: any = '') => onPayments([...payments, newPayment({ paid_on: today(), amount, mode: defaultMode ?? '' })]);
  return (
    <>
      {payments.map((p, i) => (
        <View key={p.k} style={styles.saleLine}>
          <View style={styles.payHead}>
            <Txt bold>Payment {i + 1}</Txt>
            <Btn small kind="ghost" label="Remove" onPress={() => onPayments(payments.filter((_, j) => j !== i))} />
          </View>
          <BadFieldContext.Provider value={bad?.payment === i ? bad : {}}>
            <FormFields fields={payFields} values={p} pairs
              onChange={(k, v) => onPayments(payments.map((x, j) => (j === i ? { ...x, [k]: v } : x)))} />
          </BadFieldContext.Provider>
        </View>
      ))}
      {payments.length ? <PaidLine total={total} payments={payments} /> : (
        <Txt muted>No payment yet. Record one when money comes in, or tap Pay Balance if the customer pays it all now.</Txt>
      )}
      <View style={styles.screenActions}>
        <Btn small label="+ Record Payment" kind="ghost" onPress={() => add()} />
        {due > 0 ? <Btn small label={`Pay Balance (${money(due)})`} onPress={() => add(String(due))} /> : null}
      </View>
    </>
  );
}

/**
 * The payments of a saved sale. Recording or removing one saves straight away and the sale's status follows;
 * it does not touch the rest of the form (no "Save changes" needed, unsaved edits stay).
 */
export function SalePayments({ sale, defaultMode }: { sale: any; defaultMode?: string }) {
  const qc = useQueryClient();
  const payments: any[] = sale.payments ?? [];
  const [form, setForm] = useState<Record<string, any> | null>(null); // the payment being recorded, null = closed
  const [opened, setOpened] = useState<Record<string, any> | null>(null); // what it was opened with (date, type, amount)
  // a payment typed but not saved is kept (lib/drafts) and the form opens with it again
  const draft = useDraft<Record<string, any> | null>({
    key: `sale-payment:${sale.id}`, href: `/sales/${sale.id}`,
    label: `Payment for ${sale.invoice_no ?? `Sale #${sale.id}`}`,
    value: form, base: opened,
    apply: (v, b) => { setForm(v); setOpened(v ? b : null); },
    onDiscard: () => { setForm(null); setOpened(null); },
  });
  const [removing, setRemoving] = useState<number | null>(null); // asking to confirm a removal
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const bad = useBadField();
  const due = paymentState(sale.total_value, payments).due;
  const refresh = () => { qc.invalidateQueries({ queryKey: ['sales'] }); qc.invalidateQueries({ queryKey: ['reports'] }); };
  const open = (amount: any = '') => {
    setDone(''); setError(''); bad.clear();
    const f = { paid_on: today(), amount, mode: defaultMode ?? '', note: '' };
    setForm(f); setOpened(f);
  };

  const save = useMutation({
    mutationFn: () => api<any>(`/sales/${sale.id}/payments`, { body: form }),
    onSuccess: (r) => { draft.clear(); refresh(); setForm(null); setOpened(null); setDone(r?.saved === false ? r.message : 'Payment saved.'); },
    onError: (e: any) => { setError(errText(e)); bad.show(e); },
  });
  const remove = useMutation({
    mutationFn: (pid: number) => api<any>(`/sales/payments/${pid}`, { method: 'DELETE' }),
    onSuccess: () => { refresh(); setRemoving(null); setDone('Payment removed.'); },
    onError: (e: any) => setError(errText(e)),
  });

  const cols: Col[] = [
    { key: 'paid_on', label: 'Date', primary: true, render: (r) => <Txt bold>{day(r.paid_on)}</Txt> },
    { key: 'mode', label: 'Type', render: (r) => <Txt>{r.mode ?? '-'}</Txt> },
    { key: 'amount', label: 'Amount', align: 'right', render: (r) => <Txt bold>{money(r.amount)}</Txt> },
    { key: 'note', label: 'Note', flex: 2, render: (r) => <Txt muted>{r.note ?? '-'}</Txt> },
    { key: 'id', label: '', flex: 2, render: (r) => (removing === r.id ? (
      <View style={styles.screenActions}>
        <Btn small kind="danger" label="Remove" loading={remove.isPending} onPress={() => remove.mutate(r.id)} />
        <Btn small kind="ghost" label="Keep" onPress={() => setRemoving(null)} />
      </View>
    ) : <Btn small kind="ghost" label="Remove" onPress={() => { setDone(''); setError(''); setRemoving(r.id); }} />) },
  ];

  return (
    <>
      <Txt muted>Each payment is saved as soon as it is recorded, on a final sale too: no Save Changes needed.</Txt>
      {payments.length ? <DataList rows={payments} cols={cols} /> : <Txt muted>No payment recorded yet.</Txt>}
      <PaidLine total={sale.total_value} payments={payments} />
      <DraftBanner draft={draft} />
      {done && !error ? <Banner tone="ok">{done}</Banner> : null}
      {error ? <Banner tone="bad">{error}</Banner> : null}
      {form ? (
        <View style={styles.saleLine}>
          <Txt bold>Record Payment</Txt>
          <BadFieldContext.Provider value={bad.bad}>
            <FormFields fields={payFields} values={form} pairs onChange={(k, v) => { bad.clear(k); setForm({ ...form, [k]: v }); }} />
          </BadFieldContext.Provider>
          <View style={styles.screenActions}>
            <Btn small label="Save Payment" loading={save.isPending} onPress={() => { setError(''); bad.clear(); save.mutate(); }} />
            <Btn small kind="ghost" label="Cancel" onPress={() => { draft.discard(); setError(''); bad.clear(); }} />
          </View>
        </View>
      ) : (
        <View style={styles.screenActions}>
          <Btn small label="+ Record Payment" kind="ghost" onPress={() => open()} />
          {due > 0 ? <Btn small label={`Pay Balance (${money(due)})`} onPress={() => open(String(due))} /> : null}
        </View>
      )}
    </>
  );
}
