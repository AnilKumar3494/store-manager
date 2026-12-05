import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { BadFieldContext, useBadField, useValues } from '@/lib/form';
import { ProductionForm, batchBody, productionValues } from '@/lib/productionForm';
import { colors, styles } from '@/lib/theme';
import { Banner, Btn, Card, Screen, Txt, errText, today } from '@/lib/ui';

export default function ProductionNew() {
  const qc = useQueryClient();
  const [v, set] = useValues(productionValues({ production_date: today() }));
  const [files, setFiles] = useState<any[]>([]); // photos are already saved; the batch picks them up when it is saved
  const [error, setError] = useState('');
  const bad = useBadField(); // the field a refused save names turns red
  const [short, setShort] = useState(''); // set when the save was refused because stock would go below zero
  const save = useMutation({
    mutationFn: (override: boolean) => api('/production', { body: { ...batchBody(v), override, file_ids: files.map((f) => f.id) } }),
    onSuccess: (rec) => {
      qc.invalidateQueries({ queryKey: ['production'] });
      qc.invalidateQueries({ queryKey: ['stock'] });
      router.replace(`/production/${rec.id}` as any); // open the saved batch, where its stock postings show
    },
    onError: (e: any) => { if (e?.data?.code === 'INSUFFICIENT_STOCK') setShort(errText(e)); else { setError(errText(e)); bad.show(e); } },
  });
  const submit = (override: boolean) => { setError(''); bad.clear(); setShort(''); save.mutate(override); };
  return (
    <Screen title="New production batch" subtitle="Nothing is required. The batch number is given when you save."
      actions={<Btn label="Back" kind="ghost" onPress={() => router.navigate('/production' as any)} />}>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <BadFieldContext.Provider value={bad.bad}>
      <Card style={styles.formCard}>
        <ProductionForm values={v} onChange={(k, x) => { bad.clear(k); set(k, x); }} files={files} onFiles={setFiles} />
        {short ? (
          <Banner tone="warn">
            <Txt bold color={colors.warn}>{short}. Saving this batch would take stock below zero.</Txt>
            <View style={styles.screenActions}>
              <Btn small kind="danger" label="Save anyway" loading={save.isPending} onPress={() => submit(true)} />
              <Btn small kind="ghost" label="Cancel" onPress={() => setShort('')} />
            </View>
          </Banner>
        ) : null}
        <View style={styles.screenActions}>
          <Btn label="Save batch" loading={save.isPending} onPress={() => submit(false)} />
        </View>
      </Card>
      </BadFieldContext.Provider>
    </Screen>
  );
}
