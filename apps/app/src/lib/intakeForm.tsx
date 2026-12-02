// Shared by the new-entry and detail screens of Raw material intake. Nothing is required.
import React, { useState } from 'react';
import { Image, Linking, Platform, Pressable, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { GRADES, QUALITY_STATUSES, intakeDiff, intakeNet, intakeTotal } from '@oilstore/shared';
import { api, apiBase } from './api';
import { FormFields, useMasters, type FieldDef } from './form';
import { colors, styles } from './theme';
import { Banner, Btn, Field, Stat, Txt, errText, fmt, money, statusTone } from './ui';

const choice = (a: string[]) => a.map((x) => ({ value: x, label: x }));

export const purchaseFields: FieldDef[] = [
  { key: 'purchase_date', label: 'Purchase date', type: 'date' },
  { key: 'invoice_no', label: 'Invoice number' },
];

export const materialFields: FieldDef[] = [
  { key: 'material_id', label: 'Raw material', type: 'master', master: 'material' },
  { key: 'grade', label: 'Grade', type: 'select', choices: choice(GRADES) },
  { key: 'rate_per_kg', label: 'Rate per kg (₹)', type: 'number' },
  { key: 'supplier_id', label: 'Supplier', type: 'master', master: 'supplier' },
  { key: 'supplier_location', label: 'Supplier location' },
  { key: 'location_id', label: 'Storage location', type: 'master', master: 'location' },
];

export const weightFields: FieldDef[] = [
  { key: 'qty_kg', label: 'Supplier weight (kg)', type: 'number', hint: 'What the supplier says was sent' },
  { key: 'net_kg', label: 'Measured weight (kg)', type: 'number', hint: 'What was weighed here. This is what goes to stock.' },
  { key: 'moisture_pct', label: 'Moisture %', type: 'number', hint: 'Sample reading. A batch using this lot picks it up.' },
];

const isSet = (v: any) => v != null && String(v).trim() !== '';

/** The weight fields, saying under Measured weight when the supplier weight will be used instead. */
const weightFieldsFor = (values: Record<string, any>): FieldDef[] =>
  isSet(values.qty_kg) && !isSet(values.net_kg)
    ? weightFields.map((f) => (f.key === 'net_kg' ? { ...f, hint: 'Supplier weight will be used.' } : f))
    : weightFields;

// after the moisture photo
export const qualityFields: FieldDef[] = [
  { key: 'quality_status', label: 'Quality status', type: 'chips', hint: 'Only Accepted adds to stock',
    choices: QUALITY_STATUSES.map((x) => ({ value: x, label: x, tone: statusTone(x) })) },
  { key: 'remarks', label: 'Remarks', type: 'multiline' },
];

const intakeFields = [...purchaseFields, ...materialFields, ...weightFields, ...qualityFields];

/** Form values from a saved entry (empty text where nothing is set). */
export const intakeValues = (rec: any = {}) =>
  Object.fromEntries(intakeFields.map((f) => [f.key, rec[f.key] ?? ''])) as Record<string, any>;

const signed = (n: number | null) => (n == null ? '-' : (n > 0 ? '+' : '') + fmt(n, 3));

/**
 * Photos of one kind: the purchase invoice, or the moisture meter reading. A photo is saved the moment
 * it is added, before the entry itself. Remove hides a photo from the app; the server keeps it (archived).
 * `intakeId` is empty on a new entry: the photos are tied to the entry when it is saved.
 * `files` is every photo of the entry; only those of `kind` are shown here (no kind = invoice).
 */
export function IntakePhotos({ intakeId, kind, label, files, onChange }: {
  intakeId?: string | number | null; kind: 'invoice' | 'moisture'; label: string; files: any[]; onChange: (files: any[]) => void;
}) {
  const mine = files.filter((f) => (f.kind ?? 'invoice') === kind);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const add = async (camera: boolean) => {
    setError('');
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        setError('The camera cannot be used until you allow it for this app.');
        return;
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6, base64: true };
      const res = camera
        ? await ImagePicker.launchCameraAsync(opts)
        : await ImagePicker.launchImageLibraryAsync({ ...opts, allowsMultipleSelection: true });
      if (res.canceled) return;
      setBusy(camera ? 'camera' : 'library');
      let list = files;
      for (const a of res.assets) {
        const saved = await api('/intake/files', {
          body: { intake_id: intakeId ?? null, kind, file_name: a.fileName ?? null, mime: a.mimeType ?? 'image/jpeg', data: a.base64 ?? a.uri },
        });
        list = [...list, saved];
        onChange(list);
      }
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy('');
    }
  };

  const remove = async (id: number) => {
    setError('');
    try {
      await api(`/intake/files/${id}`, { method: 'DELETE' });
      onChange(files.filter((f) => f.id !== id));
    } catch (e) {
      setError(errText(e));
    }
  };

  return (
    <Field wide label={label}>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      {mine.length ? (
        <View style={styles.photoRow}>
          {mine.map((f) => {
            const url = `${apiBase()}/intake/files/${f.id}`;
            return (
              <View key={f.id} style={styles.photoBox}>
                <Pressable onPress={() => Linking.openURL(url)}>
                  <Image source={{ uri: url }} style={styles.photo} />
                </Pressable>
                <Btn small kind="ghost" label="Remove" onPress={() => remove(f.id)} />
              </View>
            );
          })}
        </View>
      ) : null}
      <View style={styles.screenActions}>
        <Btn small kind="ghost" label="+ Add photos" loading={busy === 'library'} disabled={!!busy} onPress={() => add(false)} />
        {/* in a browser the file chooser itself offers the camera */}
        {Platform.OS !== 'web' ? (
          <Btn small kind="ghost" label="Take photo" loading={busy === 'camera'} disabled={!!busy} onPress={() => add(true)} />
        ) : null}
      </View>
    </Field>
  );
}

/** The three sections of the form, with the weights and the total value shown live while typing. */
export function IntakeForm({ values, onChange, intakeId, files, onFiles }: {
  values: Record<string, any>; onChange: (key: string, v: any) => void;
  intakeId?: string | number | null; files: any[]; onFiles: (files: any[]) => void;
}) {
  const { data: suppliers } = useMasters('supplier');
  const change = (key: string, v: any) => {
    onChange(key, v);
    // picking a supplier fills its village / city, if that is still empty
    if (key === 'supplier_id' && !values.supplier_location) {
      const loc = suppliers?.find((s) => String(s.id) === String(v))?.data?.location;
      if (loc) onChange('supplier_location', loc);
    }
  };
  const diff = intakeDiff(values);
  return (
    <>
      <Txt bold color={colors.primary}>Purchase Details</Txt>
      {/* a field sizes itself for the form grid, so the photos sit in a grid of their own */}
      <View style={styles.formGrid}>
        <IntakePhotos intakeId={intakeId} kind="invoice" label="Invoice image" files={files} onChange={onFiles} />
      </View>
      <FormFields fields={purchaseFields} values={values} onChange={change} />

      <Txt bold color={colors.primary} style={styles.sectionTitle}>Raw Material Details</Txt>
      <FormFields fields={materialFields} values={values} onChange={change} />

      <Txt bold color={colors.primary} style={styles.sectionTitle}>Weight Information</Txt>
      <FormFields fields={weightFieldsFor(values)} values={values} onChange={change} />
      <View style={styles.formGrid}>
        <IntakePhotos intakeId={intakeId} kind="moisture" label="Moisture photo" files={files} onChange={onFiles} />
      </View>
      <FormFields fields={qualityFields} values={values} onChange={change} />
      <View style={styles.statRow}>
        <Stat label="Difference (measured - supplier)" value={signed(diff)} unit="kg" tone={diff != null && diff < 0 ? 'bad' : undefined} />
        <Stat label="Weight for stock" value={fmt(intakeNet(values), 3)} unit="kg" />
        <Stat label="Total purchase value" value={money(intakeTotal(values))} />
      </View>
    </>
  );
}
