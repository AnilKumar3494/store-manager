import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MOVE_LABELS, REVIEW_STATUSES, balanceDue } from '@oilstore/shared';
import { api } from '@/lib/api';
import { SaveAnyway } from '@/lib/auth';
import { BadFieldContext, useBadField, useValues } from '@/lib/form';
import { DraftBanner, useDraft } from '@/lib/drafts';
import { InvoiceActions } from '@/lib/invoice';
import { ChangeSummary, SalesForm, newLine, saleBody, saleLines, saleValues, type SaleLine } from '@/lib/salesForm';
import { SaleTrace } from '@/lib/fgLots';
import { colors, font, styles } from '@/lib/theme';
import { Badge, Banner, Btn, Card, DataList, GoTo, Input, Screen, Txt, dateTime, errText, fmt, money, statusTone, type Col, savedBy } from '@/lib/ui';
import { History } from '@/lib/activity';

const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n, 3);
/** "13 Nov 2026" from YYYY-MM-DD. */
const day = (v: any) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '-');

const ledgerCols: Col[] = [
  { key: 'item_name', label: 'Item', flex: 2, primary: true, render: (r) => (
    <View>
      <Txt bold>{r.item_name ?? 'Item Not in Master Data'}</Txt>
      <Txt muted size={font.xs}>{r.item_name ? 'Finished Goods' : `Finished Goods #${String(r.item_key).split(':')[1]}`}</Txt>
    </View>) },
  { key: 'move_type', label: 'Movement', flex: 2, render: (r) => <Txt>{MOVE_LABELS[r.move_type] ?? r.move_type}</Txt> },
  { key: 'entry_date', label: 'Stock date', render: (r) => <Txt>{day(r.entry_date)}</Txt> },
  { key: 'ts', label: 'Recorded', flex: 2, render: (r) => <Txt muted>{dateTime(r.ts)}</Txt> },
  { key: 'qty_delta', label: 'Quantity', align: 'right', render: (r) => <Txt bold color={r.qty_delta < 0 ? colors.danger : colors.ok}>{signed(r.qty_delta)} {r.unit ?? ''}</Txt> },
];

const reviewCols: Col[] = [
  { key: 'requested_at', label: 'Sent', flex: 2, primary: true, render: (r) => <Txt bold>{dateTime(r.requested_at)}</Txt> },
  { key: 'reason', label: 'Reason', flex: 3, render: (r) => <Txt>{r.reason ?? '-'}</Txt> },
  { key: 'status', label: 'Status', render: (r) => (
    <Badge label={REVIEW_STATUSES.find((s) => s.value === r.status)?.label ?? r.status} tone={statusTone(r.status)} />) },
  { key: 'decision_note', label: 'Admin note', flex: 2, render: (r) => <Txt muted>{r.decision_note ?? (r.decided_at ? dateTime(r.decided_at) : '-')}</Txt> },
];

export default function SaleDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const { data, error: loadError } = useQuery({ queryKey: ['sales', 'one', id], queryFn: () => api(`/sales/${id}`) });
  const [v, set, setAll] = useValues(saleValues());
  const [lines, setLines] = useState<SaleLine[]>(saleLines());
  const [error, setError] = useState('');
  const bad = useBadField(); // the field a refused save names turns red (on its line, for an item)
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false); // changed since it was loaded or saved: the invoice still shows the saved sale
  const [short, setShort] = useState(''); // set when a save was refused because stock would go below zero
  const [finalizing, setFinalizing] = useState(false); // "Finalise" tapped: asking to confirm
  const [reason, setReason] = useState(''); // why a final sale is being changed (sent with the review request)
  const [sent, setSent] = useState(false); // a change was just sent for review
  const finalize = useRef(false); // the save in flight also finalises the sale
  // the form follows the saved sale, except while it holds unsaved changes (recording a payment reloads the sale)
  useEffect(() => { if (data && !dirty) { setAll(saleValues(data)); setLines(saleLines(data)); } }, [data]);
  // unsaved changes are kept (lib/drafts) until saved, finalised or sent for review; base = the sale as the server sent it
  const base = useMemo(() => (data ? { ...saleBody(saleValues(data), saleLines(data)), reason: '' } : undefined), [data]);
  const draft = useDraft({
    key: `sale:${id}`, check: true, href: `/sales/${id}`,
    label: data ? `${data.invoice_no ?? `Sale #${data.id}`}${data.customer_name ? ` · ${data.customer_name}` : ''}` : `Sale #${id}`,
    value: { ...saleBody(v, lines), reason }, base,
    apply: ({ lines: ll, reason: r, ...head }) => {
      setAll(saleValues(head));
      setLines(ll?.length ? ll.map((l: any) => ({ ...newLine(), ...l })) : saleLines());
      setReason(r ?? '');
      setDirty(true); // a payment reloading the sale must not wipe it
    },
    onDiscard: () => setDirty(false),
  });
  // changes to this sale sent for review, newest first
  const { data: reviews } = useQuery({
    queryKey: ['reviews', 'sales', id], queryFn: () => api<any>(`/reviews?entity=sales&entity_id=${id}`),
  });

  const save = useMutation({
    mutationFn: (override: boolean) => api(`/sales/${id}`, { method: 'PUT', body: { ...saleBody(v, lines), override, finalize: finalize.current } }),
    onSuccess: () => {
      draft.clear(); setDirty(false); qc.invalidateQueries({ queryKey: ['sales'] }); qc.invalidateQueries({ queryKey: ['stock'] });
      qc.invalidateQueries({ queryKey: ['trace'] }); setSaved(true); setFinalizing(false);
    },
    onError: (e: any) => { if (e?.data?.code === 'INSUFFICIENT_STOCK') setShort(errText(e)); else { setError(errText(e)); bad.show(e); } },
  });
  const submit = (override: boolean, fin = finalize.current) => {
    finalize.current = fin; setError(''); bad.clear(); setShort(''); setSaved(false); setSent(false); save.mutate(override);
  };
  // a final sale: the change is sent to an admin; the sale itself stays as it is until it is approved
  const review = useMutation({
    mutationFn: (override: boolean) => api(`/sales/${id}/review`, { body: { ...saleBody(v, lines), override, reason } }),
    onSuccess: () => {
      draft.clear(); setDirty(false); qc.invalidateQueries({ queryKey: ['sales'] }); qc.invalidateQueries({ queryKey: ['reviews'] });
      setSent(true); setReason('');
    },
    onError: (e: any) => { setError(errText(e)); bad.show(e); },
  });
  const sendForReview = () => { setError(''); bad.clear(); setSaved(false); setSent(false); review.mutate(false); };
  const touched = () => { setSaved(false); setSent(false); setDirty(true); };

  const back = <Btn label="Back" kind="ghost" onPress={() => router.navigate('/sales' as any)} />;
  if (loadError) return <Screen title="Sale" actions={back}><Banner tone="bad">{errText(loadError)}</Banner></Screen>;
  if (!data) return <Screen title="Sale" actions={back}><Txt muted>Loading…</Txt></Screen>;

  const ledger: any[] = data.ledger ?? [];
  const final = !!data.finalized_at;
  const pending = (reviews?.rows ?? []).find((r: any) => r.status === 'pending');
  const due = balanceDue(data);
  const modes = [...new Set((data.payments ?? []).map((p: any) => p.mode).filter(Boolean))].join(', ');
  return (
    <Screen title={`${data.invoice_no ?? `Sale #${data.id}`} · ${data.customer_name ?? 'No customer'}`}
      subtitle={`${day(data.day)} · entered ${dateTime(data.created_at)}${savedBy(data.who)}`} actions={back}>
      <View style={styles.screenActions}>
        <Badge label={final ? 'Final' : 'Not final'} tone={final ? 'info' : 'neutral'} />
        <Badge label={data.payment_status ?? 'Payment not set'} tone={statusTone(data.payment_status)} />
        {data.payment_status === 'Partial' && due ? <Badge label={`${money(due)} due`} tone="warn" /> : null}
        <Badge label={data.posted ? 'Taken out of stock' : 'No stock moved'} tone={data.posted ? 'ok' : 'neutral'} />
        {modes ? <Badge label={`Paid by ${modes}`} tone="info" /> : null}
        {data.channel ? <Badge label={data.channel} tone="info" /> : null}
      </View>

      <Card style={styles.formCard}>
        <Txt bold>Invoice</Txt>
        <Txt muted>A PDF to send to the customer or print.{dirty ? ' Save your changes first: the invoice shows the sale as saved.' : ''}</Txt>
        <InvoiceActions id={data.id} invoiceNo={data.invoice_no} />
      </Card>

      {pending ? (
        <Banner tone="warn">
          <Txt bold color={colors.warn}>A change to this sale is waiting for an admin's review (sent {dateTime(pending.requested_at)}).</Txt>
          {pending.reason ? <Txt color={colors.warn}>Reason: {pending.reason}</Txt> : null}
          <ChangeSummary snapshot={pending.snapshot} changes={pending.changes} />
          <Txt muted>The sale below is as it stands until the change is approved. Sending another change replaces this one.{'\n'}
            <GoTo href="/approvals">Open Approvals</GoTo></Txt>
        </Banner>
      ) : null}
      <DraftBanner draft={draft} />
      {error ? <Banner tone="bad">{error}</Banner> : null}
      {saved && !error ? <Banner tone="ok">{final ? 'Saved and finalised. From now on a change goes to an admin for review.' : 'Saved.'}</Banner> : null}
      {sent && !error ? <Banner tone="ok">Sent for review. The sale stays as it is until an admin approves the change.</Banner> : null}
      {short ? (
        <Banner tone="warn">
          <Txt bold color={colors.warn}>{short}. This change would take stock below zero.</Txt>
          <View style={styles.screenActions}>
            <SaveAnyway loading={save.isPending} onPress={() => submit(true)} />
            <Btn small kind="ghost" label="Cancel" onPress={() => setShort('')} />
          </View>
        </Banner>
      ) : null}

      <BadFieldContext.Provider value={bad.bad}>
        <Card style={styles.formCard}>
          <SalesForm values={v} saved={data} lines={lines}
            onChange={(k, x) => { touched(); bad.clear(k); set(k, x); }}
            onLines={(l) => { touched(); bad.clear(); setLines(l); }} />
          {final ? (
            <>
              <Banner tone="info">
                <Txt bold color={colors.info}>This sale is final.</Txt>
                <Txt color={colors.info}>You can still change it here, but it is not saved straight away: the change goes to an admin for review, and the sale stays as it is until it is approved.</Txt>
              </Banner>
              <View style={styles.formGrid}>
                <Input label="Reason for the change" value={reason} onChangeText={setReason} multiline wide
                  placeholder="e.g. Customer returned 2 kg, wrong rate typed" />
              </View>
              <View style={styles.screenActions}>
                <Btn label="Send for review" loading={review.isPending} onPress={sendForReview} />
              </View>
            </>
          ) : finalizing ? (
            <Banner tone="info">
              <Txt bold color={colors.info}>Finalise this sale?</Txt>
              <Txt color={colors.info}>It is saved as it is on screen. After this, a change to it needs an admin's approval.</Txt>
              <View style={styles.screenActions}>
                <Btn small label="Save and finalise" loading={save.isPending} onPress={() => submit(false, true)} />
                <Btn small kind="ghost" label="Cancel" onPress={() => setFinalizing(false)} />
              </View>
            </Banner>
          ) : (
            <View style={styles.screenActions}>
              <Btn label="Save changes" loading={save.isPending && !finalize.current} onPress={() => submit(false, false)} />
              <Btn label="Finalise" kind="ghost" onPress={() => { setSaved(false); setFinalizing(true); }} />
            </View>
          )}
        </Card>
      </BadFieldContext.Provider>

      <SaleTrace lines={data.lines ?? []} />

      <Card style={styles.formCard}>
        <Txt bold>Stock Postings</Txt>
        <Txt muted>Every stock row this sale has written. Rows are never changed; a correction is a new row.</Txt>
      </Card>
      <DataList rows={ledger} cols={ledgerCols} empty="No stock moved. A sale takes stock out once a line has a product and a quantity." />

      {reviews?.rows?.length ? (
        <>
          <Card style={styles.formCard}>
            <Txt bold>Changes Sent for Review</Txt>
            <Txt muted>Every change asked for after this sale was finalised, newest first.</Txt>
          </Card>
          <DataList rows={reviews.rows} cols={reviewCols} />
        </>
      ) : null}

      <History entity="sales" id={id} root="sales" />
    </Screen>
  );
}
