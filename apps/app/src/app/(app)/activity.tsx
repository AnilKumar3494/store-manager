// Activity (dev-activity-log, admins only): who did what, newest first, 50 at a time. Filters: the person (or no one:
// before logins / the command line), the screen it happened on, and the days (India time; empty = every day).
// Read only: nothing here changes anything. Managers are sent away by the app shell, and the API answers them 403.
import React, { useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { ACTIVITY_SCREENS } from '@oilstore/shared';
import { api } from '@/lib/api';
import { ActivityChanges, ActivityWhat, atText, whoText, type ActivityRow } from '@/lib/activity';
import { DateRange, SelectField } from '@/lib/form';
import { MoreRows, usePaged } from '@/lib/paging';
import { ExportActions } from '@/lib/exports';
import { colors, styles } from '@/lib/theme';
import { Banner, Chips, DataList, Screen, Txt, errText, type Col } from '@/lib/ui';

const NO_ONE = 'none';
const SCREENS = [{ value: 'all', label: 'All' }, ...ACTIVITY_SCREENS.map((s) => ({ value: s.value, label: s.label }))];

export default function Activity() {
  const [person, setPerson] = useState<string>('');
  const [screen, setScreen] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { data: users } = useQuery({ queryKey: ['users'], queryFn: () => api<any[]>('/users') });
  const people = [
    ...(users ?? []).map((u) => ({ value: String(u.id), label: `${u.name ?? u.username}${u.active ? '' : ' (inactive)'}` })),
    { value: NO_ONE, label: 'Before Logins / System' },
  ];
  const entities = ACTIVITY_SCREENS.find((s) => s.value === screen)?.entities ?? [];
  const query = new URLSearchParams({ user_id: person, entity: entities.join(','), from, to }).toString();
  const list = usePaged<ActivityRow>(['activity', person, screen, from, to], `/activity?${query}`);

  const cols: Col[] = [
    { key: 'what', label: 'What', flex: 3, primary: true, render: (r: ActivityRow) => <ActivityWhat r={r} /> },
    { key: 'who', label: 'Who', min: 8,
      render: (r: ActivityRow) => <Txt bold={!!r.who} color={r.who ? colors.text : colors.muted}>{whoText(r)}</Txt> },
    { key: 'at', label: 'When', min: 9, render: (r: ActivityRow) => <Txt oneLine>{atText(r.at)}</Txt> },
  ];
  const filtered = !!(person || screen !== 'all' || from || to);
  return (
    <Screen title="Activity" subtitle="Who did what in the app, newest first. Entries saved before logins have no person.">
      <View style={styles.activityFilters}>
        <View style={styles.formGrid}>
          <SelectField label="Person" value={person} onChange={(v) => setPerson(String(v))} choices={people} placeholder="Everyone" />
        </View>
        <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
        <Chips options={SCREENS} value={screen} onChange={setScreen} />
      </View>
      <ExportActions name="activity" params={{ user_id: person, entity: entities.join(','), from, to }} />
      {list.error ? <Banner tone="bad">{errText(list.error)}</Banner> : null}
      {list.total != null ? <Txt muted>{`${list.total} entr${list.total === 1 ? 'y' : 'ies'}${filtered ? ' match' : ''}`}</Txt> : null}
      <DataList rows={list.rows} cols={cols}
        detail={(r: ActivityRow) => (r.changes?.length ? <ActivityChanges changes={r.changes} /> : null)}
        empty={filtered ? 'Nothing matches these filters.' : 'Nothing recorded yet.'} />
      <MoreRows shown={list.rows?.length ?? 0} total={list.total} more={list.more} loading={list.loading} onMore={list.loadMore} />
    </Screen>
  );
}
