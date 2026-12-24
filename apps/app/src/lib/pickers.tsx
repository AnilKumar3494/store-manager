// Date and time fields for Android / iOS: the phone's own picker.
// The browser version is in pickers.web.tsx (same names, same props).
import React, { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { colors, styles } from './theme';
import { Btn, Field, Txt, toHm, toYmd } from './ui';

export interface PickerProps {
  label?: string;
  hint?: React.ReactNode;
  /** date: 'YYYY-MM-DD', time: 'HH:MM' (24 hour). Empty string = nothing chosen. */
  value?: string | null;
  onChange: (v: string) => void;
  /** Time fields only: a "Now" button beside the field that fills in the device's current time. */
  now?: boolean;
  /** Why the last save was refused for this field (shown in red). */
  error?: string;
  /** The hint is a caution, shown in yellow. */
  warn?: boolean;
}

type Mode = 'date' | 'time';

/** Stored text -> Date for the picker to start on. Anything unreadable starts on now. */
const toDate = (mode: Mode, value?: string | null): Date => {
  const d = new Date();
  const m = mode === 'date' ? /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value ?? '') : /^(\d{1,2}):(\d{2})/.exec(value ?? '');
  if (!m) return d;
  if (mode === 'date') return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d;
};

function PickerField({ mode, label, hint, value, onChange, now, error, warn }: PickerProps & { mode: Mode }) {
  const [open, setOpen] = useState(false); // iOS only; Android opens a system dialog
  const pick = (d: Date) => onChange(mode === 'date' ? toYmd(d) : toHm(d));

  const press = () => {
    if (Platform.OS !== 'android') return setOpen((o) => !o);
    DateTimePickerAndroid.open({
      value: toDate(mode, value), mode, is24Hour: true,
      onValueChange: (_e, d) => pick(d),
      neutralButton: { label: 'Clear' },
      onNeutralButtonPress: () => onChange(''),
    });
  };

  return (
    <Field label={label} hint={hint} error={error} warn={warn}>
      <View style={styles.pickerRow}>
        <Pressable onPress={press} style={[styles.pickerBox, styles.pickerPad, styles.fill]}>
          <Txt color={value ? colors.text : colors.placeholder}>{value || (mode === 'date' ? 'Select date' : 'Select time')}</Txt>
        </Pressable>
        {now ? <Btn label="Now" kind="ghost" small onPress={() => { setOpen(false); pick(new Date()); }} /> : null}
      </View>
      {open ? (
        <View>
          <DateTimePicker value={toDate(mode, value)} mode={mode} display="spinner" is24Hour
            onValueChange={(_e, d) => pick(d)} />
          <View style={styles.pickerActions}>
            <Btn label="Clear" kind="ghost" small onPress={() => { onChange(''); setOpen(false); }} />
            <Btn label="Done" small onPress={() => setOpen(false)} />
          </View>
        </View>
      ) : null}
    </Field>
  );
}

export const DateField = (p: PickerProps) => <PickerField mode="date" {...p} />;
export const TimeField = (p: PickerProps) => <PickerField mode="time" {...p} />;
