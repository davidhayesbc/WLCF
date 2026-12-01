import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState, BackHandler, Image, Keyboard, KeyboardAvoidingView, Linking, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { requireOptionalNativeModule } from 'expo';
import { authorizationDiagnostic, demoSheetConfigId, sandboxFileId } from './src/google-sandbox-input';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { parseReading } from './src/model';
import { depthAxisTitle, profileAxisTitles, profileChart, type ProfileQuantity } from './src/profile-chart';
import { loadLocalVisits, persistVisit, removeDraft, loadDelivery, pinDelivery, confirmDelivery, type Delivery, type LocalVisits } from './src/visit-storage';
import { bundledStation, finishVisit, newVisit, newVisitId, recordObservation, sortedHistory, type Observation, type StationSnapshot, type Visit } from './src/visits';
import { googleResult, makeDemoPayload, parseSamples, samplesForLake, sheetStatus, type RemoteProfile } from './src/demo-exchange';
import { StationPackSettings } from './src/StationPackSettings';
import { loadLakeSetups, loadStationPack } from './src/station-pack-storage';
import { stationPackKey, type StationPack } from './src/station-pack';
import { loadDemoSheet, loadVolunteerInitials, migrate, saveDemoSheet, saveVolunteerInitials } from './src/storage';
import { deviceLocation, type DeviceResult } from './src/device-location';
import { distanceMetres, fixQuality, simulateFix } from './src/location-model';
import organizationExample from './design/fixtures/test-wlcf-organization-pack.json';
import { detailGroups, detailWarning, windArrow, optionsFor, secchiAverage, type DetailField, type DetailKey, type VisitDetails } from './src/visit-details';

const INK = '#102b38';
const TEAL = '#005d58';

function Button({ title, action, icon, secondary = false, disabled = false }: {
  title: string; action: () => void; icon?: string; secondary?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
    onPress={action} accessibilityLabel={title} style={({ pressed }) => [s.button, secondary && s.secondary, icon && s.iconButton, (pressed || disabled) && s.dim]}>
    {icon && <Text accessible={false} importantForAccessibility="no" style={[s.buttonIcon, secondary && s.secondaryText]}>{icon}</Text>}
    <Text style={[s.buttonText, secondary && s.secondaryText, icon && s.iconButtonText]}>{title}</Text>
  </Pressable>;
}

function Frame({ children, compact = false }: React.PropsWithChildren<{ compact?: boolean }>) {
  return <SafeAreaView style={s.safe}>
    <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.layout, compact && s.compact]}>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

function BrandHeader({ logo, name, loading = false }: { logo?: string; name: string; loading?: boolean }) {
  return <View style={s.brandHeader}>
    {logo && <View style={s.logoTile}><Image accessible={false} style={s.logo} resizeMode="contain"
      source={{uri:`data:image/png;base64,${logo}`}} /></View>}
    <View style={s.brandCopy}>
      <Text accessibilityRole="header" style={s.brandTitle}>{loading ? 'Field App' : 'Lake visits'}</Text>
      <Text style={s.brandName}>{name}</Text>
    </View>
  </View>;
}

function GpsCheck({ back }: { back: () => void }) {
  const pending = useRef<AbortController | null>(null);
  const acquiring = useRef(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DeviceResult | null>(null);
  const [settingsError, setSettingsError] = useState(false);

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        if (acquiring.current) pending.current?.abort();
        setResult(null);
      }
    });
    return () => {
      listener.remove();
      const last = pending.current;
      pending.current = null;
      last?.abort();
    };
  }, []);

  async function check() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setResult(null);
    setSettingsError(false);
    let next: DeviceResult;
    try {
      next = await deviceLocation.check(controller.signal, () => {
        acquiring.current = true;
        if (AppState.currentState === 'background') controller.abort();
      });
    } catch {
      next = { state: 'unavailable' };
    }
    if (pending.current !== controller) return;
    pending.current = null;
    acquiring.current = false;
    setBusy(false);
    if (AppState.currentState !== 'background') setResult(controller.signal.aborted ? { state: 'cancelled' } : next);
  }

  const fix = result?.state === 'fix' ? result.fix : null;
  const message = busy ? 'Checking location. This can take up to 30 seconds after permission is granted.'
    : result?.state === 'denied' ? 'Location permission was denied. You can continue without it.'
    : result?.state === 'unavailable' ? 'No fresh fix. Check that system location is on, retry outdoors, or continue without it.'
    : result?.state === 'cancelled' ? 'Location check stopped.'
    : fix ? ({
      usable: 'Usable fix for this test.', weak: 'Weak or unknown accuracy. Retry or continue.',
      approximate: 'Approximate location only. Retry with precise permission or continue.',
      stale: 'This fix is no longer recent. Retry or continue.', invalid: 'No usable fix. Retry or continue.',
    })[fixQuality(fix, Date.now())] : 'Not checked yet.';
  return <Frame>
    <Text accessibilityRole="header" style={s.title}>Test GPS</Text>
    <Text style={s.body}>Try outdoors from a safe place on shore. This screen does not use the demo station pin. Your real position is displayed briefly on this screen and is not saved or sent.</Text>
    <View style={s.card}>
      <Text accessibilityLiveRegion="polite" style={s.body}>{message}</Text>
      {fix && <>
        <Text style={s.data}>Permission: {fix.precision}</Text>
        <Text style={s.data}>Latitude: {fix.latitude}</Text>
        <Text style={s.data}>Longitude: {fix.longitude}</Text>
        <Text style={s.data}>Phone-reported accuracy: {fix.accuracy === null ? 'unknown' : `${fix.accuracy.toFixed(1)} m`}</Text>
        <Text style={s.data}>Fix age: {Math.max(0, Math.floor((Date.now() - fix.timestamp) / 1000))} s when displayed</Text>
        <Text style={s.data}>Fix time: {new Date(fix.timestamp).toISOString()}</Text>
      </>}
    </View>
    {busy ? <Button title="Cancel check" action={() => pending.current?.abort()} secondary />
      : <Button title={result ? 'Retry location' : 'Check device GPS'} action={() => void check()} />}
    {result?.state === 'denied' && !result.canAskAgain &&
      <Button title="Open phone settings" action={() => void Linking.openSettings().catch(() => setSettingsError(true))} secondary />}
    {settingsError && <Text style={s.warning}>Open the phone Settings app to change location permission.</Text>}
    <Button title="Back to diagnostics" action={back} secondary />
  </Frame>;
}

const googleSandbox = Platform.OS === 'android'
  ? requireOptionalNativeModule<{ check(id: string): Promise<string>; checkAuthorization(): Promise<string>; connectDemo(id: string): Promise<string>; writeDemo(id: string, actor: string, visit: string, payload: string): Promise<string>; readDemo(id: string): Promise<string> }>('WlcfGoogleSandbox')
  : null;

const googleResults: Record<string, string> = {
  authorized: 'Google authorization verified. No Sheet was opened or changed.',
  confirmed: 'Google authorized this Sheet, and the selected account can edit it. No data was written.',
  prompt_closed: 'Google closed the prompt without returning authorization details (P0). No data was written.',
  prompt_missing: 'Google returned from the prompt but supplied no authorization details (P1). No data was written.',
  no_selection: 'No file was selected. Open Google again and choose the sandbox Sheet.',
  wrong_file: 'Google returned a different file. Choose the exact sandbox Sheet.',
  invalid: 'Enter a Google Sheets link or file ID, or paste the test configuration JSON.',
  config_invalid: 'Use a native demo Sheet link or file ID, or version 1 test JSON.',
  config_saved: 'Demo Sheet saved on this phone. Use Check sandbox Sheet access to verify it before loading samples or sending a made-up visit.',
  config_cleared: 'Demo Sheet removed from this phone.',
  config_failed: 'Could not change the saved demo Sheet. Try again.',
  not_native: 'This is not a native Google Sheet. Use a converted or blank sandbox Sheet.',
  not_editor: 'This Google account cannot edit the sandbox. Use an account with Editor access.',
  not_found: 'The Sheet was not visible to this account. Check its link and sharing.',
  authorization: 'Google did not grant file access. Check the Google test account and try again.',
  access: 'Google refused the access check. Verify test-user access and that the Drive API is enabled.',
  metadata: 'Could not check the Sheet. Check your connection and try again.',
  unavailable: 'Google authorization is not available on this device.',
  busy: 'A Google check is already running.',
};

function GoogleSandbox({ back, demoSheet, setDemoSheet, setups }: {
  back: () => void; demoSheet: string | null; setDemoSheet: (id: string | null) => Promise<void>; setups: StationPack[];
}) {
  const [link, setLink] = useState('');
  const [result, setResult] = useState('');
  const [mode, setMode] = useState<'account' | 'sheet' | 'lake'>('account');
  const [checkedLake, setCheckedLake] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const module = googleSandbox;

  async function saveConfig(clear = false) {
    if (inFlight.current) return;
    setMode('sheet');
    const id = clear ? null : (link.trim().startsWith('{') ? demoSheetConfigId(link) : sandboxFileId(link));
    if (!clear && !id) { setResult('config_invalid'); return; }
    inFlight.current = true;
    setBusy(true);
    setResult('');
    try {
      await setDemoSheet(id);
      setLink('');
      setResult(clear ? 'config_cleared' : 'config_saved');
    } catch {
      setResult('config_failed');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function connect(mode: 'account' | 'sheet' | 'lake', target?: { id: string; key: string }) {
    if (inFlight.current || !module) return;
    setMode(mode);
    setCheckedLake(target?.key ?? '');
    const id = mode === 'lake' ? target?.id : mode === 'sheet' ? (link.trim() ? sandboxFileId(link) ?? demoSheetConfigId(link) : demoSheet) : null;
    if (mode === 'sheet' && !id) {
      setResult('invalid');
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setResult('');
    try {
      setResult(id ? await module.check(id) : await module.checkAuthorization());
    } catch {
      setResult('unavailable');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const feedback = busy ? <Text accessibilityLiveRegion="polite" style={s.body}>Running check or saving settings…</Text>
    : result !== '' ? <Text accessibilityLiveRegion="polite" style={['confirmed', 'authorized', 'config_saved', 'config_cleared'].includes(result) ? s.status : s.warning}>
      {googleResults[result] ?? authorizationDiagnostic(result) ?? googleResults.unavailable}
    </Text> : null;

  return <Frame>
    <Text accessibilityRole="header" style={s.title}>Google connection</Text>
    <Text style={s.body}>Verify that Google can authorize the app. Choose your test account in Google's prompt. No Sheet link is needed.</Text>
    <Button title="Verify Google authorization" action={() => void connect('account')} disabled={busy || !module} />
    {mode === 'account' && feedback}
    {setups.length > 0 && <View style={s.card}>
      <Text style={s.lead}>Lake setup Sheets</Text>
      <Text style={s.body}>Checks access to the Sheet in that lake’s file without reading or writing cells.</Text>
      {setups.map(p => p.schemaVersion === 3 && <View key={stationPackKey(p)}>
        <Button title={`Check ${p.lake.name} Sheet · ${p.organization.displayName}`} secondary disabled={busy || !module}
          action={() => void connect('lake', {id:p.demoSheet, key:stationPackKey(p)})} />
        {mode === 'lake' && checkedLake === stationPackKey(p) && feedback}
      </View>)}
    </View>}
    <Text style={s.body}>Use a private demo Sheet, never a live workbook. The access check does not read or write cells; sending is a separate action on a saved Demo Lake visit.</Text>
    <Text style={s.label}>Sandbox Sheet link, ID, or test JSON</Text>
    {demoSheet && <Text style={s.status}>Demo Sheet configured on this phone.</Text>}
    <TextInput accessibilityLabel="Sandbox Sheet link, ID, or test JSON" value={link} maxLength={2048} multiline
      autoCapitalize="none" autoCorrect={false} editable={!busy} style={[s.input, s.configInput]}
      onChangeText={text => { setLink(text); if (mode === 'sheet') setResult(''); }} />
    <Button title="Check sandbox Sheet access"
      action={() => void connect('sheet')} disabled={busy || !module} />
    {mode === 'sheet' && feedback}
    {link.trim() && <Button title="Save demo Sheet on this phone" secondary
      action={() => void saveConfig()} disabled={busy} />}
    {demoSheet && <Button title="Forget saved demo Sheet" secondary action={() => void saveConfig(true)} disabled={busy} />}
    <Button title="Back to diagnostics" action={back} secondary disabled={busy} />
  </Frame>;
}

function DetailFieldInput({ field, value, edit, disabled, fieldOptions }: {
  field: DetailField; value: string; edit: (value: string) => void; disabled: boolean; fieldOptions?: unknown;
}) {
  const options = 'optionKey' in field ? optionsFor(field.key, fieldOptions) : null;
  const [expanded, setExpanded] = useState(false);
  const [custom, setCustom] = useState(!!options && value !== '' && !options.includes(value));
  const hint = ['secchiReported', 'ysiBarometerUnit'].includes(field.key) && 'hint' in field ? field.hint : '';
  const direction = (label: string) => field.key === 'windDirection' ? windArrow(label) : undefined;
  const warning = detailWarning(field, value);
  return <View style={s.detailField}>
    <Text style={s.label}>{field.label}</Text>
    {hint !== '' && <Text style={s.body}>{hint}</Text>}
    {options && <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${field.label}: ${value || 'Not recorded'}`}
        accessibilityState={{ expanded, disabled }} disabled={disabled} onPress={() => setExpanded(v => !v)}
        style={[s.button, s.secondary, disabled && s.dim]}>
        <Text style={[s.buttonText, s.secondaryText]}>{direction(value) ? `${direction(value)}  ` : ''}{value || 'Not recorded'} {expanded ? '▴' : '▾'}</Text>
      </Pressable>
      {expanded && <View style={s.detailField}>
        {['', ...options].map(option => <Pressable key={option} accessibilityRole="button"
          accessibilityLabel={option || 'Not recorded'} accessibilityState={{ selected: option === value, disabled }} disabled={disabled}
          style={[s.button, s.secondary, direction(option) && s.iconButton, option === value && s.choiceSelected]}
          onPress={() => { setCustom(false); setExpanded(false); edit(option); }}>
          {direction(option) && <Text accessible={false} importantForAccessibility="no" style={[s.buttonIcon, s.secondaryText]}>{direction(option)}</Text>}
          <Text style={[s.buttonText, s.secondaryText, direction(option) && s.iconButtonText]}>{option || 'Not recorded'}</Text>
        </Pressable>)}
        {'allowCustom' in field && <Button title="Other: enter observation" secondary disabled={disabled}
          action={() => { setExpanded(false); setCustom(true); }} />}
      </View>}
    </>}
    {(!options || custom) && <TextInput accessibilityLabel={options ? `${field.label}, custom observation` : field.label}
      value={value} maxLength={256} editable={!disabled} autoCorrect={false}
      keyboardType={'kind' in field ? (Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric') : 'default'}
      onChangeText={edit} style={s.input} />}
    {warning && <Text style={s.warning}>{warning}</Text>}
  </View>;
}

function Details({ draft, navigate, edit, saveText, retry, busy, pause, stationHelp }: {
  draft: Visit; navigate: (change: Partial<Visit>) => void;
  edit: (key: DetailKey, value: string) => void; saveText: string; retry: () => void;
  busy: boolean; pause: () => void; stationHelp: () => void;
}) {
  const { section, details, station, source } = draft;
  const average = secchiAverage(details);
  const water = [...detailGroups[2].fields, detailGroups[0].fields.find(f => f.key === 'hours')!];
  const conditions = [...detailGroups[0].fields.filter(f => f.key === 'date' || f.key === 'time' || f.key === 'initials'), ...detailGroups[1].fields];
  return <Frame key={section}>
    <Text accessibilityRole="header" style={s.title}>Visit details</Text>
    <Text style={s.meta}>{station.lake} · {station.name}</Text>
    {source === 'paper' && <Text style={s.meta}>From paper · Use the original date and time</Text>}
    <SaveFeedback text={saveText === 'Saved on this phone' ? '' : saveText} retry={retry} busy={busy} />
    {section === 0 && source === 'field' && <Button secondary title="Directions & station" icon="↗" action={stationHelp} disabled={busy} />}
    <Text accessibilityRole="header" style={s.lead}>{section === 0 ? 'Conditions' : 'Water & instrument'}</Text>
    <View style={s.card}>
      {(section === 0 ? conditions : water).map(field => <DetailFieldInput key={field.key} field={field} value={details[field.key] ?? ''}
        edit={value => edit(field.key, value)} disabled={busy} fieldOptions={station.fieldOptions} />)}
      {section === 1 && average !== null && <Text style={s.status}>Calculated Secchi average: {average} m</Text>}
    </View>
    {section === 0 ? <Button title="Continue to water details" disabled={busy} action={() => navigate({ section: 1 })} />
      : <Button title="Start depth readings" disabled={busy} action={() => navigate({ lastScreen: 'depth' })} />}
    {section > 0 && <Button title="Back to conditions" secondary disabled={busy} action={() => navigate({ section: 0 })} />}
    <Button title="Pause visit" action={pause} secondary disabled={busy} />
  </Frame>;
}
function SaveFeedback({ text, retry, busy }: { text: string; retry: () => void; busy: boolean }) {
  if (!text) return null;
  return <><Text accessibilityLiveRegion="polite" style={text.startsWith('Could not') ? s.warning : s.status}>{text}</Text>
    {text.startsWith('Could not') && <Button title="Retry local save" action={retry} secondary disabled={busy} />}</>;
}

function AppSetup({ initial, save, back }: { initial: string; save: (value: string) => Promise<void>; back: () => void }) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const saving = useRef(false);
  async function commit() {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await save(value.trim());
      back();
    } catch {
      setFailed(true);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return <Frame>
    <Text accessibilityRole="header" style={s.title}>App setup</Text>
    <Text style={s.body}>Set volunteer initials once for new visits. This stays on this phone. Changing it does not edit existing visits. Use made-up initials for the demo.</Text>
    <Text style={s.label}>Volunteer initials</Text>
    <TextInput accessibilityLabel="Volunteer initials" value={value} maxLength={24} autoCapitalize="characters"
      autoCorrect={false} editable={!busy} onChangeText={setValue} style={s.input} />
    {failed && <Text accessibilityLiveRegion="polite" style={s.warning}>Could not save initials. Use up to 24 characters and try again.</Text>}
    <Button title="Save app setup" action={() => void commit()} disabled={busy} />
    <Button title="Back without saving" action={back} secondary disabled={busy} />
  </Frame>;
}

type Screen = 'home' | 'lake' | 'history' | 'details' | 'depth' | 'review' | 'partial' | 'saved' | 'profile' | 'lookup' | 'station' | 'settings' | 'diagnostics' | 'gps' | 'google' | 'setup' | 'packs';
const numberKeyboard = Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric';
const visitLakeKey = (station: StationSnapshot) => station.lakeSetupKey ?? `legacy:${station.lake}`;
const makeStations = (packs: StationPack[]): StationSnapshot[] => [
  { ...bundledStation, fieldOptions: organizationExample.fieldOptions },
  ...packs.flatMap(active => active.stations.map(item => ({
    organization: active.organization.displayName, packId: active.packId, packRevision: active.revision,
    id: item.id, revision: item.revision, lake: item.lake, name: item.name, timeZone: item.timeZone,
    accessMode: item.accessMode, siteInstructions: item.siteInstructions, buoyStatus: item.buoyStatus,
    protocolId: item.protocol.id, protocolRevision: item.protocol.revision, depths: [...item.protocol.suggestedDepthsM],
    fieldOptions: active.fieldOptions, bundledDemo: false,
    ...(active.schemaVersion === 3 ? {lakeSetupKey: stationPackKey(active)} : {}),
  }))),
];

function RemoteChart({ rows }: { rows: Observation[] }) {
  const [quantity, setQuantity] = useState<ProfileQuantity>('temperature');
  const { fontScale } = useWindowDimensions();
  const chart = profileChart(rows, quantity);
  const tickOffset = 10 * Math.min(fontScale, 1.6);
  return <>
    {(['temperature', 'oxygen'] as const).map(key =>
      <Button key={key} title={`${profileAxisTitles[key]}${quantity === key ? ' · selected' : ''}`}
        secondary={quantity !== key} action={() => setQuantity(key)} />)}
    {chart ? <View style={s.card} accessible accessibilityLabel={
      `${profileAxisTitles[quantity]} by depth in metres. ${chart.count} samples. Surface at the top. Exact readings are below.`
    }>
      <Text style={s.label}>{depthAxisTitle} ↓</Text>
      <View style={s.chartLayout}>
        <View style={{ width: Math.min(75, 44 * fontScale), height: 180 }}>
          {chart.depthTicks.map(tick => <Text key={tick.label} numberOfLines={1} adjustsFontSizeToFit
            maxFontSizeMultiplier={1.6}
            style={[s.chartTick, s.depthTick, { top: `${tick.position}%`, marginTop: -tickOffset }]}>{tick.label}</Text>)}
        </View>
        <View style={s.chartColumn}>
          <View style={s.chart}>
            {chart.depthTicks.map(tick => <View key={tick.label} style={[s.gridLine, { top: `${tick.position}%` }]} />)}
            {chart.measurementTicks.map(tick => <View key={tick.label}
              style={[s.chartTickMark, { left: `${tick.position}%` }]} />)}
            {chart.points.map(p => <View key={p.key} style={[s.dot, p.count > 1 && s.ring, {
              left: `${p.left}%`, top: `${p.top}%`
            }]} />)}
          </View>
          <View style={{ height: 20 * Math.min(fontScale, 1.6) + 5 }}>
            {chart.measurementTicks.map(tick => <Text key={tick.label} numberOfLines={1} adjustsFontSizeToFit
              maxFontSizeMultiplier={1.6}
              style={[s.chartTick, s.measurementTick, { left: `${tick.position - 14}%` }]}>{tick.label}</Text>)}
          </View>
        </View>
      </View>
      <Text style={[s.label, s.chartXAxis]}>{profileAxisTitles[quantity]}</Text>
      {chart.points.some(point => point.count > 1) && <Text style={s.meta}>Ring = overlapping readings.</Text>}
    </View> : <Text style={s.body}>No measurements for this view. See the exact table below.</Text>}
  </>;
}

function ReadingTable({ observations }: { observations: Observation[] }) {
  const seen = new Map<number | string,number>();
  return <View style={s.card}>
    <Text accessibilityRole="header" style={s.lead}>Readings table</Text>
    {observations.map((o,i) => {
      const key = parseReading(o.depth) ?? o.depth;
      const times = (seen.get(key) ?? 0) + 1;
      seen.set(key,times);
      return <View key={i} style={s.detailField} accessible accessibilityLabel={`${o.depth || 'Unknown'} metres${times > 1 ? ', repeat ' + times : ''}. Temperature ${o.temperature || 'not measured'}. Oxygen ${o.oxygen || 'not measured'}.`}>
        <Text style={s.label}>{o.depth || 'Unknown'} m{times > 1 ? ` · repeat ${times}` : ''}</Text>
        <Text style={s.body}>{o.temperature ? `${o.temperature} °C` : 'Temperature not measured'} · {o.oxygen ? `${o.oxygen} mg/L` : 'Oxygen not measured'}</Text>
      </View>;
    })}
    {observations.length === 0 && <Text style={s.body}>No readings.</Text>}
  </View>;
}

function SendDemo({ visit, db, file, openSettings }: { visit: Visit; db: SQLiteDatabase; file: string | null; openSettings: () => void }) {
  const [delivery,setDelivery] = useState<Delivery | null>(null);
  const [ready,setReady] = useState(false);
  const [actor,setActor] = useState('');
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const doing = useRef(false);
  const module = googleSandbox;
  const payload = makeDemoPayload(visit);
  useEffect(() => {
    let mounted = true;
    void loadDelivery(db,visit.id).then(d => { if (mounted) { setDelivery(d);setReady(true); } })
      .catch(() => mounted && setNotice('Could not open the send record. Your visit is still saved.'));
    return () => { mounted = false; };
  },[db,visit.id]);
  useEffect(() => { setActor(''); },[file]);

  async function run(action: () => Promise<void>) {
    if (doing.current) return;
    doing.current = true;setBusy(true);setNotice('');
    try { await action(); } catch { setNotice('Could not confirm the request. Your visit is still saved.'); }
    finally { doing.current=false;setBusy(false); }
  }

  if (!payload || !module) return null;
  const feedback = (status: string) => sheetStatus[status] ?? authorizationDiagnostic(status) ?? 'Google did not confirm this action.';
  const retired = delivery && delivery.file !== file;
  return <View style={s.card}>
    <Text accessibilityRole="header" style={s.lead}>Demo Sheet</Text>
    <Text style={s.body}>Only send made-up readings. Coordinates, initials and notes stay on this phone.</Text>
    {delivery?.state === 'delivered' ? <Text style={s.status}>Delivered to demo Sheet.</Text>
      : retired ? <Text style={s.warning}>This send is pinned to the original demo Sheet. Restore that setting to retry; it will not be rerouted.</Text>
      : file ? <>
        {!actor && !delivery && <Button title="Send to demo Sheet" disabled={busy || !ready} action={() => void run(async () => {
          const r = googleResult(await module.connectDemo(file));
          if (r.status === 'connected' && r.actor && /^[0-9a-f]{64}$/.test(r.actor)) setActor(r.actor);
          else setNotice(feedback(r.status));
        })} />}
        {(actor || delivery) && <>
          <Text style={s.body}>{delivery ? 'Waiting for confirmed delivery. Retry uses the same Sheet and Google account.' : 'Confirm this visit contains only made-up measurements. Google may ask you to choose the same account and file again.'}</Text>
          <Button title={delivery ? 'Retry send' : 'Send visit'} disabled={busy || !ready} action={() => void run(async () => {
            const pinned = await pinDelivery(db,visit.id,{state:'pending',file,account:delivery?.account ?? actor,payload});
            setDelivery(pinned);
            if (pinned.state === 'delivered') return;
            if (pinned.file !== file || pinned.payload !== payload) { setNotice('This send is pinned to different data. Nothing was changed.'); return; }
            const status = (await module.writeDemo(pinned.file,pinned.account,visit.id,pinned.payload));
            if (status !== 'delivered') { setNotice(feedback(status)); return; }
            await confirmDelivery(db,visit.id,pinned);
            setDelivery({ ...pinned, state:'delivered' });
          })} />
        </>}
      </> : <Button title="Set up demo Sheet" action={openSettings} secondary disabled={busy} />}
    {busy && <Text accessibilityLiveRegion="polite" style={s.body}>Waiting for Google…</Text>}
    {notice !== '' && <Text accessibilityLiveRegion="polite" style={s.warning}>{notice}</Text>}
  </View>;
}

function Demo({ db, local, initialInitials, initialDemoSheet, initialPack, initialSetups, packError }: {
  db: SQLiteDatabase; local: LocalVisits; initialInitials: string; initialDemoSheet: string | null; initialPack: StationPack | null; initialSetups: StationPack[]; packError: boolean;
}) {
  const [demoSheet, setDemoSheet] = useState(initialDemoSheet);
  const [initials, setInitials] = useState(initialInitials);
  const [activePack, setActivePack] = useState(initialPack);
  const [setups, setSetups] = useState(initialSetups);
  const [packWarning,setPackWarning] = useState(packError);
  const [draft, setDraft] = useState<Visit | null>(local.draft);
  const [history,setHistory] = useState(local.history);
  const [samples,setSamples] = useState<RemoteProfile[]>([]);
  const [lakeSamples,setLakeSamples] = useState<Record<string, RemoteProfile[]>>({});
  const [sampleFeedback,setSampleFeedback] = useState('');
  const [sampleBusy,setSampleBusy] = useState(false);
  const sampleGate = useRef(false);
  const [profile,setProfile] = useState<{ v: Visit; remote: boolean } | null>(null);
  const [screen,setScreen] = useState<Screen>('home');
  const [mode,setMode] = useState<'field'|'paper'|'history'>('field');
  const [lake,setLake] = useState('');
  const [choice,setChoice] = useState<StationSnapshot | null>(null);
  const [stationReturn,setStationReturn] = useState<'lake'|'details'>('lake');
  const [googleReturn,setGoogleReturn] = useState<'diagnostics'|'profile'|'lake'>('diagnostics');
  const [partialReason,setPartialReason] = useState('');
  const [defer,setDefer] = useState(false);
  const [sim,setSim] = useState<'none'|'good'|'weak'|'unavailable'>('none');
  const current = useRef(draft);
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const writes = useRef(0);
  const transition = useRef(false);
  const [busy,setBusy] = useState(false);
  const [save,setSave] = useState<'idle'|'saving'|'saved'|'failed'>(draft?'saved':'idle');
  const [warning,setWarning] = useState('');
  const [toolsOpen,setToolsOpen] = useState(false);
  const stations = makeStations([...setups, ...(activePack && activePack.schemaVersion !== 3 ? [activePack] : [])]);
  const lakeSetup = setups.find(p => stationPackKey(p) === lake);
  const lakeName = lakeSetup?.schemaVersion === 3 ? lakeSetup.lake.name : lake.slice('legacy:'.length);

  function setCurrent(v: Visit | null) { current.current=v;setDraft(v); }
  function persist(v: Visit) {
    const revision = ++writes.current;setSave('saving');
    const task = queue.current.then(async () => {
      try { await persistVisit(db,v);if (revision===writes.current)setSave('saved');return true; }
      catch { if (revision===writes.current)setSave('failed');return false; }
    });
    queue.current = task; return task;
  }
  async function change(next: Visit, success?: () => void) {
    if (transition.current) return;
    transition.current=true; setBusy(true);
    try {
      if (await persist(next)) { setCurrent(next);setWarning('');success?.(); }
    } finally { transition.current=false;setBusy(false); }
  }
  function patch(p: Partial<Visit>) {
    if (!current.current || transition.current) return;
    const next = {...current.current,...p};
    setCurrent(next);setWarning('');void persist(next);
  }
  function nav(p: Partial<Visit>, to?: Screen) {
    if(current.current) void change({...current.current,...p}, () => { if(to)setScreen(to); });
  }
  function pause() { nav({},'home'); }
  function begin(next: 'field'|'paper'|'history') {
    setMode(next);setLake('');setChoice(null);setSampleFeedback('');setScreen('lake');
  }
  function makeVisit() {
    if (!choice || current.current || mode === 'history') return;
    void change(newVisit(newVisitId(), choice, mode, initials, new Date()), () => setScreen('details'));
  }
  function saveFinished(partial: boolean) {
    const v = current.current;
    if (!v) return;
    const next = finishVisit(v,partial?'partial':'complete',new Date(),partial?partialReason:undefined);
    if (!next) { setWarning(partial?'Record at least one depth and add a short reason.':'Save each depth or finish with a partial visit.'); return; }
    void change(next, () => {
      setHistory(h=>[...h,next]);setProfile({v:next,remote:false});setCurrent(null);setScreen('saved');
    });
  }
  function typeReading(key: 'depth'|'temperature'|'oxygen', value: string) {
    const v=current.current; if(!v)return;
    patch({observations:v.observations.map((o,i)=>i===v.cursor?{...o,[key]:value,recorded:false}:o)});
  }
  function advanceReading() {
    const v=current.current; if(!v)return;
    const next = recordObservation(v);
    if (!next) { setWarning('Enter a non-negative depth and numbers for measurements. Unmeasured fields may stay blank.');return; }
    Keyboard.dismiss();
    void change(next, () => { setToolsOpen(false);setScreen(next.lastScreen); });
  }
  async function deferVisit() {
    const v=current.current; if(transition.current)return;
    if(v?.observations.some(o=>o.recorded || o.temperature || o.oxygen)){ setWarning('This visit already has input. Pause or finish partial to keep it.');return; }
    transition.current=true;setBusy(true);
    try { if(v){await queue.current;await removeDraft(db,v.id);setCurrent(null);}setSave('idle');setScreen('home'); }
    catch {setWarning('Could not defer. The draft was kept.');}
    finally {transition.current=false;setBusy(false);}
  }
  async function getSamples(setup?: StationPack) {
    const target = setup?.schemaVersion === 3 ? setup.demoSheet : demoSheet;
    if(!target || !googleSandbox || sampleGate.current)return;
    sampleGate.current=true;setSampleBusy(true);setSampleFeedback('');
    try {
      const r=googleResult(await googleSandbox.readDemo(target));
      if(r.status==='loaded'){
        const parsed=parseSamples(r.samples);
        const visible = setup?.schemaVersion === 3 ? samplesForLake(parsed, setup.lake.name, stationPackKey(setup)) : parsed;
        if(setup?.schemaVersion === 3) setLakeSamples(prev=>({...prev,[stationPackKey(setup)]:visible}));
        else setSamples(visible);
        setSampleFeedback(visible.length ? `${visible.length} read-only sample visits loaded${r.limited?' (recent eligible tabs only)':''}.` : 'No matching sample visits were found in the demo Sheet.');
      } else setSampleFeedback(sheetStatus[r.status]??authorizationDiagnostic(r.status)??'Could not load samples.');
    } catch {setSampleFeedback('Could not load samples. Local visits are unchanged.');}
    finally {sampleGate.current=false;setSampleBusy(false);}
  }
  function openGoogle(origin: 'diagnostics'|'profile'|'lake') { setGoogleReturn(origin);setScreen('google'); }
  const safeReturn = () => {
    if(busy || sampleBusy)return;
    if(['details','depth','review','lookup','partial'].includes(screen)){pause();return;}
    if(screen==='station'){setScreen(stationReturn);return;}
    if(screen==='gps'){setScreen('diagnostics');return;}
    if(screen==='google'){setScreen(googleReturn);return;}
    if(screen==='profile' && profile?.remote){setScreen('history');return;}
    if(screen==='history'){setSampleFeedback('');setScreen('lake');return;}
    if(['diagnostics','setup','packs'].includes(screen)){setScreen('settings');return;}
    setScreen('home');
  };
  useEffect(() => {
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{
      if(screen==='home')return false;
      // The Google and pack screens control their own boundaries around in-flight work.
      if(screen==='google'||screen==='packs'||screen==='profile')return true;
      safeReturn();return true;
    });
    return ()=>sub.remove();
  });
  const saveText={idle:'',saving:'Saving on this phone…',saved:'Saved on this phone',failed:'Could not save on this phone. Keep the app open and retry.'}[save];
  const retry=()=>{if(current.current)void change(current.current);};
  const showLocal=(v:Visit)=>{setProfile({v,remote:false});setScreen('profile');};
  const showRemote=(v:Visit)=>{setProfile({v,remote:true});setScreen('profile');};
  const report=<SaveFeedback text={saveText} retry={retry} busy={busy} />;
  const renderHeading=(title:string)=> <><Text accessibilityRole="header" style={s.title}>{title}</Text>
    {draft && <Text style={s.body}>{draft.station.lake} · {draft.station.name}{draft.source==='paper'?' · From paper':''}</Text>}</>;

  if(screen==='settings')return <Frame>
    <Text accessibilityRole="header" style={s.title}>Settings & diagnostics</Text>
    <Button title="Lake data · Import JSON" action={()=>setScreen('packs')} />
    <Button title="Volunteer initials" action={()=>setScreen('setup')} secondary />
    <Button title="Diagnostics" action={()=>setScreen('diagnostics')} secondary />
    <Button title="Back to Home" action={()=>setScreen('home')} secondary />
  </Frame>;
  if(screen==='packs')return <SafeAreaView style={s.safe}><StationPackSettings db={db} activePack={activePack} setups={setups} onChanged={pack=>{
    setActivePack(pack);setPackWarning(false);
    if(pack.schemaVersion === 3){
      const key = stationPackKey(pack);
      setSetups(prev=>[...prev.filter(p=>stationPackKey(p)!==key),pack].sort((a,b)=>stationPackKey(a).localeCompare(stationPackKey(b))));
      setLakeSamples(prev=>({...prev,[key]:[]}));
    }
  }} onBack={()=>setScreen('settings')} /></SafeAreaView>;
  if(screen==='setup')return <AppSetup initial={initials} back={()=>setScreen('settings')} save={async value=>{await saveVolunteerInitials(db,value);setInitials(value);}} />;
  if(screen==='diagnostics')return <Frame>
    <Text accessibilityRole="header" style={s.title}>Diagnostics</Text>
    <Text style={s.body}>Optional checks on shore. You don’t need these to record a visit.</Text>
    <Button title="Test GPS" action={()=>setScreen('gps')} />
    <Button title="Test Google connection" action={()=>openGoogle('diagnostics')} secondary />
    <Button title="Back to Settings" action={()=>setScreen('settings')} secondary />
  </Frame>;
  if(screen==='gps')return <GpsCheck back={()=>setScreen('diagnostics')} />;
  if(screen==='google')return <GoogleSandbox back={()=>setScreen(googleReturn)} demoSheet={demoSheet} setups={setups} setDemoSheet={async id=>{
    await saveDemoSheet(db,id);setDemoSheet(id);setSamples([]);setSampleFeedback('');
  }} />;

  if(screen==='home'){
    const brand=activePack?.branding?.logo??(!activePack?organizationExample.branding.logo:undefined);
    return <Frame>
      <BrandHeader logo={brand?.base64} name={activePack?.organization.displayName ?? 'Whistler Lakes Conservation Foundation'} />
      {packWarning && <Text style={s.warning}>Some imported lake data could not be loaded. The built-in demo is available; check Settings.</Text>}
      {draft && <View style={[s.card, s.resumeCard]}>
        <Text accessibilityRole="header" style={s.lead}>Visit in progress</Text>
        <Text style={s.meta}>{draft.station.lake} · {draft.details.date||'No date yet'}</Text>
        <Text style={s.meta}>{draft.lastScreen==='depth'?`Next: ${draft.observations[draft.cursor].depth||'unspecified'} m`:draft.lastScreen==='review'?'Ready to review':'Visit details'}{draft.source==='paper'?' · From paper':''}</Text>
        <Button title="Resume visit" icon="▶" action={()=>setScreen(draft.lastScreen)} />
      </View>}
      <Button title="New visit" icon="+" action={()=>begin('field')} disabled={!!draft} secondary={!!draft} />
      <Button title="Past visits" icon="◷" action={()=>begin('history')} secondary />
      <Button title="Enter from paper" icon="▤" action={()=>begin('paper')} disabled={!!draft} secondary />
      {draft && <Text style={s.meta}>One draft at a time.</Text>}
      <Button title="Settings & diagnostics" icon="⚙" action={()=>setScreen('settings')} secondary />
    </Frame>;
  }
  if(screen==='lake'){
    const sources = mode === 'history' ? [...samples.map(s=>s.visit.station), ...history.map(v=>v.station), ...stations] : stations;
    const lakes = Array.from(new Map(sources.map(st=>[visitLakeKey(st), st])).entries());
    const options=stations.filter(st=>visitLakeKey(st)===lake);
    return <Frame>
      <Text accessibilityRole="header" style={s.title}>Choose a lake</Text>
      <Text style={s.body}>{mode==='paper'?'From paper':mode==='history'?'Past visits':'New visit'} · Available offline</Text>
      {lakes.map(([key,st])=><Button key={key}
        title={lakes.filter(([,item])=>item.lake===st.lake).length>1 ? `${st.lake} · ${st.lakeSetupKey ? st.organization : 'Earlier setup or demo'}` : st.lake}
        secondary={key!==lake} disabled={busy||sampleBusy} action={()=>{
        setLake(key);
        if(mode==='history'){setSampleFeedback('');setScreen('history');}
        else {const possible=stations.filter(item=>visitLakeKey(item)===key);setChoice(possible.length===1?possible[0]:null);}
      }} />)}
      {mode!=='history' && options.length>1 && <View style={s.card}><Text style={s.lead}>Choose a station</Text>
        {options.map(st=><Button key={st.packId+st.id} title={st.name} secondary={!choice || choice.id!==st.id || choice.packId!==st.packId} action={()=>setChoice(st)} disabled={busy} />)}
      </View>}
      {choice && mode!=='history' && <>
        <Text style={s.body}>Station: {choice.name} · Pack revision {choice.packRevision}</Text>
        <Button title={`Use ${choice.name}`} action={makeVisit} disabled={busy} />
        {mode==='field' && <Button title="Directions & station" secondary disabled={busy} action={()=>{setDefer(false);setWarning('');setStationReturn('lake');setScreen('station');}} />}
        {report}
      </>}
      {mode==='history' && <>
        {googleSandbox && (demoSheet
          ? <Button title={sampleBusy?'Loading samples…':(setups.length ? 'Load standalone demo Sheet samples' : 'Load samples from demo Sheet')} action={()=>void getSamples()} secondary disabled={sampleBusy} />
          : <Button title="Set up demo Sheet samples" action={()=>openGoogle('lake')} secondary />)}
        <Text accessibilityLiveRegion="polite" style={s.body}>{sampleFeedback}</Text>
      </>}
      <Button title="Back to Home" action={()=>setScreen('home')} secondary disabled={busy||sampleBusy} />
    </Frame>;
  }
  if(screen==='history'){
    const localRows=sortedHistory(history.filter(v=>visitLakeKey(v.station)===lake));
    const remoteRows=sortedHistory((lakeSetup ? lakeSamples[lake] ?? [] : samples).map(a=>a.visit).filter(v=>visitLakeKey(v.station)===lake));
    return <Frame>
      <Text accessibilityRole="header" style={s.title}>Past visits</Text><Text style={s.lead}>{lakeName}</Text>
      {lakeSetup && googleSandbox && <><Button title={sampleBusy?'Loading samples…':'Load samples from this lake’s Sheet'} secondary disabled={sampleBusy} action={()=>void getSamples(lakeSetup)} />
        <Text accessibilityLiveRegion="polite" style={s.body}>{sampleFeedback}</Text></>}
      <Text style={s.label}>Saved on this phone</Text>
      {!localRows.length && <Text style={s.body}>No visits saved for this lake yet.</Text>}
      {localRows.map(v=><Button key={v.id} title={`${v.details.date||'Date not recorded'} · ${v.station.name}${v.status==='partial'?' · Partial':''}${v.source==='paper'?' · From paper':''}`} secondary action={()=>showLocal(v)} />)}
      {!!remoteRows.length && <><Text style={s.label}>Samples from demo Sheet</Text>
        {remoteRows.map(v=><Button key={v.id} title={`${v.details.date||'Date not recorded'} · ${v.station.name} · Sample`} secondary action={()=>showRemote(v)} />)}
      </>}
      <Button title="Back to lake list" action={()=>{setSampleFeedback('');setScreen('lake');}} secondary disabled={sampleBusy} />
    </Frame>;
  }
  if(screen==='saved'&&profile)return <Frame>
    <Text accessibilityRole="header" style={s.title}>{profile.v.status==='partial'?'Partial visit saved':'Visit saved'}</Text>
    <Text style={s.body}>Saved on this phone. Nothing has been sent.</Text>
    <Button title="View saved visit" action={()=>setScreen('profile')} />
    <Button title="Return home" secondary action={()=>setScreen('home')} />
  </Frame>;
  if(screen==='profile'&&profile){
    const v=profile.v;
    const rows=v.observations.filter(o=>o.recorded);
    return <Frame>
      <Text accessibilityRole="header" style={s.title}>Depth profile</Text>
      <Text style={s.lead}>{v.station.lake} · {v.station.name}</Text>
      <Text style={s.body}>{v.details.date||'Date not recorded'} {v.details.time||''} · {profile.remote?'Sample from demo Sheet · Read only':'Saved on this phone'}{v.status==='partial'?' · Partial':''}{v.source==='paper'?' · From paper':''}</Text>
      <RemoteChart rows={rows} />
      <ReadingTable observations={rows} />
      {!profile.remote && <View style={s.card}>
        <Text accessibilityRole="header" style={s.lead}>Visit details</Text>
        {detailGroups.flatMap<DetailField>(g=>g.fields).filter(f=>v.details[f.key]?.trim()).map(f=><Text key={f.key} style={s.body}>{f.label}: {v.details[f.key]}</Text>)}
        {!!v.reason&&<Text style={s.body}>Partial reason: {v.reason}</Text>}
      </View>}
      {!profile.remote && <SendDemo key={v.id} visit={v} db={db} file={demoSheet} openSettings={()=>openGoogle('profile')} />}
      <Button title="Back to past visits" secondary action={()=>{setLake(visitLakeKey(v.station));setSampleFeedback('');setMode('history');setScreen('history');}} />
      <Button title="Return home" secondary action={()=>setScreen('home')} />
    </Frame>;
  }
  if(screen==='station'){
    const station = draft?.station??choice;
    if(station)return <Frame>
      <Text accessibilityRole="header" style={s.title}>Station & GPS</Text>
      <Text style={s.lead}>{station.lake} · {station.name}</Text>
      <View style={s.card}><Text style={s.label}>Pack revision {station.packRevision} · {station.accessMode}</Text>
        <Text style={s.body}>{station.siteInstructions}</Text>
        <Text style={s.body}>Buoy: {station.buoyStatus}. Demo pins are not directions.</Text></View>
      <Text style={s.body}>Try a made-up fix only. Test real device GPS separately in Diagnostics.</Text>
      <Button title="Check simulated position" action={()=>setSim('good')} secondary />
      <Button title="Simulate weak location" action={()=>setSim('weak')} secondary />
      <Button title="Simulate no location" action={()=>setSim('unavailable')} secondary />
      {sim !== 'none' && <Text accessibilityLiveRegion="polite" style={s.body}>{sim==='unavailable'?'No simulated fix. Continue without GPS.':`${Math.round(distanceMetres(simulateFix(sim,Date.now())!, {latitude:0,longitude:0}))} m from demo pin · simulated accuracy ${simulateFix(sim,Date.now())?.accuracy} m`}</Text>}
      {sim !== 'none' && sim !== 'unavailable' && draft?.source==='field' && <Button title="Record simulated location" action={()=>nav({location:sim},'details')} disabled={busy} />}
      <Button title="Continue without location" secondary disabled={busy} action={()=>setScreen(stationReturn)} />
      {defer ? <Button title="Confirm defer · no sample" secondary disabled={busy} action={()=>void deferVisit()} />
        : <Button title="Defer visit" secondary disabled={busy} action={()=>setDefer(true)} />}
      {!!warning && <Text style={s.warning}>{warning}</Text>}
    </Frame>;
  }

  if(screen==='details'&&draft)return <Details draft={draft} navigate={p=>nav(p,p.lastScreen)} edit={(key,value)=>{
    if(current.current)patch({details:{...current.current.details,[key]:value}});
  }} saveText={saveText} retry={retry} busy={busy} pause={pause} stationHelp={()=>{setSim('none');setDefer(false);setStationReturn('details');setScreen('station');}} />;
  if(screen==='depth'&&draft){
    const obs=draft.observations[draft.cursor];
    const prior=draft.observations.slice(0,draft.cursor).findLast(o=>o.recorded);
    return <Frame key={`${draft.id}-${draft.cursor}`} compact>
      <Text style={s.meta}>{draft.station.lake} · {draft.station.name}{draft.source==='paper'?' · From paper':''}</Text>
      <View style={s.depthPanel}>
        <Text accessibilityRole="header" style={s.depth}>{obs.depth||'—'} m</Text>
        <Text style={s.meta}>Depth {draft.cursor+1} of {draft.observations.length}{prior?` · Last saved: ${prior.depth} m`:''}</Text>
      </View>
      <View style={s.detailField}>
        <Text style={s.label}>Temperature (°C)</Text>
        <TextInput accessibilityLabel="Temperature in degrees Celsius" keyboardType={numberKeyboard} style={[s.input, s.readingInput]} value={obs.temperature} maxLength={32} editable={!busy} onChangeText={v=>typeReading('temperature',v)} />
      </View>
      <View style={s.detailField}>
        <Text style={s.label}>Dissolved oxygen (mg/L)</Text>
        <TextInput accessibilityLabel="Dissolved oxygen in milligrams per litre" keyboardType={numberKeyboard} style={[s.input, s.readingInput]} value={obs.oxygen} maxLength={32} editable={!busy} onChangeText={v=>typeReading('oxygen',v)} />
      </View>
      {save !== 'saved' && report}
      {!!warning&&<Text accessibilityLiveRegion="polite" style={s.warning}>{warning}</Text>}
      <Button title={draft.cursor+1===draft.observations.length?'Save & review':'Save & next depth'} icon="→" action={advanceReading} disabled={busy} />
      <Button title="Pause visit" action={pause} icon="Ⅱ" secondary disabled={busy} />
      <Button title={toolsOpen?'Hide reading tools':'Reading tools'} icon={toolsOpen?'▴':'▾'} action={()=>setToolsOpen(t=>!t)} secondary disabled={busy} />
      {toolsOpen&&<View style={s.card}>
        <Button title="Saved depths & corrections" action={()=>setScreen('lookup')} secondary disabled={busy} />
        <Text style={s.label}>Actual depth (m)</Text>
        <TextInput accessibilityLabel="Actual depth in metres" keyboardType={numberKeyboard} style={s.input} value={obs.depth} maxLength={32} editable={!busy} onChangeText={v=>typeReading('depth',v)} />
        <Button title="Mark depth not measured" secondary disabled={busy} action={()=>{
          const v=current.current;if(!v)return;
          const entries=v.observations.map((o,i)=>i===v.cursor?{...o,temperature:'',oxygen:''}:o);
          const next=recordObservation({...v,observations:entries});
          if(next)void change(next,()=>{setToolsOpen(false);setScreen(next.lastScreen);});
        }} />
        <Button title="Add repeat after this depth" secondary disabled={busy||draft.observations.length>=300} action={()=>{
          const v=current.current;if(!v)return;
          const saved=recordObservation(v);if(!saved){setWarning('Correct the current depth before adding a repeat.');return;}
          const entries=[...saved.observations];entries.splice(v.cursor+1,0,{depth:obs.depth,temperature:'',oxygen:'',recorded:false});
          nav({observations:entries,cursor:v.cursor+1,lastScreen:'depth'},'depth');
        }} />
        <Button title="Review visit now" secondary disabled={busy} action={()=>nav({lastScreen:'review'},'review')} />
      </View>}
    </Frame>;
  }
  if(screen==='lookup'&&draft)return <Frame>
    {renderHeading('Recorded depths')}
    {draft.observations.map((o,i)=><Button key={i} title={`${o.depth||'Unspecified'} m · ${o.recorded?'Recorded':'Not saved'} · Edit reading ${i+1}`} secondary disabled={busy}
      action={()=>nav({cursor:i,lastScreen:'depth'},'depth')} />)}
    <Button title="Back to current reading" secondary disabled={busy} action={()=>setScreen('depth')} />
  </Frame>;
  if(screen==='review'&&draft){
    const pending=draft.observations.filter(o=>!o.recorded).length;
    const hasReading=draft.observations.some(o=>o.recorded&&(o.temperature!==''||o.oxygen!==''));
    return <Frame>{renderHeading('Review visit')}{report}
      <Text style={s.body}>{draft.observations.length-pending} recorded depths · {pending} unfinished</Text>
      {draft.observations.some(o=>o.recorded&&(!o.temperature||!o.oxygen))&&<Text style={s.body}>Some measurements were left blank. Missing is not zero.</Text>}
      {draft.source==='paper'&&history.some(v=>v.station.id===draft.station.id&&!!v.details.date&&v.details.date===draft.details.date)&&
        <Text style={s.warning}>A saved visit has this station and date. Check for overlap before saving.</Text>}
      <Button title="Review or correct readings" secondary disabled={busy} action={()=>setScreen('lookup')} />
      <Button title="Edit visit details" secondary disabled={busy} action={()=>nav({lastScreen:'details',section:0},'details')} />
      <Button title="Save visit" disabled={busy||pending>0||!hasReading} action={()=>saveFinished(false)} />
      <Button title="Finish partial" secondary disabled={busy||!hasReading} action={()=>{setWarning('');setPartialReason('');setScreen('partial');}} />
      <Button title="Pause visit" secondary disabled={busy} action={pause} />
      {!!warning && <Text style={s.warning}>{warning}</Text>}
    </Frame>;
  }
  if(screen==='partial'&&draft)return <Frame>
    {renderHeading('Finish partial')}
    <Text style={s.body}>Keep the readings you took. Unrecorded measurements stay blank.</Text>
    <Text style={s.label}>Short reason</Text>
    <TextInput accessibilityLabel="Reason for finishing partial" style={s.input} maxLength={120} value={partialReason} onChangeText={setPartialReason} editable={!busy} />
    {!!warning&&<Text accessibilityLiveRegion="polite" style={s.warning}>{warning}</Text>}
    <Button title="Save partial on this phone" action={()=>saveFinished(true)} disabled={busy||!partialReason.trim()} />
    <Button title="Pause instead" action={pause} secondary disabled={busy} />
    <Button title="Back to review" action={()=>setScreen('review')} secondary disabled={busy} />
  </Frame>;
  return <Frame><Button title="Return home" action={()=>setScreen('home')} /></Frame>;
}

function Bootstrap() {
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<{ db: SQLiteDatabase; local: LocalVisits; initials: string; demoSheet: string | null; pack: StationPack | null; setups: StationPack[]; packError: boolean } | 'failed' | null>(null);
  useEffect(() => {
    let active = true;
    let db: SQLiteDatabase | undefined;
    void (async () => {
      try {
        db = await openDatabaseAsync('wlcf-m1-demo.db');
        await migrate(db);
        const local = await loadLocalVisits(db);
        let pack: StationPack | null = null;
        let packError = false;
        let setups: StationPack[] = [];
        try { setups = await loadLakeSetups(db); } catch { packError = true; }
        try { pack = await loadStationPack(db); } catch { packError = true; }
        const initials = await loadVolunteerInitials(db);
        const demoSheet = await loadDemoSheet(db);
        if (active) setData({ db, local, initials, demoSheet, pack, setups, packError });
        else await db.closeAsync();
      } catch {
        if (db) await db.closeAsync().catch(() => {});
        if (active) setData('failed');
      }
    })();
    return () => { active = false; };
  }, [attempt]);

  if (data === 'failed') return <Frame>
    <Text accessibilityRole="header" style={s.title}>Could not open the demo</Text>
    <Text style={s.body}>Your saved data was not reset. Retry opening local storage.</Text>
    <Button title="Retry opening" action={() => { setData(null); setAttempt(n => n + 1); }} />
  </Frame>;
  if (!data) return <Frame><BrandHeader logo={organizationExample.branding.logo.base64} name="Whistler Lakes Conservation Foundation" loading />
    <ActivityIndicator color={TEAL} /><Text style={s.body}>Opening local storage…</Text></Frame>;
  return <Demo db={data.db} local={data.local} initialInitials={data.initials} initialDemoSheet={data.demoSheet} initialPack={data.pack} initialSetups={data.setups} packError={data.packError} />;
}

export default function App() {
  return <SafeAreaProvider><Bootstrap /></SafeAreaProvider>;
}

const s = StyleSheet.create({
  brandHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#103d3c', borderRadius: 20, padding: 16 },
  logoTile: { width: 70, height: 70, borderRadius: 15, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center' },
  logo: { width: 60, height: 60 },
  brandCopy: { flex: 1 },
  brandTitle: { fontSize: 28, fontWeight: '800', color: '#fff' },
  brandName: { fontSize: 15, lineHeight: 20, color: '#dcf2ed', marginTop: 3 },
  resumeCard: { backgroundColor: '#e6f2ed', borderColor: '#a2c7b8' },
  chartLayout: { flexDirection: 'row' },
  chartColumn: { flex: 1 },
  chartTick: { position: 'absolute', color: INK, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'], includeFontPadding: false },
  depthTick: { left: 0, right: 7, textAlign: 'right' },
  measurementTick: { top: 5, width: '28%', textAlign: 'center' },
  chartTickMark: { position: 'absolute', bottom: 0, width: 1, height: 5, backgroundColor: '#42747b' },
  chartXAxis: { textAlign: 'center' },
  chart: { height: 180, borderLeftWidth: 1, borderBottomWidth: 1, borderColor: '#42747b' },
  gridLine: { position: 'absolute', width: '100%', height: 1, backgroundColor: '#a4c0b7' },
  dot: { width: 10, height: 10, marginLeft: -5, marginTop: -5, position: 'absolute', borderRadius: 8, backgroundColor: TEAL },
  ring: { width: 16, height: 16, marginLeft: -8, marginTop: -8, borderWidth: 2, borderColor: TEAL, backgroundColor: '#fff' },
  safe: { flex: 1, backgroundColor: '#f4f8fa' }, fill: { flex: 1 },
  layout: { paddingHorizontal: 20, paddingVertical: 16, gap: 14, alignSelf: 'center', width: '100%', maxWidth: 580 },
  compact: { gap: 11 },
  meta: { fontSize: 15, lineHeight: 21, color: '#395762' },
  depthPanel: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, backgroundColor: '#e6f2ed', alignItems: 'center' },
  readingInput: { backgroundColor: '#fff', minHeight: 58, fontSize: 26 },
  title: { fontSize: 34, fontWeight: '800', color: INK },
  lead: { fontSize: 23, fontWeight: '800', color: INK },
  depth: { fontSize: 52, fontWeight: '800', color: INK },
  body: { fontSize: 18, lineHeight: 26, color: INK },
  label: { fontSize: 18, fontWeight: '700', color: INK },
  card: { backgroundColor: '#fff', borderRadius: 14, borderColor: '#afc3ca', borderWidth: 1, padding: 15, gap: 12 },
  detailField: { gap: 7 },
  choiceSelected: { borderWidth: 3 },
  input: { minHeight: 54, borderWidth: 2, borderColor: '#4c6f79', borderRadius: 9, paddingHorizontal: 12, paddingVertical: 8, color: INK, fontSize: 22 },
  configInput: { maxHeight: 144 },
  button: { minHeight: 52, backgroundColor: TEAL, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10 },
  secondary: { backgroundColor: '#e5f1f1', borderColor: '#42747b', borderWidth: 1 },
  dim: { opacity: 0.58 },
  buttonText: { fontSize: 18, fontWeight: '800', color: '#fff', textAlign: 'center' },
  secondaryText: { color: INK },
  iconButton: { flexDirection: 'row', justifyContent: 'flex-start', gap: 12, paddingHorizontal: 16 },
  iconButtonText: { flex: 1, textAlign: 'left' },
  buttonIcon: { fontSize: 22, fontWeight: '700', color: '#fff', width: 30, textAlign: 'center' },
  status: { fontSize: 17, fontWeight: '700', color: '#24574b' },
  warning: { fontSize: 17, fontWeight: '700', color: '#872c16' },
  data: { fontSize: 17, color: INK },
});
