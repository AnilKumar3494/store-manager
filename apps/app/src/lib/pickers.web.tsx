// Date and time fields for the browser: the browser's own <input type="date|time">.
// The Android / iOS version is in pickers.tsx (same names, same props).
import React from 'react';
import { View } from 'react-native';
import { styles, webControl } from './theme';
import { Btn, Field, toHm } from './ui';
import type { PickerProps } from './pickers';

function PickerField({ type, label, hint, value, onChange, now, error, warn }: PickerProps & { type: 'date' | 'time' }) {
  const input = <input type={type} value={value ?? ''} onChange={(e) => onChange(e.target.value)} style={webControl} />;
  return (
    <Field label={label} hint={hint} error={error} warn={warn}>
      {now ? (
        <View style={styles.pickerRow}>
          <View style={styles.fill}>{input}</View>
          <Btn label="Now" kind="ghost" small onPress={() => onChange(toHm(new Date()))} />
        </View>
      ) : input}
    </Field>
  );
}

export const DateField = (p: PickerProps) => <PickerField type="date" {...p} />;
export const TimeField = (p: PickerProps) => <PickerField type="time" {...p} />;
