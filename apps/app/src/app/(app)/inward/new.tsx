import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useValues } from '@/lib/form';
import { InwardForm, inwardValues } from '@/lib/inwardForm';
import { styles } from '@/lib/theme';
import { Banner, Btn, Card, Screen, errText, today } from '@/lib/ui';

export default function InwardNew() {
  const qc = useQueryClient();
  const [v, set] = useValues(inwardValues({ purchase_date: today(), quality_status: 'Pending' }));
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: () => api('/inward', { body: v }),
    onSuccess: (rec) => {
      qc.invalidateQueries({ queryKey: ['inward'] });
      router.replace(`/inward/${rec.id}` as any); // open the saved entry, where its stock postings show
    },
    onError: (e) => setError(errText(e)),
  });
  return (
    <Screen title="New inward entry" subtitle="Nothing is required. The lot number is given when you save."
      actions={<Btn label="Back" kind="ghost" onPress={() => router.navigate('/inward' as any)} />}>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <Card style={styles.formCard}>
        <InwardForm values={v} onChange={set} />
        <View style={styles.screenActions}>
          <Btn label="Save entry" loading={save.isPending} onPress={() => { setError(''); save.mutate(); }} />
        </View>
      </Card>
    </Screen>
  );
}
