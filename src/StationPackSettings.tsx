import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import { fetchStationPackText, MAX_STATION_PACK_URL, type UrlImportError } from './station-pack-url.ts';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import { compareStationPack, MAX_STATION_PACK_BYTES, parseStationPack, stationPackKey, type StationPack, type StationPackErrorCode } from './station-pack.ts';
import { installStationPack, loadLakeSetups, loadStationPack } from './station-pack-storage.ts';

export type OpenedLakeFile = { status: 'ready'; text: string } | { status: 'too-large' | 'unreadable' };
type Props = { openedFile?: OpenedLakeFile; saveLock?: { current: boolean }; db: SQLiteDatabase; activePack: StationPack | null; setups: StationPack[]; onChanged: (pack: StationPack) => void; onBack: () => void };
type Preview = { pack: StationPack; brandingFallback: boolean; previous: StationPack | null };
type ImportStep = 'overview' | 'source' | 'link';
const INK = '#102b38';
const TEAL = '#005d58';
const parseMessage: Record<StationPackErrorCode, string> = {
  'too-large': 'This file is too large. Choose a lake JSON file under 192 KiB.',
  'invalid-json': 'This file could not be read as lake JSON. Ask your lead for the test pack.',
  'unsupported': 'This version of the lake file is not supported.',
  'not-test': 'This demo accepts only test packs with fictional stations.',
  'unexpected-fields': 'This file contains unsupported settings. Use a lake setup file from your sampling lead.',
  'invalid-pack': 'This file is missing valid lake pack details.',
  'invalid-station': 'A station is missing valid test directions, a simulator pin or a sampling protocol.',
  'duplicate-station': 'This file contains a duplicate station ID.',
  'invalid-sheet': 'This lake setup needs a Google Sheets link or workbook ID.',
};
const urlMessage: Record<UrlImportError, string> = {
  'invalid-url':'Paste a valid HTTPS link to a lake JSON file.',
  'unavailable':'Could not open this link. Check your connection and use a direct link that opens without signing in.',
  'not-json':'This link did not return a JSON file. Use the direct file link, not a sign-in page.',
  'too-large':parseMessage['too-large'],
  'timeout':'The file took too long to download. Check your connection and try again.',
  'cancelled':'Download cancelled. Existing lake data is unchanged.',
};
function Button({label, onPress, disabled, secondary = false}: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{disabled: !!disabled}}
    disabled={disabled} onPress={onPress} accessibilityLabel={label}
    style={({pressed}) => [styles.button, secondary && styles.secondary, pressed && styles.pressed, disabled && styles.disabled]}>
    <Text style={[styles.buttonLabel, secondary && styles.secondaryLabel]}>{label}</Text>
  </Pressable>;
}
export function StationPackSettings({db, activePack, setups, onChanged, onBack, openedFile, saveLock}: Props) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [imageFailed, setImageFailed] = useState(false);
  const [showStations, setShowStations] = useState(false);
  const inFlight = useRef(false);
  const request = useRef<AbortController | null>(null);
  const [step, setStep] = useState<ImportStep>('overview');
  const [url, setUrl] = useState('');
  useEffect(() => () => {
    const open = request.current;
    request.current = null;
    open?.abort();
  }, []);

  useEffect(() => {
    if (!openedFile) return;
    if (openedFile.status !== 'ready') {
      setMessage(openedFile.status === 'too-large' ? parseMessage['too-large'] :
        'Could not read the lake file. Save it to Files, then try again. Existing lake data is unchanged.');
      return;
    }
    let current = true;
    setBusy(true);
    void preparePreview(openedFile.text, () => current).catch(() => {
      if (current) setMessage('Could not preview the lake data. The current pack is unchanged.');
    }).finally(() => {
      if (current) setBusy(false);
    });
    return () => { current = false; };
  }, [openedFile, db]);

  async function preparePreview(text: string, isCurrent = () => true): Promise<boolean> {
    const parsed = parseStationPack(text);
    if (!isCurrent()) return false;
    if (!parsed.ok) { setMessage(parseMessage[parsed.code]); return false; }
    // Re-read current state before preview; a confirmation never silently replaces this revision.
    const previous = await loadStationPack(db);
    if (!isCurrent()) return false;
    const persisted = parsed.pack.schemaVersion === 3
      ? (await loadLakeSetups(db)).find(p => stationPackKey(p) === stationPackKey(parsed.pack)) ?? null : previous;
    if (!isCurrent()) return false;
    const change = compareStationPack(parsed.pack, persisted);
    if (change === 'older') { setMessage('This pack is older than the one already loaded.'); return false; }
    if (change === 'conflict') { setMessage('This pack conflicts with the one already loaded. Ask your lead for a new revision.'); return false; }
    if (change === 'unchanged') { setMessage('This revision is already loaded. Nothing changed.'); return false; }
    setImageFailed(false); setShowStations(false);
    setPreview({pack: parsed.pack, brandingFallback: parsed.brandingFallback, previous});
    return true;
  }

  async function getUrl() {
    if (inFlight.current) return;
    const open = new AbortController();
    request.current = open;
    inFlight.current = true;
    setBusy(true); setMessage('');
    const current = () => request.current === open && !open.signal.aborted;
    try {
      const result = await fetchStationPackText(url, expoFetch, open.signal);
      if (request.current !== open) return;
      if (!result.ok) { setMessage(urlMessage[result.code]); return; }
      if (await preparePreview(result.text, current)) { setUrl(''); }
      else if (open.signal.aborted) setMessage(urlMessage.cancelled);
    } catch {
      if (current()) setMessage('Could not preview the lake data. The current pack is unchanged.');
    } finally {
      if (request.current === open) { request.current = null; inFlight.current = false; setBusy(false); }
    }
  }

  async function choose() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true); setMessage('');
    let file: File | undefined;
    try {
      const result = await DocumentPicker.getDocumentAsync({type: ['application/json', 'text/json', 'public.json', 'text/plain'], multiple: false, copyToCacheDirectory: true});
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset || !asset.name.toLowerCase().endsWith('.json')) {
        setMessage('Choose a file ending in .json. Existing lake data is unchanged.'); return;
      }
      if (asset.size !== undefined && asset.size > MAX_STATION_PACK_BYTES) {
        setMessage(parseMessage['too-large']); return;
      }
      file = new File(asset.uri);
      if (!file.exists || !Number.isFinite(file.size) || file.size === 0) {
        setMessage('The file is not available on this phone. Download it to Files and try again.'); return;
      }
      if (file.size > MAX_STATION_PACK_BYTES) {
        setMessage(parseMessage['too-large']); return;
      }
      await preparePreview(await file.text());
    } catch {
      setMessage('Could not open the lake file. Existing lake data is unchanged.');
    } finally {
      // Only remove a document picker cache copy, never a user’s source.
      const cache = Paths.cache.uri.replace(/\/$/, '') + '/';
      if (file?.uri.startsWith(cache + 'DocumentPicker/')) {
        try { file.delete(); } catch { /* Cache files may already be removed by the OS. */ }
      }
      inFlight.current = false; setBusy(false);
    }
  }

  async function confirm() {
    if (!preview || inFlight.current) return;
    inFlight.current = true; setBusy(true); setMessage('');
    if (saveLock) saveLock.current = true;
    try {
      const result = await installStationPack(db, preview.pack, preview.previous);
      if (result === 'older' || result === 'conflict' || result === 'stale-preview' || result === 'storage-limit') {
        setPreview(null);
        setMessage(result === 'older' ? 'A newer revision is already on this phone. Nothing changed.' :
          result === 'stale-preview' ? 'Lake data changed while previewing. Choose the file again.' :
          result === 'storage-limit' ? 'This phone has reached the test pack limit. Nothing changed.' :
          'This revision conflicts with saved lake data. Nothing changed; request an updated pack.');
        return;
      }
      onChanged(preview.pack);
      setPreview(null); setStep('overview');
      setMessage(result === 'unchanged' ? 'This revision is already loaded.' : 'Lake data loaded. It is ready to use offline.');
    } catch {
      setMessage('Could not save on this phone. Try again. Previously loaded lake data is unchanged.');
    } finally {
      if (saveLock) saveLock.current = false;
      inFlight.current = false; setBusy(false);
    }
  }

  function go(next: ImportStep) {
    setStep(next); setMessage(''); setUrl('');
  }
  function dismissPreview() {
    if (openedFile) { onBack(); return; }
    setPreview(null); go('overview'); setMessage('Existing lake data is unchanged.');
  }

  const pack = preview?.pack;
  const logo = pack?.branding?.logo;
  const installations = new Map<string, { name: string; detail: string }>([
    ['builtin', { name: 'Demo Lake', detail: 'Built-in test lake · 1 station' }],
  ]);
  for (const setup of [...setups, ...(activePack?.schemaVersion === 3 ? [activePack] : [])]) {
    if (setup.schemaVersion !== 3) continue;
    const key = stationPackKey(setup);
    if (!installations.has(key)) {
      installations.set(key, { name: setup.lake.name, detail: `${setup.organization.displayName} · Revision ${setup.revision}` });
    }
  }
  if (activePack && activePack.schemaVersion !== 3) {
    const lakes = new Map<string, number>();
    for (const station of activePack.stations) lakes.set(station.lake, (lakes.get(station.lake) ?? 0) + 1);
    for (const [name, count] of lakes) {
      installations.set(`legacy:${name}`, { name,
        detail: `${activePack.organization.displayName} · Revision ${activePack.revision} · ${count} ${count === 1 ? 'station' : 'stations'}` });
    }
  }

  const heading = preview ? 'Review lake data' : step === 'source' ? 'Add lake' : step === 'link' ? 'Add from link' : 'Lake data';
  return <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={styles.heading}>{heading}</Text>
      {preview && pack ? <>
        <Text style={styles.body}>Check that this is the lake data you meant to add. Nothing changes until you tap Use this pack.</Text>
        <View style={styles.card}>
          {logo && !imageFailed && <Image accessibilityIgnoresInvertColors accessible accessibilityLabel={logo.alt ?? 'Organization logo'}
            style={styles.logo} resizeMode="contain" onError={() => setImageFailed(true)}
            source={{uri: 'data:image/png;base64,' + logo.base64}} />}
          <Text accessibilityRole="header" style={styles.lead}>{pack.schemaVersion === 3 ? pack.lake.name : pack.organization.displayName}</Text>
          {pack.schemaVersion === 3 && <Text style={styles.meta}>{pack.organization.displayName} · Demo Sheet included</Text>}
          <Text style={styles.meta}>Revision {pack.revision} · Published {pack.publishedAt.slice(0, 10)}</Text>
          <Text style={styles.meta}>{pack.stations.length} {pack.stations.length === 1 ? 'station' : 'stations'}</Text>
        </View>
        {pack.schemaVersion === 3 && <Text style={styles.body}>Import saves the lake and its demo Sheet on this phone. It doesn’t open Google or send data.</Text>}
        {pack.schemaVersion !== 3 && preview.previous && preview.previous.organization.id !== pack.organization.id &&
          <Text style={styles.body}>This changes which organization is active. Existing visits and their station revisions are kept.</Text>}
        {preview.brandingFallback && <Text style={styles.body}>Some branding could not be used. Lake data was still checked.</Text>}
        <Text style={styles.body}>Fictional stations only. Do not use these pins for navigation.</Text>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.lead}>Stations in this pack</Text>
          {(showStations ? pack.stations : pack.stations.slice(0, 3)).map(s => <View key={s.id} style={styles.row}>
            <Text style={styles.label}>{s.name}</Text>
            <Text style={styles.meta}>{s.lake} · {s.accessMode} · Station revision {s.revision}</Text>
          </View>)}
          {pack.stations.length > 3 && <Button label={showStations ? 'Hide additional stations' : 'Show all stations'}
            onPress={() => setShowStations(value => !value)} disabled={busy} secondary />}
        </View>
      </> : openedFile ? null : step === 'overview' ? <>
        <Text style={styles.body}>Lake data stays on this phone and works offline.</Text>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.lead}>Lakes on this phone</Text>
          {[...installations].map(([key, lake]) => <View key={key} style={styles.row}>
            <Text style={styles.label}>{lake.name}</Text>
            <Text style={styles.meta}>{lake.detail}</Text>
          </View>)}
        </View>
      </> : step === 'source' ?
        <Text style={styles.body}>Use a lake JSON file or link from your sampling lead.</Text> : <>
        <Text style={styles.body}>Paste a direct HTTPS link that opens without signing in. Internet is needed to download the file.</Text>
        <Text style={styles.label}>Lake JSON link</Text>
        <TextInput accessibilityLabel="Lake JSON link" style={styles.input} placeholder="https://…"
          placeholderTextColor="#546D70" keyboardType="url" autoCapitalize="none" autoCorrect={false}
          maxLength={MAX_STATION_PACK_URL} value={url} editable={!busy} onChangeText={setUrl} />
      </>}
      {busy && <ActivityIndicator accessibilityLabel={preview ? 'Saving lake data' : step === 'link' ? 'Opening JSON link' : 'Opening lake file'} color={TEAL} />}
      {message ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{message}</Text> : null}
      {preview ? <>
        <Button label="Use this pack" onPress={() => void confirm()} disabled={busy} />
        <Button label="Cancel import" onPress={dismissPreview} disabled={busy} secondary />
      </> : openedFile ? <Button label="Done" onPress={onBack} disabled={busy} secondary /> : step === 'overview' ? <>
        <Button label="Add lake" onPress={() => go('source')} disabled={busy} />
        <Button label="Back to Settings" onPress={onBack} disabled={busy} secondary />
      </> : step === 'source' ? <>
        <Button label="File" onPress={() => void choose()} disabled={busy} />
        <Button label="Link" onPress={() => go('link')} disabled={busy} secondary />
        <Button label="Back to Lake data" onPress={() => go('overview')} disabled={busy} secondary />
      </> : <>
        <Button label="Preview lake data" onPress={() => void getUrl()} disabled={busy || !url.trim()} />
        <Button label={busy ? 'Cancel download' : 'Back to import choices'} onPress={() => {
          if (busy) request.current?.abort();
          else go('source');
        }} secondary />
      </>}
    </ScrollView>
  </KeyboardAvoidingView>;
}
export default StationPackSettings;

// Keep this leaf screen in step with the main App frame and controls.
const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#f4f8fa' },
  page: { paddingHorizontal: 20, paddingVertical: 16, gap: 14, alignSelf: 'center', width: '100%', maxWidth: 580 },
  heading: { color: INK, fontSize: 34, fontWeight: '800' },
  lead: { color: INK, fontSize: 23, fontWeight: '800' },
  body: { fontSize: 18, lineHeight: 26, color: INK },
  label: { fontSize: 18, fontWeight: '700', color: INK },
  meta: { fontSize: 15, lineHeight: 21, color: '#395762' },
  card: { backgroundColor: '#fff', borderRadius: 14, borderColor: '#afc3ca', borderWidth: 1, padding: 15, gap: 12 },
  row: { gap: 4 },
  logo: { width: 64, height: 64, borderRadius: 8 },
  input: { minHeight: 54, borderWidth: 2, borderColor: '#4c6f79', borderRadius: 9, paddingHorizontal: 12, paddingVertical: 8, color: INK, fontSize: 22 },
  notice: { fontSize: 17, fontWeight: '700', color: '#24574b' },
  button: { minHeight: 52, backgroundColor: TEAL, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10 },
  buttonLabel: { fontSize: 18, fontWeight: '800', color: '#fff', textAlign: 'center' },
  secondary: { backgroundColor: '#e5f1f1', borderColor: '#42747b', borderWidth: 1 },
  secondaryLabel: { color: INK },
  pressed: { opacity: 0.58 },
  disabled: { opacity: 0.58 },
});
