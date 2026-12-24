// Photos attached to an entry: intake invoice and moisture photos, batch moisture photos.
import React, { useState } from 'react';
import { Image, Linking, Platform, Pressable, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { api, apiBase, withToken } from './api';
import { styles } from './theme';
import { Banner, Btn, Field, errText } from './ui';

/**
 * Photos of one kind. A photo is saved the moment it is added, before the entry itself.
 * Remove hides a photo from the app; the server keeps it (archived).
 * `base` is the API route ('/intake/files', '/production/files'), `owner` the body key that ties a photo to its
 * entry ('intake_id', 'batch_id') and `ownerId` the entry's id: empty on a new entry, whose photos are tied to it
 * when it is saved (file_ids). `files` is every photo of the entry; only those of `kind` are shown here
 * (a photo with no kind counts as `fallback`).
 */
export function Photos({ base, owner, ownerId, kind, fallback = kind, label, hint, files, onChange }: {
  base: string; owner: string; ownerId?: string | number | null; kind: string; fallback?: string;
  label: string; hint?: React.ReactNode; files: any[]; onChange: (files: any[]) => void;
}) {
  const mine = files.filter((f) => (f.kind ?? fallback) === kind);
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
        const saved = await api(base, {
          body: { [owner]: ownerId ?? null, kind, file_name: a.fileName ?? null, mime: a.mimeType ?? 'image/jpeg', data: a.base64 ?? a.uri },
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
      await api(`${base}/${id}`, { method: 'DELETE' });
      onChange(files.filter((f) => f.id !== id));
    } catch (e) {
      setError(errText(e));
    }
  };

  return (
    <Field wide label={label} hint={hint}>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      {mine.length ? (
        <View style={styles.photoRow}>
          {mine.map((f) => {
            const url = withToken(`${apiBase()}${base}/${f.id}`);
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
