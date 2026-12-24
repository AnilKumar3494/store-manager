// Unsaved entries (drafts): what is typed into a form is kept while it is not saved, so leaving the screen (a link in a
// hint, the menu, the tab bar, Back), refreshing the browser or closing the app never loses it.
// A draft is kept in memory for the session and on the device (browsers: localStorage, written at once so a refresh
// cannot beat it; phones: AsyncStorage, written half a second after typing stops and when the screen is left).
// One draft per form and record: 'sale:new', 'sale:42', 'batch:new', 'intake:7', 'adjust:new', 'master:product:12', ...
// A form has a draft only while what it holds differs from what an untouched form holds (`base`): dates and defaults
// the form fills in by itself are part of base, so they never make one. Typing it back to how it was drops the draft.
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Platform, Text, View } from 'react-native';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors, styles } from './theme';
import { Banner, Btn, Txt, dateTime } from './ui';

/** One kept draft. `base` = the form as it stood untouched when editing began (a saved record: as the server sent it). */
interface Entry { value: any; base: any; at: string; label: string; href: string }

const STORE = 'oilstore.drafts';
const web = Platform.OS === 'web' && typeof window !== 'undefined' && !!window.localStorage;
let drafts: Record<string, Entry> = {};
let hydrated = web;
const listeners = new Set<() => void>();
let version = 0; // changes on every change, for useSyncExternalStore
const changed = () => { version++; listeners.forEach((l) => l()); };

if (web) {
  try { drafts = JSON.parse(window.localStorage.getItem(STORE) || '{}') ?? {}; } catch { drafts = {}; }
}
const ready: Promise<void> = web ? Promise.resolve() : AsyncStorage.getItem(STORE)
  .then((s) => { try { drafts = { ...JSON.parse(s || '{}'), ...drafts }; } catch { /* unreadable: start empty */ } })
  .catch(() => {})
  .finally(() => { hydrated = true; changed(); });

let timer: ReturnType<typeof setTimeout> | null = null;
/** Write every draft to the device: at once in a browser (synchronous), a moment later on a phone. */
function persist(now = false) {
  if (web) { try { window.localStorage.setItem(STORE, JSON.stringify(drafts)); } catch { /* full or blocked: memory still has it */ } return; }
  if (timer) clearTimeout(timer);
  const write = () => { timer = null; AsyncStorage.setItem(STORE, JSON.stringify(drafts)).catch(() => {}); };
  if (now) write(); else timer = setTimeout(write, 500);
}
const flush = () => { if (timer) persist(true); };

const fp = (x: any) => JSON.stringify(x ?? null);
// Drafts belong to the person signed in on the device (dev-logins): each is stored as "<user id>|<key>", so on a shared
// tablet one person never sees another's unsaved entry. Drafts kept before logins go to the first person to sign in.
let owner = '';
const own = (key: string) => `${owner}|${key}`;
export function setDraftOwner(userId: string | number | null) {
  owner = userId == null ? '' : String(userId);
  if (owner) {
    const old = Object.keys(drafts).filter((k) => !k.includes('|'));
    if (old.length) {
      const next = { ...drafts };
      for (const k of old) { if (!(own(k) in next)) next[own(k)] = next[k]; delete next[k]; }
      drafts = next;
      persist();
    }
  }
  changed();
}
const get = (key: string): Entry | undefined => drafts[own(key)];
const put = (key: string, e: Entry) => { drafts = { ...drafts, [own(key)]: e }; persist(); changed(); };
const drop = (key: string) => { const k = own(key); if (!(k in drafts)) return; const { [k]: _, ...rest } = drafts; drafts = rest; persist(); changed(); };

/** Is a draft kept for this key? A detail screen asks before it fills its form from the server. */
export const hasDraft = (key: string | null | undefined) => !!key && own(key) in drafts;

// the browser's own "Leave site?" prompt while any open form has unsaved changes
const unsaved = new Set<string>();
if (web) {
  window.addEventListener('beforeunload', (e) => {
    flush();
    if (unsaved.size) { e.preventDefault(); e.returnValue = ''; }
  });
}

function useDrafts() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => version, () => version);
}

/**
 * Keep a form's unsaved entry. `value` = what the form holds now and `base` = what it holds untouched (undefined
 * while a record is still loading), both in a plain shape that can be written down (no React elements, no keys that
 * change on every load). `apply(value, base)` puts a kept draft back into the form. `check`: a saved record, whose
 * server version is compared with the one editing began from. `onDiscard` runs after Discard has put base back (e.g. close the form).
 * Put it after the screen's own "fill the form from the server" effect, so a kept draft lands on top of it.
 */
export function useDraft<T>({ key, label, href, value, base, apply, check, onDiscard }: {
  key: string | null; label: string; href: string; value: T; base: T | undefined;
  apply: (value: T, base: T) => void; check?: boolean; onDiscard?: () => void;
}) {
  useDrafts(); // re-render when drafts change
  const [readyFor, setReadyFor] = useState<string | null>(null); // the key whose kept draft has been looked at
  const [restored, setRestored] = useState<string | null>(null); // the key whose draft was put back on opening
  const [, setHydrated] = useState(hydrated);
  const quiet = useRef<string | null>(null); // after a save: the form as saved, which must not become a draft again
  const fv = fp(value), fb = fp(base);
  const has = base !== undefined;

  useEffect(() => { if (!hydrated) ready.then(() => setHydrated(true)); }, []);

  // opening (or another key): put back a kept draft
  useEffect(() => {
    if (!key || !has || !hydrated || readyFor === key) return;
    const e = get(key);
    if (e) { apply(e.value, e.base ?? base); setRestored(key); } else setRestored(null);
    quiet.current = null;
    setReadyFor(key);
  }, [key, has, hydrated && 1, readyFor]);

  // every change: keep it while it differs from the untouched form, drop it when it does not
  useEffect(() => {
    if (!key || !has || readyFor !== key) return;
    if (quiet.current !== null) { if (fv === quiet.current) return; quiet.current = null; }
    if (fv === fb) { drop(key); return; }
    const was = get(key);
    put(key, { value, base: was ? was.base : base, at: new Date().toISOString(), label, href });
  }, [key, fv, fb, readyFor, label, href]);

  const kept = key && readyFor === key ? get(key) : undefined;
  const dirty = !!kept;
  // the record changed on the server since editing began (looked at on opening and whenever it reloads)
  const serverChanged = !!(check && kept && has && fp(kept.base) !== fb);

  useEffect(() => {
    if (!key || !dirty) return;
    unsaved.add(key);
    return () => { unsaved.delete(key); };
  }, [key, dirty]);
  useEffect(() => () => flush(), []); // leaving the screen: write it down now

  return useMemo(() => ({
    dirty, serverChanged,
    restored: dirty && restored === key,
    at: kept?.at,
    /** Saved (or sent): forget the draft; the form as it stands is not one until it is changed again. */
    clear: () => { if (key) drop(key); quiet.current = fv; setRestored(null); },
    /** Throw the unsaved changes away and show the form as it was. */
    discard: () => {
      if (key) drop(key);
      setRestored(null);
      if (base !== undefined) apply(base, base);
      onDiscard?.();
    },
    /** Keep the unsaved changes over a server version that changed: they now count from that version. */
    keep: () => { if (key && kept && base !== undefined) put(key, { ...kept, base }); },
  }), [dirty, serverChanged, restored, key, kept, fv, fb]);
}

export type Draft = ReturnType<typeof useDraft>;

/**
 * "Unsaved entry restored" with Discard, shown when a form opens with a kept draft; or, when the saved record was
 * changed on the server since editing began, a warning with Keep My Changes / Discard My Changes. Nothing otherwise.
 */
export function DraftBanner({ draft }: { draft: Draft }) {
  if (draft.serverChanged) return (
    <Banner tone="warn">
      <Txt bold color={colors.warn}>This entry was changed by someone else since you started editing it.</Txt>
      <Txt color={colors.warn}>Your unsaved changes are shown. Saving them replaces what is saved now; discarding them shows the saved version.</Txt>
      <View style={styles.screenActions}>
        <Btn small kind="caution" label="Keep My Changes" onPress={draft.keep} />
        <Btn small kind="ghost" label="Discard My Changes" onPress={draft.discard} />
      </View>
    </Banner>
  );
  if (!draft.restored) return null;
  return (
    <Banner tone="info">
      <Txt bold color={colors.info}>Unsaved entry restored.</Txt>
      <Txt color={colors.info}>Kept on this device since {dateTime(draft.at)}. Save it to keep it for good.</Txt>
      <View style={styles.screenActions}>
        <Btn small kind="ghost" label="Discard" onPress={draft.discard} />
      </View>
    </Banner>
  );
}

/** A line naming the unsaved entries whose key starts with one of `prefixes`, each a link to its form. */
export function DraftLinks({ prefixes }: { prefixes: string[] }) {
  useDrafts();
  const list = Object.entries(drafts).filter(([k]) => k.startsWith(`${owner}|`)).map(([k, e]) => [k.slice(owner.length + 1), e] as [string, Entry])
    .filter(([k]) => prefixes.some((p) => k.startsWith(p)))
    .sort((a, b) => b[1].at.localeCompare(a[1].at));
  if (!list.length) return null;
  return (
    <Banner tone="info">
      <Txt color={colors.info}>
        <Txt bold color={colors.info}>{list.length === 1 ? 'Unsaved entry: ' : 'Unsaved entries: '}</Txt>
        {list.map(([k, e], i) => (
          <React.Fragment key={k}>
            {i ? <Txt color={colors.info}> · </Txt> : null}
            <Text style={styles.link} accessibilityRole="link" onPress={() => router.navigate(e.href as any)}>{e.label}</Text>
          </React.Fragment>
        ))}
      </Txt>
    </Banner>
  );
}
