import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import { fetchStationPackText, MAX_STATION_PACK_URL, type UrlImportError } from './station-pack-url.ts';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import { compareStationPack, MAX_STATION_PACK_BYTES, parseStationPack, stationPackKey, type StationPack, type StationPackErrorCode } from './station-pack.ts';
import { installStationPack, loadLakeSetups, loadStationPack } from './station-pack-storage.ts';

type Props = { db: SQLiteDatabase; activePack: StationPack | null; setups: StationPack[]; onChanged: (pack: StationPack) => void; onBack: () => void };
type Preview = { pack: StationPack; brandingFallback: boolean; previous: StationPack | null };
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
    disabled={disabled} onPress={onPress}
    style={({pressed}) => [styles.button, secondary && styles.secondary, pressed && styles.pressed, disabled && styles.disabled]}>
    <Text style={[styles.buttonLabel, secondary && styles.secondaryLabel]}>{label}</Text>
  </Pressable>;
}
export function StationPackSettings({db, activePack, setups, onChanged, onBack}: Props) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [imageFailed, setImageFailed] = useState(false);
  const [showStations, setShowStations] = useState(false);
  const inFlight = useRef(false);
  const request = useRef<AbortController | null>(null);
  const [showUrl, setShowUrl] = useState(false);
  const [url, setUrl] = useState('');
  useEffect(() => () => {
    const open = request.current;
    request.current = null;
    open?.abort();
  }, []);

  async function preparePreview(text: string, isCurrent = () => true): Promise<boolean> {
    const parsed = parseStationPack(text);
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
      if (await preparePreview(result.text, current)) { setUrl(''); setShowUrl(false); }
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
      setPreview(null);
      setMessage(result === 'unchanged' ? 'This revision is already loaded.' : 'Lake data loaded. It is ready to use offline.');
    } catch {
      setMessage('Could not save on this phone. Try again. Previously loaded lake data is unchanged.');
    } finally {
      inFlight.current = false; setBusy(false);
    }
  }

  const pack = preview?.pack ?? activePack;
  const logo = preview?.pack.branding?.logo;
  const count = new Set(pack?.stations.map(s => s.lake)).size;
  return <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <Text style={styles.badge}>DEMO · SETTINGS</Text>
    <Text accessibilityRole="header" style={styles.heading}>{preview ? 'Review lake data' : 'Lake data'}</Text>
    <Text style={styles.body}>{preview ?
      'Check this is the test pack you meant to load. Nothing changes until you tap Use this pack.' :
      'Import one JSON per lake. Each lake stays available offline; loading another lake does not remove it.'}</Text>
    <View style={styles.card}>
      {logo && !imageFailed && <Image accessibilityIgnoresInvertColors accessible accessibilityLabel={logo.alt ?? 'Organization logo'}
        style={styles.logo} resizeMode="contain" onError={() => setImageFailed(true)}
        source={{uri: 'data:image/png;base64,' + logo.base64}} />}
      <Text accessibilityRole="header" style={styles.cardTitle}>{pack?.schemaVersion === 3 ? pack.lake.name : pack?.organization.displayName ?? 'Built-in Demo Lake'}</Text>
      {pack?.schemaVersion === 3 && <Text style={styles.body}>{pack.organization.displayName} · Demo Sheet included</Text>}
      <Text style={styles.body}>{pack ?
        `Revision ${pack.revision} · Published ${pack.publishedAt.slice(0, 10)}` :
        'No imported pack · Ready offline'}</Text>
      <Text style={styles.body}>{pack ? `${count} ${count === 1 ? 'lake' : 'lakes'} · ${pack.stations.length} ${pack.stations.length === 1 ? 'station' : 'stations'}` : '1 lake · 1 station'}</Text>
    </View>
    {preview && <>
      {preview.pack.schemaVersion === 3 && <Text style={styles.body}>This saves the lake and its demo Sheet on this phone. The app won’t open Google or send anything during import.</Text>}
      {preview.pack.schemaVersion !== 3 && preview.previous && preview.previous.organization.id !== preview.pack.organization.id &&
        <Text style={styles.body}>This changes which organization is active. Existing visits and their station revisions are kept.</Text>}
      {preview.brandingFallback && <Text style={styles.body}>Some branding could not be used. Lake data was still checked.</Text>}
      <Text style={styles.body}>Fictional stations only. Do not use these pins for navigation.</Text>
      <Text accessibilityRole="header" style={styles.cardTitle}>Stations in this pack</Text>
      {preview.pack.stations.slice(0, 3).map(s => <View key={s.id} style={styles.station}>
        <Text style={styles.stationName}>{s.name}</Text>
        <Text style={styles.body}>{s.lake} · {s.accessMode} · station revision {s.revision}</Text>
      </View>)}
    </>}
    {busy && <ActivityIndicator accessibilityLabel={preview ? 'Saving lake data' : showUrl ? 'Opening JSON link' : 'Opening lake file'} color="#0b584b" />}
    {message ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{message}</Text> : null}
    {preview ? <>
      <Button label="Use this pack" onPress={() => void confirm()} disabled={busy} />
      <Button label="Cancel import" onPress={() => { setPreview(null); setMessage('Existing lake data is unchanged.'); }} disabled={busy} secondary />
      {preview.pack.stations.length > 3 && <Button label={showStations ? 'Hide additional stations' : 'Show all stations'}
        onPress={() => setShowStations(value => !value)} disabled={busy} secondary />}
      {showStations && preview.pack.stations.slice(3).map(s => <View key={s.id} style={styles.station}>
        <Text style={styles.stationName}>{s.name}</Text>
        <Text style={styles.body}>{s.lake} · {s.accessMode} · station revision {s.revision}</Text>
      </View>)}
    </> : <>
      {setups.length > 0 && <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.cardTitle}>Lake setups on this phone</Text>
        {setups.map(p => p.schemaVersion === 3 && <Text style={styles.body} key={stationPackKey(p)}>{p.lake.name} · {p.organization.displayName} · Revision {p.revision}</Text>)}
      </View>}
      {!showUrl ? <>
        <Button label="Choose JSON file" onPress={() => void choose()} disabled={busy} />
        <Button label="Import from URL" onPress={() => { setMessage(''); setShowUrl(true); }} disabled={busy} secondary />
      </> : <>
        <Text style={styles.cardTitle}>Lake JSON URL</Text>
        <Text style={styles.body}>Paste a public HTTPS link from your sampling lead. Internet is needed just to download it.</Text>
        <TextInput accessibilityLabel="Lake JSON URL" style={styles.input} placeholder="https://…"
          placeholderTextColor="#546D70" keyboardType="url" autoCapitalize="none" autoCorrect={false}
          maxLength={MAX_STATION_PACK_URL} value={url} editable={!busy} onChangeText={setUrl} />
        <Button label="Preview lake data" onPress={() => void getUrl()} disabled={busy || !url.trim()} />
        <Button label={busy ? 'Cancel download' : 'Use a file instead'} onPress={() => {
          if (busy) request.current?.abort();
          else {setShowUrl(false); setUrl(''); setMessage('');}
        }} secondary />
      </>}
      <Button label="Back to Settings" onPress={onBack} disabled={busy} secondary />
    </>}
  </ScrollView>;
}
export default StationPackSettings;

const styles = StyleSheet.create({
  page: { paddingHorizontal: 22, paddingTop: 20, paddingBottom: 42, gap: 14, flexGrow: 1, backgroundColor: '#f9fcfa' },
  badge: { color: '#075649', fontSize: 13, fontWeight: '800', letterSpacing: 0.7 },
  heading: { color: '#102b32', fontSize: 30, fontWeight: '800' },
  body: { color: '#36565a', fontSize: 16, lineHeight: 23 },
  card: { borderRadius: 14, padding: 16, backgroundColor: '#e6f1ed', gap: 5 },
  cardTitle: { color: '#102b32', fontSize: 18, fontWeight: '700' },
  logo: { width: 64, height: 64, marginBottom: 5, borderRadius: 8 },
  station: { borderRadius: 10, borderColor: '#a5beb7', borderWidth: 1, padding: 12, backgroundColor: '#ffffff' },
  stationName: { color: '#102b32', fontSize: 16, fontWeight: '700' },
  input: { minHeight:52, borderWidth:1.5, borderColor:'#4c6f79', borderRadius:9, backgroundColor:'#fff', paddingHorizontal:12, color:'#102b32', fontSize:17 },
  notice: { borderRadius: 10, backgroundColor: '#e6f1ed', color: '#102b32', padding: 12, fontSize: 16, lineHeight: 23 },
  button: { minHeight: 52, paddingHorizontal: 15, paddingVertical: 12, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: '#075649', backgroundColor: '#075649' },
  buttonLabel: { color: '#ffffff', fontSize: 17, textAlign: 'center', fontWeight: '700', flexShrink: 1 },
  secondary: { backgroundColor: '#ffffff', borderColor: '#a5beb7' },
  secondaryLabel: { color: '#075649' },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.55 },
});
