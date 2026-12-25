// Daily Closing: one day (dev-daily-closing). Everything the day holds, each figure linked to its records, and the
// Close Day box (admins): the cash counted against the cash payments of the day, worked out as it is typed.
// Nothing is locked by closing; when a record of a closed day changes afterwards, a yellow banner says what changed.
import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cleanNumber } from '@oilstore/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ClosingBadges, DiffText, signedMoney, whenText } from '@/lib/closing';
import { colors, font, styles } from '@/lib/theme';
import {
  Badge, BatchStatus, Banner, Btn, Card, ChangeRow, Collapsible, DataList, GoTo, Input, Metric, Screen, Stat, Txt,
  dateLong, errText, fmt, money, statusTone, today, type Col,
} from '@/lib/ui';

const isDay = (v: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''));
const shift = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const unitShort = (u: any) => (u === 'litre' ? 'L' : u || '');
const qty = (v: any, unit: any) => (v == null ? '-' : `${fmt(v, 3)}${unitShort(unit) ? ` ${unitShort(unit)}` : ''}`);
const signedQty = (v: any, unit: any) => (v == null || Number(v) === 0 ? '-' : `${Number(v) > 0 ? '+' : ''}${qty(v, unit)}`);
const plural = (n: number, word: string) => `${fmt(n, 0)} ${n === 1 ? word : word.endsWith('ch') ? `${word}es` : word.endsWith('y') ? `${word.slice(0, -1)}ies` : `${word}s`}`;
const FIG = (f: any, v: number) => (f.kind === 'money' ? money(v) : f.kind === 'qty' ? `${fmt(v, 3)} ${f.unit}` : fmt(v, 0));

/** One line of a list inside a section: a name (tappable when `href`), small text under it, a figure at the right. */
function Line({ name, sub, right, href }: { name: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode; href?: string }) {
  const body = (
    <View style={styles.detailLine}>
      <View style={[styles.detailName, styles.detailNameLong]}>
        <Txt bold color={href ? colors.primary : undefined}>{name}</Txt>
        {sub ? <Txt muted size={font.xs}>{sub}</Txt> : null}
      </View>
      {right != null ? <View style={styles.detailValue}>{typeof right === 'string' ? <Txt oneLine>{right}</Txt> : right}</View> : null}
    </View>
  );
  return href ? <Pressable onPress={() => router.push(href as any)} accessibilityRole="link">{body}</Pressable> : body;
}

/** A section: a card with a title, an optional one-line note, and its contents. */
function Section({ title, note, right, children }: { title: string; note?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card style={styles.closingSection}>
      <View style={styles.reportHead}>
        <Txt bold size={font.md} color={colors.primary}>{title}</Txt>
        {right}
      </View>
      {note ? <Txt muted size={font.sm}>{note}</Txt> : null}
      {children}
    </Card>
  );
}

const stockCols: Col[] = [
  { key: 'name', label: 'Item', flex: 2, min: 9, primary: true, render: (r) => (
    <View>
      <Txt bold>{r.name ?? `Unknown item (${r.item_key})`}</Txt>
      <Txt muted size={font.xs}>{r.kind === 'raw' ? 'Raw material' : 'Finished goods'}</Txt>
    </View>) },
  { key: 'opening', label: 'Opening', min: 6, align: 'right', render: (r) => <Txt oneLine>{qty(r.opening, r.unit)}</Txt> },
  { key: 'received', label: 'Received', min: 6, align: 'right', render: (r) => <Txt oneLine>{signedQty(r.received, r.unit)}</Txt> },
  { key: 'made', label: 'Made', min: 6, align: 'right', render: (r) => <Txt oneLine>{signedQty(r.made, r.unit)}</Txt> },
  { key: 'used', label: 'Used', min: 6, align: 'right', render: (r) => <Txt oneLine>{signedQty(r.used, r.unit)}</Txt> },
  { key: 'sold', label: 'Sold', min: 6, align: 'right', render: (r) => <Txt oneLine>{signedQty(r.sold, r.unit)}</Txt> },
  { key: 'adjusted', label: 'Adjusted', min: 6, align: 'right', render: (r) => <Txt oneLine color={r.adjusted ? colors.warn : undefined}>{signedQty(r.adjusted, r.unit)}</Txt> },
  { key: 'closing', label: 'Closing', min: 6, align: 'right', render: (r) => <Txt bold oneLine color={r.closing < 0 ? colors.danger : undefined}>{qty(r.closing, r.unit)}</Txt> },
];

export default function ClosingDay() {
  const { day: dayParam } = useLocalSearchParams<{ day: string }>();
  const day = isDay(dayParam) ? String(dayParam) : today();
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const { data: d, error } = useQuery({ queryKey: ['closing', 'day', day], queryFn: () => api<any>(`/closing/${day}`) });
  const [cash, setCash] = useState('');
  const [note, setNote] = useState('');
  const [done, setDone] = useState('');
  useEffect(() => { setCash(''); setNote(''); setDone(''); }, [day]);

  const act = useMutation({
    mutationFn: (action: 'close' | 'reopen') => api<any>(action === 'close' ? `/closing/${day}` : `/closing/${day}/reopen`,
      { body: action === 'close' ? { cash_counted: cash, note } : { note } }),
    onSuccess: (r, action) => {
      setCash(''); setNote('');
      setDone(action === 'close'
        ? `Day closed.${r.difference == null ? ' No cash was counted.' : r.difference === 0 ? ' The cash matches.' : ` Difference ${signedMoney(r.difference)}.`}`
        : 'Day reopened: it shows as not closed until it is closed again.');
      qc.invalidateQueries({ queryKey: ['closing'] });
      qc.invalidateQueries({ queryKey: ['activity'] });
    },
  });

  const nav = (
    <View style={styles.filterRow}>
      <Btn kind="ghost" small label="← Previous Day" onPress={() => router.setParams({ day: shift(day, -1) })} />
      <Btn kind="ghost" small label="Next Day →" onPress={() => router.setParams({ day: shift(day, 1) })} />
      {day !== today() ? <Btn kind="ghost" small label="Today" onPress={() => router.setParams({ day: today() })} /> : null}
      <Btn kind="ghost" small label="All Days" onPress={() => router.navigate('/closing' as any)} />
    </View>
  );
  const weekday = new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' });
  if (error || !d) {
    return (
      <Screen title={`Daily Closing · ${dateLong(day)}`} actions={nav}>
        {error ? <Banner tone="bad">{errText(error)}</Banner> : <Txt muted>Loading…</Txt>}
      </Screen>
    );
  }

  const c = d.closing;
  const latest = c.latest;
  const expected = Number(d.received.cash_expected ?? 0);
  const typed = cleanNumber(cash);
  const counted = typeof typed === 'number' && Number.isFinite(typed) ? typed : null;
  const cashBad = cash.trim() !== '' && counted == null;
  const diff = counted == null ? null : Math.round((counted - expected) * 100) / 100;
  const s = d.sales, p = d.production, ik = d.intake, rc = d.received, o = d.open;
  const nothing = !s.sales && !p.batches && !ik.entries && !rc.payments && !d.stock.items.length;

  return (
    <Screen title={`Daily Closing · ${dateLong(day)}`} subtitle={day === d.today ? `Today (${weekday}): figures so far` : day > d.today ? `${weekday}: a day still to come` : weekday} actions={nav}>
      <View style={styles.filterRow}>
        <ClosingBadges status={c.status} changed={c.changed.length} />
        {latest ? <Txt muted size={font.sm}>
          {latest.action === 'close' ? 'Closed' : 'Reopened'} by {latest.created_by_name ?? latest.created_by_username ?? 'someone'} · {whenText(latest.created_at)}
        </Txt> : null}
      </View>

      {c.changed.length ? (
        <Banner tone="warn">
          <View style={styles.changeSection}>
            <Txt bold color={colors.warn}>Changed since it was closed ({whenText(latest.created_at)}). Records of a closed day can still be edited; look these over and close it again if they are right.</Txt>
            {c.changed.map((f: any) => <ChangeRow key={f.key} label={f.label} was={FIG(f, f.was)} now={FIG(f, f.now)} />)}
          </View>
        </Banner>
      ) : null}
      {done ? <Banner tone="ok">{done}</Banner> : null}
      {nothing ? <Banner tone="info">Nothing was recorded on this day.</Banner> : null}

      <View style={styles.statRow}>
        <Stat label="Sales Total" value={money(s.total_value)} wide onPress={s.sales ? () => router.navigate(`/sales?from=${day}&to=${day}` as any) : undefined} />
        <Stat label="Money Received" value={money(rc.total)} wide />
        <Stat label="Cash Expected" value={money(expected)} wide />
        <Stat label="Batches" value={fmt(p.batches, 0)} />
        <Stat label="Oil Made" value={fmt(p.oil_litres ?? 0, 3)} unit="L" />
        <Stat label="Intake" value={fmt(ik.kg ?? 0, 3)} unit="kg" />
      </View>

      {/* ---- closing ---- */}
      <Section title={isAdmin ? 'Close Day' : 'Closing'}
        note={isAdmin ? 'Count the cash in hand and close the day. Nothing is locked: records of a closed day can still be changed.' : 'An admin counts the cash and closes the day.'}>
        {latest?.action === 'close' ? (
          <View style={styles.metricRow}>
            <Metric label="Cash counted" value={latest.cash_counted == null ? 'Not counted' : money(latest.cash_counted)} wide />
            <Metric label="Expected then" value={money(latest.cash_expected)} wide />
            <Metric label="Difference then" value={latest.difference == null ? '-' : signedMoney(latest.difference)} tone={latest.difference ? 'warn' : undefined} wide />
            {latest.cash_counted != null && Number(latest.cash_expected) !== expected
              ? <Metric label="Difference now" value={signedMoney(Math.round((Number(latest.cash_counted) - expected) * 100) / 100)} tone="warn" wide /> : null}
          </View>
        ) : null}
        {latest?.note ? <Txt>Note: {latest.note}</Txt> : null}
        {isAdmin ? (
          <>
            <View style={styles.formGrid}>
              <Input label="Cash Counted (₹)" value={cash} onChangeText={setCash} keyboardType="decimal-pad" placeholder="Cash in hand"
                error={act.error && (act.error as any)?.data?.field === 'cash_counted' ? errText(act.error) : undefined}
                warn={cashBad || !!diff}
                hint={cashBad ? 'Not a number yet: type an amount such as 4200 or ₹4,200.'
                  : `Expected ${money(expected)}${diff == null ? '' : ` · Difference ${signedMoney(diff)}${diff === 0 ? ' (matches)' : diff < 0 ? ' (short)' : ' (over)'}`}`} />
              <Input label="Note" value={note} onChangeText={setNote} placeholder="Anything to remember about this day" wide multiline />
            </View>
            {act.error && (act.error as any)?.data?.field !== 'cash_counted' ? <Banner tone="bad">{errText(act.error)}</Banner> : null}
            <View style={styles.filterRow}>
              <Btn label={c.status === 'closed' ? 'Close Again' : 'Close Day'} loading={act.isPending && act.variables === 'close'} onPress={() => act.mutate('close')} />
              {c.status === 'closed' ? <Btn kind="ghost" label="Reopen" loading={act.isPending && act.variables === 'reopen'} onPress={() => act.mutate('reopen')} /> : null}
            </View>
          </>
        ) : !latest ? <Txt muted>Not closed yet.</Txt> : null}
        {c.history.length > 1 ? (
          <Collapsible title={`Earlier Closings (${c.history.length - 1})`}>
            {c.history.slice(1).map((h: any) => (
              <Line key={h.id} name={`${h.action === 'close' ? 'Closed' : 'Reopened'} by ${h.created_by_name ?? h.created_by_username ?? 'someone'}`}
                sub={[whenText(h.created_at), h.note].filter(Boolean).join(' · ')}
                right={h.action === 'close' ? `${h.cash_counted == null ? 'Not counted' : money(h.cash_counted)} / ${money(h.cash_expected)}` : undefined} />
            ))}
          </Collapsible>
        ) : null}
      </Section>

      {/* ---- money received ---- */}
      <Section title="Money Received" note="Payments recorded with this day's date, against any sale. Expected cash = the cash payments.">
        <View style={styles.metricRow}>
          {rc.by_mode.length ? rc.by_mode.map((m: any) => (
            <Metric key={m.mode ?? 'none'} label={`${m.mode ?? 'No type'} · ${plural(m.payments, 'payment')}`} value={money(m.amount)} strong={m.mode === 'Cash'} wide />
          )) : <Metric label="Payments" value="None" />}
        </View>
        {rc.rows.length ? (
          <Collapsible title={`Payments (${rc.rows.length})`}>
            {rc.rows.map((x: any) => (
              <Line key={x.id} href={`/sales/${x.sale_id}`} name={[x.invoice_no ?? `Sale #${x.sale_id}`, x.customer_name].filter(Boolean).join(' · ')}
                sub={[x.mode ?? 'No type', x.earlier_sale ? `sale of ${dateLong(x.sale_day)}` : '', x.no_date ? 'no payment date: day entered' : '', x.note].filter(Boolean).join(' · ')}
                right={money(x.amount)} />
            ))}
          </Collapsible>
        ) : null}
      </Section>

      {/* ---- sales ---- */}
      <Section title="Sales" right={s.sales ? <GoTo href={`/sales?from=${day}&to=${day}`}>Open in Sales</GoTo> : undefined}>
        <View style={styles.metricRow}>
          <Metric label="Sales" value={fmt(s.sales, 0)} />
          <Metric label="Total value" value={money(s.total_value)} strong wide />
          <Metric label="GST" value={money(s.gst_total)} wide />
          <Metric label="Not paid yet" value={money(s.not_paid)} tone={s.not_paid ? 'warn' : undefined} wide />
          <Metric label="Sold" value={[s.litres != null ? `${fmt(s.litres, 3)} L` : '', s.kg != null ? `${fmt(s.kg, 3)} kg` : ''].filter(Boolean).join(' · ') || '-'} wide />
        </View>
        {s.channels.length ? (
          <View style={styles.metricRow}>
            {s.channels.map((ch: any) => <Metric key={ch.channel ?? 'none'} label={`${ch.channel ?? 'No channel'} · ${plural(ch.sales, 'sale')}`} value={money(ch.total_value)} wide />)}
          </View>
        ) : null}
        {s.paid_by_mode.length ? (
          <Txt muted size={font.sm}>Paid against these sales (any day): {s.paid_by_mode.map((m: any) => `${m.value ?? 'No type'} ${money(m.paid)}`).join(' · ')}</Txt>
        ) : null}
        {s.products.length ? (
          <Collapsible title={`Products Sold (${s.products.length})`}>
            {s.products.map((x: any) => <Line key={x.id ?? 'none'} name={x.name ?? 'No product'} sub={qty(x.qty, x.unit)} right={money(x.amount)} />)}
          </Collapsible>
        ) : null}
        {s.rows.length ? (
          <Collapsible title={`Sales of the Day (${s.rows.length})`}>
            {s.rows.map((x: any) => (
              <Line key={x.id} href={`/sales/${x.id}`} name={[x.invoice_no ?? `Sale #${x.id}`, x.customer_name].filter(Boolean).join(' · ')}
                sub={[x.products, x.channel].filter(Boolean).join(' · ')}
                right={<><Txt oneLine>{money(x.total_value)}</Txt>{x.payment_status ? <Badge label={x.payment_status} tone={statusTone(x.payment_status)} /> : null}</>} />
            ))}
          </Collapsible>
        ) : null}
      </Section>

      {/* ---- production ---- */}
      <Section title="Production" note="Batches of this day's production date. Wastage is for the record only.">
        <View style={styles.metricRow}>
          <Metric label="Batches" value={fmt(p.batches, 0)} />
          <Metric label="Open" value={fmt(p.counts.open, 0)} tone={p.counts.open ? 'warn' : undefined} />
          <Metric label="Closed" value={fmt(p.counts.closed, 0)} />
          <Metric label="Draft" value={fmt(p.counts.draft, 0)} />
          <Metric label="Seed used" value={qty(p.input_kg, 'kg')} wide />
          <Metric label="Oil made" value={qty(p.oil_litres, 'litre')} wide />
          <Metric label="Oil cake" value={qty(p.cake_kg, 'kg')} wide />
          <Metric label="Wastage" value={qty(p.wastage_kg, 'kg')} wide />
        </View>
        {p.oils.length ? (
          <View style={styles.metricRow}>
            {p.oils.map((x: any) => <Metric key={x.id ?? 'none'} label={`${x.name ?? 'Oil not set'} · ${plural(x.batches, 'batch')}`} value={qty(x.oil_litres, 'litre')} wide />)}
          </View>
        ) : null}
        {p.rows.length ? (
          <Collapsible title={`Batches of the Day (${p.rows.length})`}>
            {p.rows.map((x: any) => (
              <Line key={x.id} href={`/production/${x.id}`} name={x.batch_name ?? x.batch_no ?? `Batch #${x.id}`}
                sub={[x.ganuga_name, x.material_name, x.input_kg != null ? `${fmt(x.input_kg, 3)} kg in` : '', x.cake_kg != null ? `${fmt(x.cake_kg, 3)} kg cake` : ''].filter(Boolean).join(' · ')}
                right={<><Txt oneLine>{x.oil_litres != null ? `${fmt(x.oil_litres, 3)} L` : '-'}</Txt><BatchStatus status={x.status} /></>} />
            ))}
          </Collapsible>
        ) : null}
      </Section>

      {/* ---- intake ---- */}
      <Section title="Raw Material Intake" note="Entries of this day's purchase date. Only Accepted entries are in stock.">
        <View style={styles.metricRow}>
          <Metric label="Entries" value={fmt(ik.entries, 0)} />
          <Metric label="Weight" value={qty(ik.kg, 'kg')} wide />
          <Metric label="Value" value={money(ik.value)} wide />
          {ik.by_status.map((x: any) => (
            <Metric key={x.status ?? 'none'} label={`${x.status ?? 'No status'} · ${plural(x.entries, 'entry')}`} value={qty(x.kg, 'kg')}
              tone={x.status === 'Needs review' ? 'warn' : x.status === 'Rejected' ? 'bad' : undefined} wide />
          ))}
        </View>
        {ik.by_material.length ? (
          <View style={styles.metricRow}>
            {ik.by_material.map((x: any) => <Metric key={x.id ?? 'none'} label={x.name ?? 'Material not set'} value={qty(x.kg, 'kg')} wide />)}
          </View>
        ) : null}
        {ik.rows.length ? (
          <Collapsible title={`Entries of the Day (${ik.rows.length})`}>
            {ik.rows.map((x: any) => (
              <Line key={x.id} href={`/intake/${x.id}`} name={x.lot_name ?? x.lot_no ?? `Intake #${x.id}`}
                sub={[x.kg != null ? `${fmt(x.kg, 3)} kg` : '', x.rate_per_kg != null ? `${money(x.rate_per_kg)} / kg` : '', x.lot_no].filter(Boolean).join(' · ')}
                right={<>{x.total_value != null ? <Txt oneLine>{money(x.total_value)}</Txt> : null}{x.quality_status ? <Badge label={x.quality_status} tone={statusTone(x.quality_status)} /> : null}</>} />
            ))}
          </Collapsible>
        ) : null}
      </Section>

      {/* ---- stock ---- */}
      <Section title="Stock Movement" note={<>Every item that moved on this stock date: opening, what came in and went out, closing. Tap an item for its history. A physical count is saved from <GoTo href="/stock/adjust">Stock › Adjust</GoTo>.</>}>
        <DataList rows={d.stock.items} cols={stockCols} empty="No stock moved on this day."
          onPress={(r) => router.push(`/stock/ledger?item_key=${encodeURIComponent(r.item_key)}&from=${day}&to=${day}` as any)} />
        {d.stock.adjustments.length ? (
          <Collapsible title={`Adjustments and Damage (${d.stock.adjustments.length})`} initiallyOpen>
            {d.stock.adjustments.map((x: any) => (
              <Line key={x.id} href={`/stock/ledger?item_key=${encodeURIComponent(x.item_key)}&from=${day}&to=${day}`}
                name={x.item_name ?? `Unknown item (${x.item_key})`}
                sub={[x.move_type === 'damage' ? 'Damage' : 'Adjustment', x.lot_name ?? x.lot_no, x.batch_name ?? x.batch_no, x.note, x.who ? `by ${x.who}` : ''].filter(Boolean).join(' · ')}
                right={<Txt bold oneLine color={x.qty_delta < 0 ? colors.warn : undefined}>{signedQty(x.qty_delta, x.unit)}</Txt>} />
            ))}
          </Collapsible>
        ) : null}
      </Section>

      {/* ---- still open ---- */}
      <Section title="Still Open" note="What is waiting, on any day, plus this day's sales not fully paid.">
        <View style={styles.metricRow}>
          <Metric label="Open batches" value={fmt(o.batches.total, 0)} tone={o.batches.total ? 'warn' : undefined} />
          <Metric label="Intake needs review" value={fmt(o.needs_review.total, 0)} tone={o.needs_review.total ? 'warn' : undefined} />
          <Metric label="Not paid (this day)" value={money(o.owed.balance_due)} tone={o.owed.total ? 'warn' : undefined} wide />
          <Metric label="Changes waiting" value={fmt(o.changes.total, 0)} tone={o.changes.total ? 'warn' : undefined} />
        </View>
        {o.batches.total ? (
          <Collapsible title={`Open Batches (${o.batches.total})`}>
            {o.batches.rows.map((x: any) => (
              <Line key={x.id} href={`/production/${x.id}`} name={x.batch_name ?? x.batch_no ?? `Batch #${x.id}`}
                sub={[x.ganuga_name, x.material_name, x.input_kg != null ? `${fmt(x.input_kg, 3)} kg in` : ''].filter(Boolean).join(' · ')} />
            ))}
            {o.batches.total > o.batches.rows.length ? <GoTo href="/production">All open batches in Production</GoTo> : null}
          </Collapsible>
        ) : null}
        {o.needs_review.total ? (
          <Collapsible title={`Intake Needs Review (${o.needs_review.total}${o.needs_review.on_day ? `, ${o.needs_review.on_day} from this day` : ''})`}>
            {o.needs_review.rows.map((x: any) => (
              <Line key={x.id} href={`/intake/${x.id}`} name={x.lot_name ?? x.lot_no ?? `Intake #${x.id}`} sub={dateLong(x.day)} right={qty(x.kg, 'kg')} />
            ))}
            {o.needs_review.total > o.needs_review.rows.length ? <GoTo href="/intake">All entries in Raw Material Intake</GoTo> : null}
          </Collapsible>
        ) : null}
        {o.owed.total ? (
          <Collapsible title={`Not Fully Paid (${o.owed.total})`}>
            {o.owed.rows.map((x: any) => (
              <Line key={x.id} href={`/sales/${x.id}`} name={[x.invoice_no ?? `Sale #${x.id}`, x.customer_name].filter(Boolean).join(' · ')}
                sub={`${x.payment_status ?? 'No payment'} · total ${money(x.total_value)}`} right={<Txt bold oneLine color={colors.warn}>{money(x.balance_due)} due</Txt>} />
            ))}
          </Collapsible>
        ) : null}
        {o.changes.total ? (
          <Collapsible title={`Changes Waiting for an Admin (${o.changes.total})`}>
            {o.changes.rows.map((x: any) => (
              <Line key={x.id} href={isAdmin ? '/approvals' : x.entity === 'sales' ? `/sales/${x.entity_id}` : undefined}
                name={[x.invoice_no ?? `Request #${x.id}`, x.customer_name].filter(Boolean).join(' · ')}
                sub={[x.requested_by_name ? `sent by ${x.requested_by_name}` : '', whenText(x.requested_at), x.reason].filter(Boolean).join(' · ')} />
            ))}
          </Collapsible>
        ) : null}
      </Section>
    </Screen>
  );
}
