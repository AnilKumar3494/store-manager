import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { DraftBanner, useDraft } from '@/lib/drafts';
import { BadFieldContext, useBadField, useValues } from '@/lib/form';
import { IntakeForm, intakeValues } from '@/lib/intakeForm';
import { styles } from '@/lib/theme';
import { Banner, Btn, Card, Screen, errText, today } from '@/lib/ui';

export default function IntakeNew() {
  const qc = useQueryClient();
  const [v, set, setAll] = useValues(intakeValues({ purchase_date: today(), quality_status: 'Needs review' }));
  const [files, setFiles] = useState<any[]>([]); // photos are already saved; the entry picks them up when it is saved
  // what is typed (and the photos already taken) is kept until it is saved (lib/drafts)
  const [base] = useState(() => ({ values: v, files: [] as any[] }));
  const draft = useDraft({
    key: 'intake:new', label: 'New Intake Entry', href: '/intake/new', value: { values: v, files }, base,
    apply: (x) => { setAll(intakeValues(x.values)); setFiles(x.files ?? []); },
  });
  const [error, setError] = useState('');
  const bad = useBadField(); // the field a refused save names turns red
  const save = useMutation({
    mutationFn: () => api('/intake', { body: { ...v, file_ids: files.map((f) => f.id) } }),
    onSuccess: (rec) => {
      draft.clear();
      qc.invalidateQueries({ queryKey: ['intake'] });
      router.replace(`/intake/${rec.id}` as any); // open the saved entry, where its stock postings show
    },
    onError: (e) => { setError(errText(e)); bad.show(e); },
  });
  return (
    <Screen title="New intake entry" subtitle="Nothing is required."
      actions={<Btn label="Back" kind="ghost" onPress={() => router.navigate('/intake' as any)} />}>
      <DraftBanner draft={draft} />
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <BadFieldContext.Provider value={bad.bad}>
      <Card style={styles.formCard}>
        <IntakeForm values={v} onChange={(k, x) => { bad.clear(k); set(k, x); }} files={files} onFiles={setFiles} />
        <View style={styles.screenActions}>
          <Btn label="Save entry" loading={save.isPending} onPress={() => { setError(''); bad.clear(); save.mutate(); }} />
        </View>
      </Card>
      </BadFieldContext.Provider>
    </Screen>
  );
}
