import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { BadFieldContext, useBadField, useValues } from '@/lib/form';
import { paymentsBody, type PayRow } from '@/lib/salePayments';
import { SalesForm, saleBody, saleLines, saleValues } from '@/lib/salesForm';
import { colors, styles } from '@/lib/theme';
import { Banner, Btn, Card, Screen, Txt, errText, today } from '@/lib/ui';

export default function SaleNew() {
  const qc = useQueryClient();
  const [v, set] = useValues(saleValues({ sale_date: today() }));
  const [lines, setLines] = useState(saleLines());
  const [payments, setPayments] = useState<PayRow[]>([]); // payments received with the sale, saved with it
  const [error, setError] = useState('');
  const bad = useBadField(); // the field a refused save names turns red (on its line, for an item)
  const [short, setShort] = useState(''); // set when the save was refused because stock would go below zero
  const save = useMutation({
    mutationFn: (override: boolean) => api('/sales', { body: { ...saleBody(v, lines), payments: paymentsBody(payments), override } }),
    onSuccess: (rec) => {
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['stock'] });
      router.replace(`/sales/${rec.id}` as any); // open the saved sale: its invoice and stock postings are there
    },
    onError: (e: any) => { if (e?.data?.code === 'INSUFFICIENT_STOCK') setShort(errText(e)); else { setError(errText(e)); bad.show(e); } },
  });
  const submit = (override: boolean) => { setError(''); bad.clear(); setShort(''); save.mutate(override); };
  return (
    <Screen title="New sale" subtitle="Nothing is required. Saving takes the quantities out of finished goods stock."
      actions={<Btn label="Back" kind="ghost" onPress={() => router.navigate('/sales' as any)} />}>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <BadFieldContext.Provider value={bad.bad}>
        <Card style={styles.formCard}>
          <SalesForm values={v} onChange={(k, x) => { bad.clear(k); set(k, x); }}
            lines={lines} onLines={(l) => { bad.clear(); setLines(l); }}
            payments={payments} onPayments={(p) => { bad.clear(); setPayments(p); }} />
          {short ? (
            <Banner tone="warn">
              <Txt bold color={colors.warn}>{short}. Saving this sale would take stock below zero.</Txt>
              <View style={styles.screenActions}>
                <Btn small kind="danger" label="Save anyway" loading={save.isPending} onPress={() => submit(true)} />
                <Btn small kind="ghost" label="Cancel" onPress={() => setShort('')} />
              </View>
            </Banner>
          ) : null}
          <View style={styles.screenActions}>
            <Btn label="Save sale" loading={save.isPending} onPress={() => submit(false)} />
          </View>
        </Card>
      </BadFieldContext.Provider>
    </Screen>
  );
}
