// The activity log in the app (dev-activity-log): an entry's parts (who, when, what, the field changes) for the
// Activity screen, and the folded History section on a batch, an intake entry, a sale and a Master data item.
// Admins only: GET /activity answers 403 to anyone else, and History is not drawn for them.
import React from 'react';
import { View } from 'react-native';
import { useAuth } from './auth';
import { MoreRows, usePaged } from './paging';
import { colors, font, styles } from './theme';
import { Badge, Card, ChangeRow, Collapsible, GoTo, Txt, errText } from './ui';

export interface ActivityChange { group?: string; label: string; was?: string; now?: string }
export interface ActivityRow {
  id: number; ts: string; at: string; day: string; user_id: number | null; who: string | null;
  no_user: 'before_logins' | 'system' | null; action: string; verb: string; override: boolean; entity: string;
  entity_id: number | null; screen: string | null; kind: string; name: string; link: string | null;
  summary: string | null; changes: ActivityChange[];
}

/** The person, or why there is none. */
export const whoText = (r: ActivityRow) => r.who ?? (r.no_user === 'system' ? 'System (No Sign-in)' : 'Before Logins');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "24 Dec, 3:10 pm" from the India time the API sends ("2026-12-24T15:10"); the year only when it is not this one. */
export function atText(at: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(at ?? '');
  if (!m) return at ?? '-';
  const h = Number(m[4]);
  const time = `${h % 12 || 12}:${m[5]} ${h < 12 ? 'am' : 'pm'}`;
  const year = Number(m[1]) !== new Date().getFullYear() ? ` ${m[1]}` : '';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}${year}, ${time}`;
}

/** The field changes: rows without a group together, then each group (a sale item) under its name. */
export function ActivityChanges({ changes }: { changes: ActivityChange[] }) {
  if (!changes?.length) return null;
  const blocks: { group?: string; rows: ActivityChange[] }[] = [];
  for (const c of changes) {
    const last = blocks[blocks.length - 1];
    if (last && last.group === c.group) last.rows.push(c);
    else blocks.push({ group: c.group, rows: [c] });
  }
  return (
    <View style={styles.changeList}>
      {blocks.map((b, i) => (
        <View key={i} style={styles.changeBox}>
          {b.group ? <Txt bold size={font.sm}>{b.group}</Txt> : null}
          {b.rows.map((c, j) => <ChangeRow key={j} label={c.label} was={c.was} now={c.now} />)}
        </View>
      ))}
    </View>
  );
}

/** "changed SI-0211 · Sai Stores" with the name as a link, then the kind and the one-line summary. */
export function ActivityWhat({ r }: { r: ActivityRow }) {
  return (
    <View style={styles.activityWhat}>
      <Txt>
        {r.verb}{' '}
        {r.link ? <GoTo href={r.link}>{r.name}</GoTo> : <Txt bold>{r.name}</Txt>}
      </Txt>
      <Txt muted size={font.sm}>{[r.kind, r.summary].filter(Boolean).join(' · ')}</Txt>
      {r.override ? <View style={styles.badgeRow}><Badge label="Saved Below Zero" tone="warn" /></View> : null}
    </View>
  );
}

/** The verb without its record: "recorded a payment on" -> "recorded a payment" (History is about one record). */
const shortVerb = (v: string) => v.replace(/\s+(on|to|of|from)$/, '');

/** One entry in a record's History: "Manager · 24 Dec, 3:10 pm", what was done, then the changes. */
function HistoryEntry({ r }: { r: ActivityRow }) {
  return (
    <View style={styles.activityEntry}>
      <Txt muted size={font.sm}>
        <Txt bold size={font.sm} color={r.who ? colors.text : colors.muted}>{whoText(r)}</Txt> · {atText(r.at)}
      </Txt>
      <Txt>
        {shortVerb(r.verb)}
        {r.summary ? <Txt muted> · {r.summary}</Txt> : null}
      </Txt>
      {r.override ? <View style={styles.badgeRow}><Badge label="Saved Below Zero" tone="warn" /></View> : null}
      <ActivityChanges changes={r.changes} />
    </View>
  );
}

/**
 * The folded "History" section of a record: every activity entry about it (its payments, change requests and
 * photos included), newest first, 50 at a time. `root` = the screen's query key root ('sales', 'production',
 * 'intake', 'masters'), so saving the record (which invalidates that root) refreshes it. On a detail screen it is its
 * own card; `inCard` when it sits inside one already (the Master data form). Admins only.
 */
export function History({ entity, id, root, inCard }: { entity: string; id: number | string | null | undefined; root: string; inCard?: boolean }) {
  const { isAdmin } = useAuth();
  if (!isAdmin || id == null || id === '') return null;
  const list = <HistoryList entity={entity} id={String(id)} root={root} inCard={inCard} />;
  return inCard ? list : <Card style={styles.formCard}>{list}</Card>;
}

function HistoryList({ entity, id, root, inCard }: { entity: string; id: string; root: string; inCard?: boolean }) {
  const list = usePaged<ActivityRow>([root, 'activity', entity, id], `/activity?entity=${entity}&entity_id=${id}`);
  const last = list.rows?.[0];
  const n = list.total ?? list.rows?.length ?? 0;
  const summary = list.error ? 'Could not load'
    : !list.rows ? 'Loading…'
    : !n ? 'Nothing recorded'
    : `${n} entr${n === 1 ? 'y' : 'ies'} · last by ${last ? whoText(last) : '-'}, ${last ? atText(last.at) : ''}`;
  return (
    <Collapsible title="History" summary={summary} style={inCard ? styles.sectionTitle : undefined}>
      {list.error ? <Txt color={colors.danger}>{errText(list.error)}</Txt> : null}
      {list.rows && !list.rows.length ? <Txt muted>Nothing recorded for this yet.</Txt> : null}
      <View>{(list.rows ?? []).map((r) => <HistoryEntry key={r.id} r={r} />)}</View>
      <MoreRows shown={list.rows?.length ?? 0} total={list.total} more={list.more} loading={list.loading} onMore={list.loadMore} />
    </Collapsible>
  );
}
