import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MOVE_LABELS, measuredZero } from '@oilstore/shared';
import { api } from '@/lib/api';
import { SaveAnyway } from '@/lib/auth';
import { DraftBanner, hasDraft, useDraft } from '@/lib/drafts';
import { BadFieldContext, useBadField, useValues } from '@/lib/form';
import { IntakeForm, intakeValues } from '@/lib/intakeForm';
import { LotTrace } from '@/lib/fgLots';
import { colors, styles } from '@/lib/theme';
import { Badge, Banner, Btn, Card, DataList, Input, Screen, Txt, dateStr, dateTime, errText, fmt, statusTone, type Col, savedBy } from '@/lib/ui';
import { History } from '@/lib/activity';

const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n, 3);

const ledgerCols: Col[] = [
  { key: 'move_type', label: 'Movement', flex: 2, primary: true, render: (r) => <Txt bold>{MOVE_LABELS[r.move_type] ?? r.move_type}</Txt> },
  { key: 'entry_date', label: 'Stock date', render: (r) => <Txt>{dateStr(r.entry_date)}</Txt> },
  { key: 'ts', label: 'Recorded', flex: 2, render: (r) => <Txt muted>{dateTime(r.ts)}</Txt> },
  { key: 'qty_delta', label: 'Kg', align: 'right', render: (r) => <Txt bold color={r.qty_delta < 0 ? colors.danger : colors.ok}>{signed(r.qty_delta)}</Txt> },
];

export default function IntakeDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const { data, error: loadError } = useQuery({ queryKey: ['intake', 'one', id], queryFn: () => api(`/intake/${id}`) });
  const [v, set, setAll] = useValues(intakeValues());
  const [files, setFiles] = useState<any[]>([]);
  const [error, setError] = useState('');
  const bad = useBadField(); // the field a refused save names turns red
  const [saved, setSaved] = useState(false);
  const [notice, setNotice] = useState('');
  // the form follows the saved entry, except while it holds unsaved changes (kept by lib/drafts until saved)
  useEffect(() => { if (data) { if (!hasDraft(`intake:${id}`)) setAll(intakeValues(data)); setFiles(data.files ?? []); } }, [data]);
  const base = useMemo(() => (data ? intakeValues(data) : undefined), [data]);
  const draft = useDraft({
    key: `intake:${id}`, check: true, href: `/intake/${id}`, value: v, base, apply: (x) => setAll(intakeValues(x)),
    label: data ? data.lot_name ?? data.lot_no ?? `Intake #${data.id}` : `Intake #${id}`,
  });

  const [short, setShort] = useState(''); // set when a save was refused because stock would go below zero

  const save = useMutation({
    mutationFn: (override: boolean) => api(`/intake/${id}`, { method: 'PUT', body: { ...v, override } }),
    onSuccess: () => { draft.clear(); qc.invalidateQueries({ queryKey: ['intake'] }); setSaved(true); },
    onError: (e: any) => { if (e?.data?.code === 'INSUFFICIENT_STOCK') setShort(errText(e)); else { setError(errText(e)); bad.show(e); } },
  });
  // "Request review": the admins see it under Notifications (dev-notifications); asking again adds a new request
  const [reviewNote, setReviewNote] = useState('');
  const ask = useMutation({
    mutationFn: () => api(`/intake/${id}/review-request`, { body: { note: reviewNote } }),
    onSuccess: () => { setReviewNote(''); qc.invalidateQueries({ queryKey: ['intake'] }); setNotice('Review requested. The admins will see it under Notifications.'); },
    onError: (e) => setNotice(errText(e)),
  });
  const submit = (override: boolean) => { setError(''); bad.clear(); setShort(''); setSaved(false); setNotice(''); save.mutate(override); };

  const back = <Btn label="Back" kind="ghost" onPress={() => router.navigate('/intake' as any)} />;
  if (loadError) return <Screen title="Intake entry" actions={back}><Banner tone="bad">{errText(loadError)}</Banner></Screen>;
  if (!data) return <Screen title="Intake entry" actions={back}><Txt muted>Loading…</Txt></Screen>;

  const ledger: any[] = data.ledger ?? [];

  return (
    <Screen title={data.lot_name ?? 'Intake entry'}
      subtitle={`${data.lot_no ?? `#${data.id}`} · entered ${dateTime(data.created_at)}${savedBy(data.who)}`} actions={back}>
      <View style={styles.screenActions}>
        <Badge label={data.quality_status ?? 'No quality status'} tone={statusTone(data.quality_status)} />
        <Badge label={data.posted ? 'In stock' : 'Not in stock'} tone={data.posted ? 'ok' : 'neutral'} />
        {measuredZero(data) ? <Badge label="Measured 0 kg" tone="warn" /> : null}
      </View>

      <DraftBanner draft={draft} />
      {error ? <Banner tone="bad">{error}</Banner> : null}
      {saved && !error ? <Banner tone="ok">Saved.</Banner> : null}
      {short ? (
        <Banner tone="warn">
          <Txt bold color={colors.warn}>{short}. Some of this stock has already been used, so this change would take stock below zero.</Txt>
          <View style={styles.screenActions}>
            <SaveAnyway loading={save.isPending} onPress={() => submit(true)} />
            <Btn small kind="ghost" label="Cancel" onPress={() => setShort('')} />
          </View>
        </Banner>
      ) : null}

      <BadFieldContext.Provider value={bad.bad}>
      <Card style={styles.formCard}>
        <IntakeForm values={v} onChange={(k, x) => { setSaved(false); bad.clear(k); set(k, x); }} intakeId={id} files={files} onFiles={setFiles} />
        <View style={styles.screenActions}>
          <Btn label="Save changes" loading={save.isPending} onPress={() => submit(false)} />
        </View>
      </Card>
      </BadFieldContext.Provider>

      {ledger.length ? (
        <>
          <Txt bold>Stock Postings</Txt>
          <DataList rows={ledger} cols={ledgerCols} />
        </>
      ) : (
        <Banner tone="warn">
          <Txt bold color={colors.warn}>No stock posted. An entry adds stock once its quality status is Accepted.</Txt>
          {/* ask the admins to review it (dev-notifications): who asked last and when, an optional note */}
          {data.quality_status === 'Needs review' ? (
            <>
              {data.review_id ? (
                <Txt color={colors.warn}>
                  Review requested{data.review_asked_by ? ` by ${data.review_asked_by}` : ''} · {dateTime(data.review_asked_at)}
                  {data.review_note ? ` · “${data.review_note}”` : ''}
                </Txt>
              ) : null}
              <View style={styles.formGrid}>
                <Input label="Note for the Admin" value={reviewNote} onChangeText={setReviewNote} placeholder="What should they look at? (optional)" />
              </View>
              <View style={styles.screenActions}>
                <Btn small label={data.review_id ? 'Request Review Again' : 'Request Review'} loading={ask.isPending} onPress={() => ask.mutate()} />
              </View>
            </>
          ) : null}
          {notice ? <Txt color={colors.warn}>{notice}</Txt> : null}
        </Banner>
      )}

      <LotTrace id={id} />

      <History entity="intake" id={id} root="intake" />
    </Screen>
  );
}
