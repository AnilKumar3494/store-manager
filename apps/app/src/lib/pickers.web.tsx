// Date and time fields for the browser: the browser's own <input type="date|time">.
// The Android / iOS version is in pickers.tsx (same names, same props).
import React from 'react';
import { webControl } from './theme';
import { Field } from './ui';
import type { PickerProps } from './pickers';

function PickerField({ type, label, hint, value, onChange }: PickerProps & { type: 'date' | 'time' }) {
  return (
    <Field label={label} hint={hint}>
      <input type={type} value={value ?? ''} onChange={(e) => onChange(e.target.value)} style={webControl} />
    </Field>
  );
}

export const DateField = (p: PickerProps) => <PickerField type="date" {...p} />;
export const TimeField = (p: PickerProps) => <PickerField type="time" {...p} />;
