import React, { useState } from 'react';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { GRADES, QUALITY_STATUSES } from '@oilstore/shared';
import { api } from '@/lib/api';
import { FormFields, useValues, type FieldDef } from '@/lib/form';
import { Banner, Btn, Card, Screen, Txt, errText, fmt, money, today } from '@/lib/ui';

const choice = (a: string[]) => a.map((x) => ({ value: x, label: x }));

const fields: FieldDef[] = [
  { key: 'purchase_date', label: 'Purchase date', type: 'date' },
  { key: 'invoice_no', label: 'Purchase invoice no.' },
  { key: 'material_id', label: 'Raw material', type: 'master', master: 'material' },
  { key: 'material_type', label: 'Material type', type: 'select', choices: choice(['Seed', 'Other material']) },
  { key: 'grade', label: 'Grade', type: 'select', choices: choice(GRADES) },
  { key: 'qty_kg', label: 'Quantity purchased (kg)', type: 'number' },
  { key: 'moisture_pct', label: 'Moisture %', type: 'number' },
  { key: 'rate_per_kg', label: 'Rate per kg (₹)', type: 'number' },
  { key: 'supplier_id', label: 'Supplier', type: 'master', master: 'supplier' },
  { key: 'supplier_location', label: 'Supplier location (village / city)' },
  { key: 'vehicle_no', label: 'Vehicle number' },
  { key: 'gross_kg', label: 'Gross weight (kg)', type: 'number' },
  { key: 'tare_kg', label: 'Tare weight (kg)', type: 'number' },
  { key: 'net_kg', label: 'Net weight (kg)', type: 'number', hint: 'Leave blank to use gross − tare' },
  { key: 'quality_status', label: 'Quality status', type: 'select', choices: choice(QUALITY_STATUSES) },
  { key: 'location_id', label: 'Storage location', type: 'master', master: 'location' },
  { key: 'remarks', label: 'Remarks', type: 'multiline' },
];

export default function InwardNew() {
  const qc = useQueryClient();
  const [v, set] = useValues<Record<string, any>>({ purchase_date: today(), quality_status: 'Accepted' });
  const [error, setError] = useState('');

  const gross = Number(v.gross_kg), tare = Number(v.tare_kg);
  const net = v.net_kg !== undefined && v.net_kg !== '' ? Number(v.net_kg) : v.gross_kg && v.tare_kg ? gross - tare : v.qty_kg ? Number(v.qty_kg) : null;
  const total = net != null && v.rate_per_kg ? net * Number(v.rate_per_kg) : null;

  const save = useMutation({
    mutationFn: () => api('/inward', { body: v }),
    onSuccess: () => { qc.invalidateQueries(); router.navigate('/inward' as any); },
    onError: (e) => setError(errText(e)),
  });

  return (
    <Screen title="New inward entry" subtitle="Nothing is mandatory right now. Fill what you have.">
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <Card><FormFields fields={fields} values={v} onChange={set} /></Card>
      <Card>
        <Txt muted>Net quantity: <Txt bold>{net != null ? `${fmt(net, 3)} kg` : '-'}</Txt>   ·   Total purchase value: <Txt bold>{total != null ? money(total) : '-'}</Txt></Txt>
        <Txt muted size={13}>Stock increases only when quality status is Accepted. Pending material can be accepted later by an admin.</Txt>
      </Card>
      <Btn label="Save inward entry" loading={save.isPending} onPress={() => { setError(''); save.mutate(); }} />
    </Screen>
  );
}
