// Shared by the new-entry and detail screens of Raw material intake. Nothing is required.
import React, { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Image, Linking, Platform, Pressable, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { GRADES, QUALITY_STATUSES, intakeDiff, intakeNet, intakeTotal } from '@oilstore/shared';
import { api, apiBase } from './api';
import { FormFields, useMasters, type FieldDef } from './form';
import { colors, styles } from './theme';
import { Banner, Btn, Field, Stat, Txt, dateStr, errText, fmt, money, statusTone } from './ui';

const choice = (a: string[]) => a.map((x) => ({ value: x, label: x }));

export const purchaseFields: FieldDef[] = [
  { key: 'purchase_date', label: 'Purchase date', type: 'date' },
  { key: 'invoice_no', label: 'Invoice number' },
];

// The supplier comes first: picking one copies the rest of this section from that supplier's last intake.
export const materialFields: FieldDef[] = [
  { key: 'supplier_id', label: 'Supplier', type: 'master', master: 'supplier', hint: 'Fills the rest from this supplier\'s last intake' },
  { key: 'supplier_location', label: 'Supplier location' },
  { key: 'material_id', label: 'Raw material', type: 'master', master: 'material' },
  { key: 'grade', label: 'Grade', type: 'select', choices: choice(GRADES) },
  { key: 'rate_per_kg', label: 'Rate per kg (₹)', type: 'number' },
  { key: 'location_id', label: 'Storage location', type: 'master', master: 'location' },
];

// What a supplier's last intake fills in, and what a material's last purchase from that supplier fills in
const FROM_SUPPLIER = ['supplier_location', 'material_id', 'grade', 'rate_per_kg', 'location_id'];
const FROM_MATERIAL = ['grade', 'rate_per_kg'];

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
  // earlier entries, newest first, to copy from
  const { data: recent } = useQuery({ queryKey: ['intake', 'recent'], queryFn: () => api<any[]>('/intake'), staleTime: 60_000 });
  // fields this form filled in by itself, with the value it put there. A field the user changes leaves this list,
  // so picking another supplier or material replaces only what the form filled, never what was typed.
  const auto = useRef<Record<string, any>>({});
  const [copied, setCopied] = useState<any>(null); // the entry the supplier's details were copied from

  const same = (a: any, b: any) => isSet(a) && String(a) === String(b);
  const lastOf = (supplierId: any, materialId?: any) => (recent ?? []).find((r) =>
    !same(r.id, intakeId) && same(r.supplier_id, supplierId) && (materialId === undefined || same(r.material_id, materialId)));

  const change = (key: string, v: any) => {
    onChange(key, v);
    delete auto.current[key]; // typed or picked by the user: never replaced by itself
    // fill a field only while it is empty or still holds what the form put there
    const fill = (k: string, x: any) => {
      const mine = !isSet(values[k]) || (k in auto.current && same(auto.current[k], values[k]));
      if (!mine) return;
      const val = isSet(x) ? x : '';
      if (String(val) !== String(values[k] ?? '')) onChange(k, val);
      if (isSet(val)) auto.current[k] = val; else delete auto.current[k];
    };
    if (key === 'supplier_id') {
      const last = isSet(v) ? lastOf(v) : undefined;
      setCopied(last ?? null);
      // its village / city from master data first, else where it was last time
      const loc = suppliers?.find((s) => same(s.id, v))?.data?.location;
      for (const k of FROM_SUPPLIER) fill(k, k === 'supplier_location' ? loc || last?.[k] : last?.[k]);
    }
    if (key === 'material_id' && isSet(values.supplier_id)) {
      // another material: its grade and rate from the last time it came from this supplier (none = cleared, if the form filled them)
      const last = isSet(v) ? lastOf(values.supplier_id, v) : undefined;
      for (const k of FROM_MATERIAL) fill(k, last?.[k]);
    }
  };
  const supplierHint = copied
    ? `Copied from its last intake (${dateStr(copied.purchase_date ?? copied.created_at)}, ${copied.lot_no}). Change anything that is different.`
    : undefined;
  const fields = supplierHint ? materialFields.map((f) => (f.key === 'supplier_id' ? { ...f, hint: supplierHint } : f)) : materialFields;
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
      <FormFields fields={fields} values={values} onChange={change} />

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
