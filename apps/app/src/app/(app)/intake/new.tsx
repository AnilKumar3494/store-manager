import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useValues } from '@/lib/form';
import { IntakeForm, intakeValues } from '@/lib/intakeForm';
import { styles } from '@/lib/theme';
import { Banner, Btn, Card, Screen, errText, today } from '@/lib/ui';

export default function IntakeNew() {
  const qc = useQueryClient();
  const [v, set] = useValues(intakeValues({ purchase_date: today(), quality_status: 'Needs review' }));
  const [files, setFiles] = useState<any[]>([]); // photos are already saved; the entry picks them up when it is saved
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: () => api('/intake', { body: { ...v, file_ids: files.map((f) => f.id) } }),
    onSuccess: (rec) => {
      qc.invalidateQueries({ queryKey: ['intake'] });
      router.replace(`/intake/${rec.id}` as any); // open the saved entry, where its stock postings show
    },
    onError: (e) => setError(errText(e)),
  });
  return (
    <Screen title="New intake entry" subtitle="Nothing is required."
      actions={<Btn label="Back" kind="ghost" onPress={() => router.navigate('/intake' as any)} />}>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <Card style={styles.formCard}>
        <IntakeForm values={v} onChange={set} files={files} onFiles={setFiles} />
        <View style={styles.screenActions}>
          <Btn label="Save entry" loading={save.isPending} onPress={() => { setError(''); save.mutate(); }} />
        </View>
      </Card>
    </Screen>
  );
}
