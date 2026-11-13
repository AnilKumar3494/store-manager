// Review screen for the form inputs. Not a real feature: remove once real forms use these.
import React from 'react';
import { FormFields, useValues, type FieldDef } from '@/lib/form';
import { font } from '@/lib/theme';
import { Banner, Btn, Card, KV, Screen, Txt, today } from '@/lib/ui';

const fields: FieldDef[] = [
  { key: 'text', label: 'Text', placeholder: 'Type anything' },
  { key: 'number', label: 'Number (kg)', type: 'number', hint: 'Opens the number keypad on phones' },
  { key: 'date', label: 'Date', type: 'date' },
  { key: 'time', label: 'Time', type: 'time' },
  { key: 'grade', label: 'Select', type: 'select', choices: ['A', 'B', 'C'].map((g) => ({ value: g, label: `Grade ${g}` })) },
  { key: 'material', label: 'Select (number values)', type: 'select', choices: [
    { value: 1, label: 'Groundnut' }, { value: 2, label: 'Sesame' }, { value: 3, label: 'Coconut' }, { value: 4, label: 'Safflower' },
  ] },
  { key: 'remarks', label: 'Multiline', type: 'multiline' },
];

export default function FormDemo() {
  const [v, set, setAll] = useValues<Record<string, any>>({ date: today() });
  return (
    <Screen title="Form inputs" subtitle="Demo of every input type. Nothing is required."
      actions={<Btn label="Clear all" kind="ghost" small onPress={() => setAll({})} />}>
      <Banner>Date, time and select open the device's own picker.</Banner>
      <Card><FormFields fields={fields} values={v} onChange={set} /></Card>
      <Card>
        <Txt bold size={font.sm}>Current values</Txt>
        {fields.map((f) => <KV key={f.key} label={f.key} value={v[f.key] === undefined || v[f.key] === '' ? '(empty)' : JSON.stringify(v[f.key])} />)}
      </Card>
    </Screen>
  );
}
