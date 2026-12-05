import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState, BackHandler, Image, Keyboard, KeyboardAvoidingView, Linking, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { requireOptionalNativeModule } from 'expo';
import { authorizationDiagnostic, demoSheetConfigId, sandboxFileId } from './src/google-sandbox-input';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { VisitHistoryList, VisitProfileUI } from './src/VisitHistoryUI';
import { VisitDetailsUI, VisitStepIndicator } from './src/VisitDetailsUI';
import { loadLocalVisits, persistVisit, queueSavedLakeVisits, removeDraft, loadDelivery, pinDelivery, confirmDelivery, type Delivery, type LocalVisits } from './src/visit-storage';
import { disableRoute, loadRoutes, loadSyncItems, retryPinned, saveRoute, writeSyncState } from './src/sync-storage';
import { googleDelivery, isActor, makeSyncRunner, prepareSubmission, scopeFor, sheetsProvider, syncLabel,
  type Destination, type Submission, type SyncItem, type VisitProvider } from './src/visit-sync';
import { bundledStation, finishVisit, newVisit, newVisitId, recordObservation, sortedHistory, observationState, summarizeObservations, samplingTimeStatus, skipObservation, skipRemainingDeeper, skipReasonLabel, type SkipReason, type Observation, type StationSnapshot, type Visit } from './src/visits';
import { googleResult, makeDemoPayload, parseSamples, samplesForLake, sheetStatus, type RemoteProfile } from './src/demo-exchange';
import { destinationFor, lakeConsent, lakeWorkbook } from './src/lake-workbook';
import { OpenLakeFile } from './src/OpenLakeFile';
import { StationPackSettings } from './src/StationPackSettings';
import { loadLakeSetups, loadStationPack } from './src/station-pack-storage';
import { stationPackKey, type StationPack } from './src/station-pack';
import { loadDemoSheet, loadVolunteerInitials, migrate, saveDemoSheet, saveVolunteerInitials } from './src/storage';
import { deviceLocation, type DeviceResult } from './src/device-location';
import { distanceMetres, fixQuality, simulateFix } from './src/location-model';
import organizationExample from './design/fixtures/test-wlcf-organization-pack.json';
import { detailGroups, type DetailField } from './src/visit-details';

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

function BackLink({action, label = 'Back', danger = false}: {action: () => void; label?: string; danger?: boolean}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={action} style={s.back}>
    <Text style={[s.linkText,danger&&s.dangerText]}>{danger ? label : `‹  ${label}`}</Text>
  </Pressable>;
}

function MenuRow({title, subtitle, icon, action, selected = false, disabled = false}: {
  title: string; subtitle?: string; icon?: string; action: () => void; selected?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title} accessibilityState={{selected,disabled}} disabled={disabled}
    onPress={action} style={({pressed}) => [s.menuRow, selected && s.choiceSelected, (pressed||disabled) && s.dim]}>
    {icon&&<Text importantForAccessibility="no" style={s.linkText}>{icon}</Text>}
    <View style={s.menuCopy}><Text style={s.label}>{title}</Text>
      {!!subtitle && <Text style={s.meta}>{subtitle}</Text>}</View>
    <Text importantForAccessibility="no" style={s.linkText}>{selected ? '✓' : '›'}</Text>
  </Pressable>;
}

function Frame({ children, compact = false, back, footer }: React.PropsWithChildren<{ compact?: boolean; back?: () => void; footer?: React.ReactNode }>) {
  return <SafeAreaView style={s.safe}>
    <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.layout, compact && s.compact]}>
        {back && <BackLink action={back} />}
        {children}
      </ScrollView>
      {footer && <View style={s.footer}>{footer}</View>}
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
  const [expanded,setExpanded] = useState(false);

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
    setSettingsError(false);setExpanded(false);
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
  return <Frame back={back}>
    <Text accessibilityRole="header" style={s.title}>Test GPS</Text>
    <Text style={s.body}>Try outdoors on shore. Your location is not saved or sent.</Text>
    <View style={s.card}>
      {fix && <Text style={s.lead}>{fix.accuracy === null ? 'Accuracy unknown' : `±${fix.accuracy.toFixed(1)} m accuracy`}</Text>}
      <Text accessibilityLiveRegion="polite" style={s.body}>{message}</Text>
      {fix && <MenuRow title={expanded?'Hide fix details':'Show fix details'} action={()=>setExpanded(v=>!v)} />}
      {fix && expanded && <>
        <Text style={s.data}>Permission: {fix.precision}</Text>
        <Text style={s.data}>Latitude: {fix.latitude}</Text>
        <Text style={s.data}>Longitude: {fix.longitude}</Text>
        <Text style={s.data}>Fix age: {Math.max(0, Math.floor((Date.now() - fix.timestamp) / 1000))} s when displayed</Text>
        <Text style={s.data}>Fix time: {new Date(fix.timestamp).toISOString()}</Text>
      </>}
    </View>
    {busy ? <Button title="Cancel check" action={() => pending.current?.abort()} secondary />
      : <Button title={result ? 'Retry location' : 'Check device GPS'} action={() => void check()} />}
    {result?.state === 'denied' && !result.canAskAgain &&
      <Button title="Open phone settings" action={() => void Linking.openSettings().catch(() => setSettingsError(true))} secondary />}
    {settingsError && <Text style={s.warning}>Open the phone Settings app to change location permission.</Text>}
  </Frame>;
}

const googleSandbox = Platform.OS === 'android'
  ? requireOptionalNativeModule<{ check(id: string): Promise<string>; checkAuthorization(): Promise<string>; connectDemo(id: string): Promise<string>; writeDemo(id: string, actor: string, visit: string, payload: string): Promise<string>; readDemo(id: string): Promise<string>; connectSync(id: string): Promise<string>; connectLake(id: string, actor: string): Promise<string>; readLake(id: string): Promise<string>; writeSync(id: string, actor: string, visit: string, payload: string, fieldForm: boolean): Promise<string>; isSyncOnline(): Promise<boolean> }>('WlcfGoogleSandbox')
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

function GoogleSandbox({ back, demoSheet, setDemoSheet, setups, openDemo }: {
  back: () => void; demoSheet: string | null; setDemoSheet: (id: string | null) => Promise<void>; setups: StationPack[]; openDemo: boolean;
}) {
  const [demoOpen,setDemoOpen]=useState(openDemo);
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
      setResult(id ? (mode === 'lake' ? googleResult(await module.connectLake(id,'')).status.replace(/^connected$/,'confirmed') : await module.check(id)) : await module.checkAuthorization());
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

  return <Frame back={()=>{ if(!busy)back(); }}>
    <Text accessibilityRole="header" style={s.title}>Google diagnostics</Text>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.lead}>Google sign-in</Text>
      <Text style={s.body}>Choose your Google account. No Sheet needed.</Text>
      <Button title="Verify Google authorization" action={() => void connect('account')} disabled={busy || !module} />
      {mode === 'account' && feedback}
      {!module && <Text style={s.meta}>Google testing is unavailable on this device.</Text>}
    </View>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.lead}>Lake Sheet access</Text>
      <Text style={s.body}>{setups.length?'Check access without reading or writing cells.':'Import a lake setup to see its Sheet here.'}</Text>
      {setups.map(p => p.schemaVersion === 3 && <View key={stationPackKey(p)}>
        <MenuRow title={p.lake.name} subtitle="Check Sheet access" disabled={busy || !module}
          action={() => void connect('lake', {id:p.demoSheet, key:stationPackKey(p)})} />
        {mode === 'lake' && checkedLake === stationPackKey(p) && feedback}
      </View>)}
    </View>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.lead}>Demo Sheet setup</Text>
      <Text style={s.body}>Use a private test Sheet, never a live workbook. A check doesn’t send data.</Text>
      {!demoOpen && <MenuRow title={demoSheet?'Manage saved demo Sheet':'Set up demo Sheet'} action={()=>setDemoOpen(true)} />}
      {demoOpen && <>
        <Text style={s.label}>Sheet link, file ID, or test JSON</Text>
        {demoSheet && <Text style={s.status}>Demo Sheet saved on this phone</Text>}
        <TextInput accessibilityLabel="Sandbox Sheet link, ID, or test JSON" value={link} maxLength={2048} multiline
          autoCapitalize="none" autoCorrect={false} editable={!busy} style={[s.input, s.configInput]}
          onChangeText={text => { setLink(text); if (mode === 'sheet') setResult(''); }} />
        {link.trim() && <Button title="Save demo Sheet on this phone" action={() => void saveConfig()} disabled={busy} />}
        <Button title="Check sandbox Sheet access" secondary action={() => void connect('sheet')} disabled={busy || !module || (!link.trim() && !demoSheet)} />
        {mode === 'sheet' && feedback}
        {demoSheet && <Button title="Forget saved demo Sheet" secondary action={() => void saveConfig(true)} disabled={busy} />}
      </>}
    </View>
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
  return <Frame back={()=>{if(!busy)back();}}>
    <Text accessibilityRole="header" style={s.title}>Volunteer initials</Text>
    <Text style={s.body}>New visits use these initials. Existing visits stay unchanged. Use made-up initials for testing.</Text>
    <Text style={s.label}>Volunteer initials</Text>
    <TextInput accessibilityLabel="Volunteer initials" value={value} maxLength={24} autoCapitalize="characters"
      autoCorrect={false} editable={!busy} onChangeText={setValue} style={s.input} />
    {failed && <Text accessibilityLiveRegion="polite" style={s.warning}>Could not save initials. Use up to 24 characters and try again.</Text>}
    <Button title="Save initials" action={() => void commit()} disabled={busy} />
  </Frame>;
}

type Screen = 'home' | 'lake' | 'history' | 'details' | 'depth' | 'review' | 'partial' | 'saved' | 'profile' | 'lookup' | 'station' | 'settings' | 'diagnostics' | 'gps' | 'google' | 'setup' | 'packs' | 'discard' | 'sync';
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
  const [googleReturn,setGoogleReturn] = useState<'diagnostics'|'profile'|'lake'>('diagnostics');
  const [partialReason,setPartialReason] = useState('');
  const [reasonChoice,setReasonChoice] = useState('');
  const [acceptUnknown,setAcceptUnknown] = useState(false);
  const [discardReturn,setDiscardReturn] = useState<Screen>('home');
  const [lookupReturn,setLookupReturn] = useState<'depth'|'review'>('depth');
  const correction = useRef<{ cursor: number; returnTo: 'depth'|'review' } | null>(null);
  const [defer,setDefer] = useState(false);
  const [stationExtras,setStationExtras] = useState(false);
  const [skipOpen,setSkipOpen] = useState(false);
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
  const [routes,setRoutes] = useState<Destination[]>([]);
  const [syncItems,setSyncItems] = useState<SyncItem[]>([]);
  const [syncError,setSyncError] = useState('');
  const [syncNotice,setSyncNotice] = useState('');
  const [syncBusy,setSyncBusy] = useState(false);
  const [syncLake,setSyncLake] = useState('');
  const [syncScope,setSyncScope] = useState('');
  const [syncYear,setSyncYear] = useState(() => String(new Date().getFullYear()));
  const [syncTarget,setSyncTarget] = useState('');
  const [syncReturn,setSyncReturn] = useState<'home'|'settings'|'saved'|'profile'>('settings');
  const syncSetup = useRef(false);
  const [routeReady,setRouteReady] = useState(false);
  const syncMap = new Map(syncItems.map(row=>[row.id,row]));
  const syncModule = googleSandbox && typeof googleSandbox.writeSync === 'function' ? googleSandbox : null;
  const syncRunner = useMemo(() => {
    const providers = new Map<string, VisitProvider>();
    if (syncModule) providers.set(sheetsProvider,{send:async item=>googleDelivery(
      await syncModule.writeSync(item.route.target,item.route.actor,item.id,item.payload,item.route.scope!==scopeFor(bundledStation)))});
    return makeSyncRunner({
      list:()=>loadSyncItems(db), update:async row=>{
        await writeSyncState(db,row);
        setSyncItems(prev=>prev.some(x=>x.id===row.id)?prev.map(x=>x.id===row.id?row:x):[...prev,row]);
      },
    }, providers, ()=>AppState.currentState === 'active' && !syncSetup.current,
    async ()=>!!syncModule && await syncModule.isSyncOnline().catch(()=>false));
  },[db,syncModule]);
  useEffect(() => {
    let mounted = true;
    void Promise.all([loadRoutes(db),loadSyncItems(db)]).then(([configured,items])=>{
      if (!mounted) return;
      setRoutes(configured);setSyncItems(items);setRouteReady(true);
    }).catch(()=>{if(mounted)setSyncError('Could not load sync settings. Visits still save on this phone.');});
    return ()=>{mounted=false;};
  },[db]);
  const waiting = syncItems.some(row=>row.state==='waiting');
  useEffect(() => {
    if (!syncModule || !waiting) return;
    const tick = () => {void syncRunner().catch(()=>setSyncError('Could not update the sync queue. Your visits are still saved.'));};
    tick();
    const change = AppState.addEventListener('change', state => { if (state==='active') tick(); });
    const timer = setInterval(tick, 10000);
    return ()=>{clearInterval(timer);change.remove();};
  },[syncModule,waiting,syncRunner]);

  function openSync(from: typeof syncReturn) { setSyncNotice(''); setSyncReturn(from); setScreen('sync'); }
  async function handleSync(action:()=>Promise<void>) {
    if (syncSetup.current || manuallySyncing.current) return;
    syncSetup.current = true;setSyncBusy(true);setSyncError('');
    try { await action(); }
    catch { setSyncError('Could not update sync settings. Your visits are still saved.'); }
    finally { syncSetup.current=false;setSyncBusy(false); }
  }
  async function configureSync() {
    const target = sandboxFileId(syncTarget);
    if (!syncModule || !target || !syncScope || !/^(19|20|21)[0-9]{2}$/.test(syncYear)) {
      setSyncError('Choose a station, enter the sampling year and paste a native Google Sheet link.');return;
    }
    const station = stations.find(x=>scopeFor(x)===syncScope);
    if (!station) return;
    await handleSync(async ()=>{
      const r = googleResult(await syncModule.connectSync(target));
      if (r.status !== 'connected' || !isActor(r.actor)) {
        setSyncError(sheetStatus[r.status] ?? 'Google could not confirm access to that Sheet.');return;
      }
      const route={provider:sheetsProvider,scope:syncScope,season:syncYear,target,actor:r.actor};
      await saveRoute(db,route);
      setRoutes(await loadRoutes(db));setSyncTarget('');
    });
  }
  async function refreshQueuedLakeVisits(pack: Extract<StationPack,{schemaVersion:3}>, actor?: string) {
    const queued = await queueSavedLakeVisits(db,pack,actor);
    setRoutes(await loadRoutes(db));
    const items = await loadSyncItems(db);
    // The runner can finish a send while we reload the queue. Add new rows without
    // replacing newer delivery states already shown on screen.
    setSyncItems(prev => {
      const known = new Set(prev.map(row => row.id));
      return [...prev, ...items.filter(row => !known.has(row.id))];
    });
    // The status above Sync now follows the outbox. Only report a separate
    // message for a backfill that did not add anything.
    setSyncNotice(queued ? '' : 'No eligible saved visits to queue.');
  }
  async function enableLakeSync(pack: Extract<StationPack,{schemaVersion:3}>) {
    if (!syncModule) return;
    setSyncNotice('');
    await handleSync(async () => {
      const target = lakeWorkbook(pack)!;
      const r = googleResult(await syncModule.connectLake(target, ''));
      if (r.status !== 'connected' || !isActor(r.actor)) {
        setSyncError(sheetStatus[r.status] ?? authorizationDiagnostic(r.status) ?? 'Google could not verify edit access.'); return;
      }
      await refreshQueuedLakeVisits(pack,r.actor);
    });
  }
  async function reconnectSync(item: SyncItem) {
    if (!syncModule) return;
    let verified = false;
    await handleSync(async ()=>{
      const r=googleResult(await syncModule.connectLake(item.route.target,item.route.actor));
      if (r.status!=='connected' || r.actor!==item.route.actor) {
        setSyncError(r.status==='connected' ? 'Choose the original Google account. The visit was not moved.'
          : sheetStatus[r.status] ?? 'Google could not reconnect to the original Sheet.');return;
      }
      await retryPinned(db,item.route);setSyncItems(await loadSyncItems(db));verified=true;
    });
    if (verified) await syncNow();
  }
  const manuallySyncing=useRef(false);
  async function syncNow() {
    if (!syncModule || manuallySyncing.current || syncSetup.current) return;
    manuallySyncing.current=true;setSyncBusy(true);setSyncError('');
    try {
      if (!await syncModule.isSyncOnline()) setSyncError('No internet connection. Waiting visits are still saved.');
      else await syncRunner(true);
    } catch { setSyncError('Could not sync. Your visits are still saved.'); }
    finally { manuallySyncing.current=false;setSyncBusy(false); }
  }

  const lakeSetup = setups.find(p => stationPackKey(p) === lake);
  const lakeName = lakeSetup?.schemaVersion === 3 ? lakeSetup.lake.name : lake.slice('legacy:'.length);

  function setCurrent(v: Visit | null) { current.current=v;setDraft(v); }
  function persist(v: Visit, submission?: Submission) {
    const revision = ++writes.current;setSave('saving');
    const task = queue.current.then(async () => {
      try { await persistVisit(db,v,submission);if (revision===writes.current)setSave('saved');return true; }
      catch { if (revision===writes.current)setSave('failed');return false; }
    });
    queue.current = task; return task;
  }
  async function change(next: Visit, success?: () => void, submission?: Submission) {
    if (transition.current) return;
    transition.current=true; setBusy(true);
    try {
      if (await persist(next,submission)) { setCurrent(next);setWarning('');success?.(); }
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
    setAcceptUnknown(false);correction.current=null;setMode(next);setLake('');setSampleFeedback('');setScreen('lake');
  }
  function makeVisit(station: StationSnapshot) {
    if (!station || current.current || mode === 'history') return;
    void change(newVisit(newVisitId(), station, mode, initials, new Date()), () => setScreen('details'));
  }
  function syncRoute(v: Visit) {
    return syncModule ? destinationFor(v.station,v.details.date,setups,routes) : undefined;
  }
  function saveFinished(partial: boolean) {
    const v = current.current;
    if (!v) return;
    const next = finishVisit(v,partial?'partial':'complete',new Date(),partial?(reasonChoice==='Other'?partialReason:reasonChoice):undefined,acceptUnknown);
    if (!next) { setWarning('Check the sampling date and time and record at least one measurement before saving.'); return; }
    const submission = prepareSubmission(next,syncRoute(next));
    void change(next, () => {
      if (submission) setSyncItems(items=>[...items,{...submission,state:'waiting',attempts:0,retryAt:0}]);
      setHistory(h=>[...h,next]);setProfile({v:next,remote:false});setCurrent(null);correction.current=null;setScreen('saved');
      if (submission) void syncRunner().catch(()=>setSyncError('Could not start sync. Your visit is still saved.'));
    },submission);
  }
  function typeReading(key: 'depth'|'temperature'|'oxygen', value: string) {
    const v=current.current; if(!v)return;
    patch({observations:v.observations.map((o,i)=>{if(i!==v.cursor)return o;const {skipReason:_skip,...input}=o;return {...input,[key]:value,recorded:false};})});
  }
  function applyReading(next: Visit) {
    const edit = correction.current;
    Keyboard.dismiss();
    const destination = edit?.returnTo ?? next.lastScreen;
    const target = edit ? {...next,cursor:edit.cursor,lastScreen:destination} : next;
    void change(target, () => { correction.current=null;setToolsOpen(false);setSkipOpen(false);setScreen(destination); });
  }
  function advanceReading() {
    const v=current.current; if(!v)return;
    const next = recordObservation(v,!correction.current);
    if (!next) { setWarning('Enter at least one valid measurement, or choose Skip this depth.');return; }
    applyReading(next);
  }
  function skipCurrent(reason: SkipReason) {
    const v=current.current; if(!v)return;
    const next=skipObservation(v,reason,!correction.current);
    if (!next) {setWarning('Clear any entered measurements and check the depth before skipping.');return;}
    applyReading(next);
  }
  function openLookup(from: 'depth'|'review') { setLookupReturn(from);setScreen('lookup'); }
  function discardPreview(from: Screen) {setDiscardReturn(from);setWarning('');setScreen('discard');}
  async function discardDraft() {
    const v=current.current;
    if(!v || transition.current)return;
    transition.current=true;setBusy(true);setWarning('');
    try {
      await queue.current;
      await removeDraft(db,v.id);
      correction.current=null;setCurrent(null);setToolsOpen(false);setSave('idle');setScreen('home');
    } catch {
      setWarning('Could not discard the draft. It is still on this phone. Try again or keep editing.');
    } finally { transition.current=false;setBusy(false); }
  }
  async function deferVisit() {
    const v=current.current; if(transition.current)return;
    if(v){
      const defaults=newVisit(v.id,v.station,v.source,initials,new Date(v.created)).details;
      const edited=Object.entries(v.details).some(([key,value])=>!!value?.trim() && defaults[key as keyof typeof defaults]!==value);
      if(edited||v.location!=='none'||v.observations.some((o,i)=>o.recorded||o.temperature||o.oxygen||o.depth!==String(v.station.depths[i]))){
        setWarning('This visit has input. Pause to keep it, or discard it explicitly from Home.');return;
      }
    }
    transition.current=true;setBusy(true);
    try { if(v){await queue.current;await removeDraft(db,v.id);setCurrent(null);}setSave('idle');setScreen('home'); }
    catch {setWarning('Could not defer. The draft was kept.');}
    finally {transition.current=false;setBusy(false);}
  }
  async function getSamples(setup?: StationPack) {
    const target = setup?.schemaVersion === 3 ? lakeWorkbook(setup) : demoSheet;
    if(!target || !googleSandbox || sampleGate.current)return;
    sampleGate.current=true;setSampleBusy(true);setSampleFeedback('');
    try {
      const r=googleResult(await (setup?.schemaVersion === 3 ? googleSandbox.readLake(target) : googleSandbox.readDemo(target)));
      if(r.status==='loaded'){
        const parsed=parseSamples(r.samples);
        const visible = setup?.schemaVersion === 3 ? samplesForLake(parsed, setup.lake.name, stationPackKey(setup), setup.organization.displayName) : parsed;
        if(setup?.schemaVersion === 3) setLakeSamples(prev=>({...prev,[stationPackKey(setup)]:visible}));
        else setSamples(visible);
        setSampleFeedback(visible.length ? `${visible.length} Sheet visits loaded${r.limited?' (recent eligible tabs only)':''}.` : 'No matching visits were found in this Sheet.');
      } else setSampleFeedback(sheetStatus[r.status]??authorizationDiagnostic(r.status)??'Could not load samples.');
    } catch {setSampleFeedback('Could not load samples. Local visits are unchanged.');}
    finally {sampleGate.current=false;setSampleBusy(false);}
  }
  function openGoogle(origin: 'diagnostics'|'profile'|'lake') { setGoogleReturn(origin);setScreen('google'); }
  const safeReturn = () => {
    if(busy || sampleBusy)return;
    if(screen==='discard'){setWarning('');setScreen(discardReturn);return;}
    if(screen==='lookup'){setScreen(lookupReturn);return;}
    if(screen==='partial'){setScreen('review');return;}
    if(screen==='review' && draft){nav({lastScreen:'depth'},'depth');return;}
    if(screen==='depth' && draft && !correction.current){nav({lastScreen:'details',section:1},'details');return;}
    if(screen==='details' && draft?.section){nav({section:0},'details');return;}
    if(['details','depth'].includes(screen)){pause();return;}
    if(screen==='station'){setScreen('details');return;}
    if(screen==='gps'){setScreen('diagnostics');return;}
    if(screen==='google'){setScreen(googleReturn);return;}
    if(screen==='sync'){if(!syncBusy)setScreen(syncReturn);return;}
    if(screen==='profile'){if(profile){setLake(visitLakeKey(profile.v.station));setMode('history');}setScreen('history');return;}
    if(screen==='history'){setSampleFeedback('');setScreen('lake');return;}
    if(['diagnostics','setup','packs'].includes(screen)){setScreen('settings');return;}
    setScreen('home');
  };
  useEffect(() => {
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{
      if(screen==='home')return false;
      // The Google and pack screens control their own boundaries around in-flight work.
      if(screen==='google'||screen==='packs')return true;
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

  const packSettings = {db, activePack, setups, onChanged: (pack: StationPack) => {
    setActivePack(pack);setPackWarning(false);
    if(pack.schemaVersion === 3){
      const key = stationPackKey(pack);
      setSetups(prev=>[...prev.filter(p=>stationPackKey(p)!==key),pack].sort((a,b)=>stationPackKey(a).localeCompare(stationPackKey(b))));
      setLakeSamples(prev=>({...prev,[key]:[]}));
    }
  }};
  return <>{renderScreen()}<OpenLakeFile {...packSettings} /></>;

  function renderScreen() {
    if(screen==='discard'&&draft)return <Frame back={safeReturn}>
      {renderHeading('Discard unfinished visit?')}
      <Text style={s.body}>This permanently removes this draft and its readings from this phone. Past visits won’t change.</Text>
      <Button title="Keep draft" action={safeReturn} disabled={busy} />
      <Button title="Discard draft" action={()=>void discardDraft()} secondary disabled={busy} />
      {!!warning && <Text accessibilityLiveRegion="polite" style={s.warning}>{warning}</Text>}
    </Frame>;

    function visitSyncStatus(v: Visit, from: 'profile'|'saved') {
      const row=syncMap.get(v.id);
      return <View style={s.card}>
        <Text accessibilityLiveRegion="polite" style={s.status}>{row?syncLabel[row.state]:'Saved on this phone · Not synced'}</Text>
        {!!row && row.state!=='delivered' && <Button title={row.state==='waiting'?'Sync now':'Visit sync'} secondary
          action={row.state==='waiting'?()=>void syncNow():()=>openSync(from)} disabled={syncBusy} />}
        {syncError && row?.state==='waiting' ? <Text accessibilityLiveRegion="polite" style={s.warning}>{syncError}</Text> : null}
      </View>;
    }

    if(screen==='sync') {
      const unresolved = syncItems.filter(x=>x.state!=='delivered');
      const deliveredCount = syncItems.length - unresolved.length;
      const selected = stations.find(st=>st.bundledDemo && scopeFor(st)===syncScope);
      const lakes = setups.filter((p): p is Extract<StationPack,{schemaVersion:3}> => p.schemaVersion === 3);
      const selectedLake = lakes.find(p=>stationPackKey(p)===syncLake);
      const consent = selectedLake && lakeConsent(selectedLake,routes);
      const connected = routes.find(r=>r.scope===syncScope && r.season===syncYear);
      const reconnects = unresolved.filter((x,i)=>x.state==='reconnect' && unresolved.findIndex(y=>
        y.state==='reconnect' && y.route.target===x.route.target && y.route.actor===x.route.actor)===i);
      return <Frame back={safeReturn}>
        <Text accessibilityRole="header" style={s.title}>Visit sync</Text>
        <Text style={s.body}>Finished visits sync when WLCF is open and online. Drafts stay on this phone.</Text>
        <Text accessibilityLiveRegion="polite" style={s.status}>{unresolved.length
          ? `${unresolved.length} not yet synced` : 'No visits waiting to sync'}{deliveredCount > 0
          ? ` · ${deliveredCount} visit${deliveredCount === 1 ? '' : 's'} synced` : ''}</Text>
        <Button title={syncBusy?'Working…':'Sync now'} disabled={syncBusy} action={()=>void syncNow()} />
        {reconnects.map(x=><Button key={x.id} title={`Reconnect Google · ${history.find(v=>v.id===x.id)?.station.lake ?? 'saved visit'}`}
          secondary disabled={syncBusy} action={()=>void reconnectSync(x)} />)}
        {unresolved.some(x=>x.state==='conflict') && <Text style={s.warning}>A Sheet needs review. The app won’t overwrite existing data.</Text>}
        {!!syncError && <Text accessibilityLiveRegion="polite" style={s.warning}>{syncError}</Text>}
        {!!syncNotice && <Text accessibilityLiveRegion="polite" style={s.meta}>{syncNotice}</Text>}
        <View style={s.card}>
          <Text accessibilityRole="header" style={s.lead}>Lake workbooks</Text>
          <Text style={s.body}>Lake setup chooses the same Sheet for history and sync. Enabling sync queues eligible saved visits and sends newly finished visits. Use a private test Sheet and made-up readings only. Importing a setup does not upload anything.</Text>
          {lakes.map(p=><MenuRow key={stationPackKey(p)} title={p.lake.name}
            subtitle={lakeConsent(p,routes)?'Auto-sync on':'Auto-sync off'} selected={syncLake===stationPackKey(p)}
            action={()=>{setSyncLake(stationPackKey(p));setSyncScope('');setSyncNotice('');}} disabled={syncBusy} />)}
          {selectedLake && (consent
            ? <><Button title="Queue saved visits" disabled={syncBusy} action={()=>{setSyncNotice('');void handleSync(()=>refreshQueuedLakeVisits(selectedLake));}} />
            <Button title="Turn off for future visits" secondary disabled={syncBusy} action={()=>void handleSync(async()=>{
              await disableRoute(db,consent);setRoutes(await loadRoutes(db));setSyncNotice('');
            })} /></>
            : <Button title="Enable lake sync" disabled={syncBusy || !routeReady} action={()=>void enableLakeSync(selectedLake)} />)}
          {!lakes.length && <Text style={s.meta}>Import a lake setup to connect its workbook.</Text>}
        </View>
        <View style={s.card}>
          <Text accessibilityRole="header" style={s.lead}>Standalone Demo Dock</Text>
          <Text style={s.body}>For this pilot use a private, dedicated Google Sheet and made-up data. Connecting it enables future finished visits for this station and year to send readings, details, initials and notes. Existing visits won’t be sent.</Text>
          {stations.filter(st=>st.bundledDemo).map(st=><MenuRow key={scopeFor(st)} title={st.lake} subtitle={st.name} selected={syncScope===scopeFor(st)}
            action={()=>{setSyncScope(scopeFor(st));setSyncTarget('');setSyncLake('');}} disabled={syncBusy} />)}
          {selected && <>
            <Text style={s.label}>Original sampling year</Text>
            <TextInput accessibilityLabel="Original sampling year" style={s.input} keyboardType="number-pad" maxLength={4}
              value={syncYear} onChangeText={setSyncYear} editable={!syncBusy} />
            {connected && <Text style={s.status}>Auto-sync on · Sheet ending {connected.target.slice(-6)}</Text>}
            <Text style={s.label}>Private intake Sheet link</Text>
            <TextInput accessibilityLabel="Private intake Sheet link" style={s.input} autoCapitalize="none" autoCorrect={false}
              value={syncTarget} onChangeText={setSyncTarget} editable={!syncBusy} />
            <Button title={connected?'Replace destination for future visits':'Connect and enable auto-sync'}
              disabled={syncBusy || !routeReady || !syncTarget.trim()} action={()=>void configureSync()} />
            {connected && <Button title="Turn off for future visits" secondary disabled={syncBusy} action={()=>void handleSync(async()=>{
              await disableRoute(db,connected);setRoutes(await loadRoutes(db));
            })} />}
            <Text style={s.meta}>Changes here never reroute visits already in the queue.</Text>
          </>}
        </View>
      </Frame>;
    }

    if(screen==='settings')return <Frame back={safeReturn}>
      <Text accessibilityRole="header" style={s.title}>Settings</Text>
      <MenuRow title="Lake data" subtitle="Manage lakes available offline" action={()=>setScreen('packs')} />
      <MenuRow title="Volunteer initials" subtitle={initials||'Not set'} action={()=>setScreen('setup')} />
      {syncModule && <MenuRow title="Visit sync" subtitle="Manage lake sync and queued visits" action={()=>openSync('settings')} />}
      <MenuRow title="Diagnostics" subtitle="Check GPS and Google access" action={()=>setScreen('diagnostics')} />
    </Frame>;
    if(screen==='packs')return <SafeAreaView style={s.safe}><StationPackSettings {...packSettings} onBack={()=>setScreen('settings')} /></SafeAreaView>;
    if(screen==='setup')return <AppSetup initial={initials} back={()=>setScreen('settings')} save={async value=>{await saveVolunteerInitials(db,value);setInitials(value);}} />;
    if(screen==='diagnostics')return <Frame back={safeReturn}>
      <Text accessibilityRole="header" style={s.title}>Diagnostics</Text>
      <Text style={s.body}>Optional checks on shore. You don’t need these to record a visit.</Text>
      <MenuRow title="Test GPS" subtitle="Check accuracy and permission" action={()=>setScreen('gps')} />
      <MenuRow title="Test Google connection" subtitle="Check sign-in and Sheet access" action={()=>openGoogle('diagnostics')} />
    </Frame>;
    if(screen==='gps')return <GpsCheck back={()=>setScreen('diagnostics')} />;
    if(screen==='google')return <GoogleSandbox openDemo={googleReturn!=='diagnostics'} back={()=>setScreen(googleReturn)} demoSheet={demoSheet} setups={setups} setDemoSheet={async id=>{
      await saveDemoSheet(db,id);setDemoSheet(id);setSamples([]);setSampleFeedback('');
    }} />;

    if(screen==='home'){
      const branding = activePack && activePack.schemaVersion !== 3 ? activePack : organizationExample;
      const brand=branding.branding?.logo;
      return <Frame>
        <BrandHeader logo={brand?.base64} name={branding.organization.displayName} />
        {packWarning && <Text style={s.warning}>Some imported lake data could not be loaded. The built-in demo is available; check Settings.</Text>}
        {draft && <View style={[s.card, s.resumeCard]}>
          <Text accessibilityRole="header" style={s.lead}>Visit in progress</Text>
          <Text style={s.meta}>{draft.station.lake} · {draft.details.date||'No date yet'}</Text>
          <Text style={s.meta}>{draft.lastScreen==='depth'?`Next: ${draft.observations[draft.cursor].depth||'unspecified'} m`:draft.lastScreen==='review'?'Ready to review':'Visit details'}{draft.source==='paper'?' · From paper':''}</Text>
          <Button title="Resume visit" icon="›" action={()=>setScreen(draft.lastScreen)} />
          <BackLink label="Discard unfinished visit" danger action={()=>discardPreview('home')} />
        </View>}
        {!draft && <Button title="New visit" icon="+" action={()=>begin('field')} />}
        <MenuRow title="Past visits" icon="◷" action={()=>begin('history')} />
        {!draft && <MenuRow title="Enter from paper" icon="▤" action={()=>begin('paper')} />}
        {syncModule && !!syncItems.some(row=>row.state!=='delivered') && <MenuRow title="Visit sync" subtitle="See visits waiting to sync" action={()=>openSync('home')} />}
        <MenuRow title="Settings & diagnostics" icon="≡" action={()=>setScreen('settings')} />
      </Frame>;
    }
    if(screen==='lake'){
      const sources = mode === 'history' ? [...samples.map(s=>s.visit.station), ...history.map(v=>v.station), ...stations] : stations;
      const lakes = Array.from(new Map(sources.map(st=>[visitLakeKey(st), st])).entries());
      const options=stations.filter(st=>visitLakeKey(st)===lake);
      return <Frame back={safeReturn}>
        <Text accessibilityRole="header" style={s.title}>Choose a lake</Text>
        <Text style={s.body}>{mode==='paper'?'From paper':mode==='history'?'Past visits':'New visit'} · Available offline</Text>
        {lakes.map(([key,st])=>{
          const available=stations.filter(item=>visitLakeKey(item)===key);
          const title=lakes.filter(([,item])=>item.lake===st.lake).length>1 ? `${st.lake} · ${st.organization}` : st.lake;
          const stationText=available.length===1 ? available[0].name : `${available.length} stations`;
          return <MenuRow key={key} title={title} subtitle={mode==='history' ? (st.bundledDemo?'Training':undefined) : `${stationText} · Training`}
            selected={key===lake} disabled={busy||sampleBusy} action={()=>{
              setLake(key);
              if(mode==='history'){setSampleFeedback('');setScreen('history');}
              else if(available.length===1)makeVisit(available[0]);
            }} />;
        })}
        {mode!=='history' && options.length>1 && <View style={s.card}><Text style={s.lead}>Choose a station</Text>
          {options.map(st=><MenuRow key={st.packId+st.id} title={st.name} subtitle={st.accessMode} action={()=>makeVisit(st)} disabled={busy} />)}
        </View>}
        {mode!=='history' && report}
        {mode==='history' && <>
          {googleSandbox && (demoSheet
            ? <Button title={sampleBusy?'Loading samples…':(setups.length ? 'Load standalone demo Sheet samples' : 'Load samples from demo Sheet')} action={()=>void getSamples()} secondary disabled={sampleBusy} />
            : <Button title="Set up demo Sheet samples" action={()=>openGoogle('lake')} secondary />)}
          <Text accessibilityLiveRegion="polite" style={s.body}>{sampleFeedback}</Text>
        </>}
      </Frame>;
    }
    if(screen==='history'){
      const localRows=sortedHistory(history.filter(v=>visitLakeKey(v.station)===lake));
      const deliveredLocal = new Set(localRows.filter(v=>syncMap.get(v.id)?.state==='delivered' && syncMap.get(v.id)?.route.target===lakeWorkbook(lakeSetup)).map(v=>v.id));
      const remoteRows=sortedHistory((lakeSetup ? lakeSamples[lake] ?? [] : samples).map(a=>a.visit)
        .filter(v=>visitLakeKey(v.station)===lake && !(/^(sample-intake-|sample-form-)/.test(v.id) && deliveredLocal.has(v.id.replace(/^(sample-intake-|sample-form-)/,'')))));
      return <Frame back={safeReturn}>
        <Text accessibilityRole="header" style={s.title}>Past visits</Text><Text style={s.lead}>{lakeName}</Text>
        {lakeSetup && googleSandbox && <><Button title={sampleBusy?'Loading visits…':'Load visits from this lake’s Sheet'} secondary disabled={sampleBusy} action={()=>void getSamples(lakeSetup)} />
          <Text accessibilityLiveRegion="polite" style={s.body}>{sampleFeedback}</Text></>}
        <VisitHistoryList localRows={localRows} remoteRows={remoteRows} onLocal={showLocal} onRemote={showRemote} />
      </Frame>;
    }
    if(screen==='saved'&&profile)return <Frame back={safeReturn}>
      <Text accessibilityRole="header" style={s.title}>{profile.v.status==='partial'?'Partial visit saved':'Visit saved'}</Text>
      <Text style={s.lead}>{profile.v.station.lake}</Text>
      <Text style={s.body}>{profile.v.details.date || 'Date unknown'}{profile.v.details.time ? ` · ${profile.v.details.time}` : ' · Time unknown'}</Text>
      {visitSyncStatus(profile.v,'saved')}
      <Button title="View saved visit" action={()=>setScreen('profile')} />
      <Button title="Return home" secondary action={()=>setScreen('home')} />
    </Frame>;
    if(screen==='profile'&&profile){
      const v=profile.v;
      return <Frame back={safeReturn}>
        <Text accessibilityRole="header" style={s.title}>Depth profile</Text>
        <VisitProfileUI visit={v} remote={profile.remote} />
        {!profile.remote && <View style={s.card}>
          <Text accessibilityRole="header" style={s.lead}>Visit details</Text>
          {detailGroups.flatMap<DetailField>(g=>g.fields).filter(f=>v.details[f.key]?.trim()).map(f=><Text key={f.key} style={s.body}>{f.label}: {v.details[f.key]}</Text>)}
          {!!v.reason&&<Text style={s.body}>Partial reason: {v.reason}</Text>}
        </View>}
        {!profile.remote && visitSyncStatus(v,'profile')}
        {!profile.remote && !syncMap.has(v.id) && <SendDemo key={v.id} visit={v} db={db} file={demoSheet} openSettings={()=>openGoogle('profile')} />}
        <Button title="Return home" secondary action={()=>setScreen('home')} />
      </Frame>;
    }
    if(screen==='station'){
      const station = draft?.station;
      if(station)return <Frame back={safeReturn}>
        <Text accessibilityRole="header" style={s.title}>Station & GPS</Text>
        <Text style={s.lead}>{station.lake} · {station.name}</Text>
        <View style={s.card}><Text style={s.label}>Directions · {station.accessMode}</Text>
          <Text style={s.body}>{station.siteInstructions}</Text>
          <Text style={s.body}>Buoy: {station.buoyStatus}</Text>
          <Text style={s.meta}>Training only. Do not navigate using demo pins.</Text></View>
        <Button title="Continue without location" disabled={busy} action={()=>setScreen('details')} />
        <MenuRow title={stationExtras?'Hide training tools':'Training GPS & station details'} action={()=>setStationExtras(x=>!x)} />
        {stationExtras && <>
        <Text style={s.meta}>Pack revision {station.packRevision}. Test real device GPS in Diagnostics.</Text>
        <Button title="Check simulated position" action={()=>setSim('good')} secondary />
        <Button title="Simulate weak location" action={()=>setSim('weak')} secondary />
        <Button title="Simulate no location" action={()=>setSim('unavailable')} secondary />
        {sim !== 'none' && <Text accessibilityLiveRegion="polite" style={s.body}>{sim==='unavailable'?'No simulated fix. Continue without GPS.':`${Math.round(distanceMetres(simulateFix(sim,Date.now())!, {latitude:0,longitude:0}))} m from demo pin · simulated accuracy ${simulateFix(sim,Date.now())?.accuracy} m`}</Text>}
        {sim !== 'none' && sim !== 'unavailable' && draft?.source==='field' && <Button title="Record simulated location" action={()=>nav({location:sim},'details')} disabled={busy} />}
        </>}
        {defer ? <Button title="Confirm defer · no sample" secondary disabled={busy} action={()=>void deferVisit()} />
          : <Button title="Defer visit" secondary disabled={busy} action={()=>setDefer(true)} />}
        {!!warning && <Text style={s.warning}>{warning}</Text>}
      </Frame>;
    }

    if(screen==='details'&&draft)return <VisitDetailsUI draft={draft} navigate={p=>nav(p,p.lastScreen)} edit={(key,value)=>{
      if(key==='date'||key==='time')setAcceptUnknown(false);
      if(current.current)patch({details:{...current.current.details,[key]:value}});
    }} saveText={saveText} retry={retry} busy={busy} pause={pause} stationHelp={()=>{setSim('none');setDefer(false);setStationExtras(false);setScreen('station');}} />;
    if(screen==='depth'&&draft){
      const obs=draft.observations[draft.cursor];
      const prior=draft.observations.slice(0,draft.cursor).findLast(o=>observationState(o)==='measured');
      const belowBottom = !correction.current && skipRemainingDeeper(draft);
      return <Frame key={`${draft.id}-${draft.cursor}`} compact back={safeReturn}
        footer={<Button title={correction.current?'Save correction':draft.cursor+1===draft.observations.length?'Save & review':'Save & next depth'} icon="→" action={advanceReading} disabled={busy} />}>
        {correction.current?<Text style={s.meta}>Editing a reading</Text>:<VisitStepIndicator step={3} title="Depth readings" />}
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
        <Button title="Pause visit" action={pause} icon="Ⅱ" secondary disabled={busy} />
        <Button title={skipOpen?'Hide skip choices':'Skip this depth'} secondary disabled={busy} action={()=>setSkipOpen(v=>!v)} />
        {skipOpen&&<View style={s.card}>
          <Text style={s.meta}>No measurement will be recorded for skipped depths.</Text>
          <Button title="Not reached" secondary disabled={busy} action={()=>skipCurrent('not-reached')} />
          <Button title="Not measured" secondary disabled={busy} action={()=>skipCurrent('not-measured')} />
          {belowBottom && <Button title={`Skip remaining depths below ${draft.details.lakeDepth} m`}
            secondary disabled={busy} action={()=>applyReading(belowBottom)} />}
        </View>}
        <Button title={toolsOpen?'Hide reading tools':'Reading tools'} icon={toolsOpen?'▴':'▾'} action={()=>setToolsOpen(t=>!t)} secondary disabled={busy} />
        {toolsOpen&&<View style={s.card}>
          <Button title="Saved depths & corrections" action={()=>openLookup('depth')} secondary disabled={busy||!!correction.current} />
          <Text style={s.label}>Actual depth (m)</Text>
          <TextInput accessibilityLabel="Actual depth in metres" keyboardType={numberKeyboard} style={s.input} value={obs.depth} maxLength={32} editable={!busy} onChangeText={v=>typeReading('depth',v)} />
          <Button title="Add repeat after this depth" secondary disabled={busy||!!correction.current||draft.observations.length>=300} action={()=>{
            const v=current.current;if(!v)return;
            const saved=recordObservation(v);if(!saved){setWarning('Save at least one valid measurement before adding a repeat.');return;}
            const entries=[...saved.observations];entries.splice(v.cursor+1,0,{depth:obs.depth,temperature:'',oxygen:'',recorded:false});
            nav({observations:entries,cursor:v.cursor+1,lastScreen:'depth'},'depth');
          }} />
          <Button title="Review visit now" secondary disabled={busy||!!correction.current} action={()=>nav({lastScreen:'review'},'review')} />
          <BackLink label="Discard unfinished visit" danger action={()=>discardPreview('depth')} />
        </View>}
      </Frame>;
    }
    if(screen==='lookup'&&draft)return <Frame back={safeReturn}>
      {renderHeading('Depth readings')}
      {draft.observations.map((o,i)=><MenuRow key={i} title={`${o.depth||'Unspecified'} m`}
        subtitle={observationState(o)==='measured' ? [o.temperature&&`${o.temperature} °C`,o.oxygen&&`${o.oxygen} mg/L`].filter(Boolean).join(' · ')
          : observationState(o)==='unfinished'?'Unfinished':o.skipReason?skipReasonLabel[o.skipReason]:'Skipped'}
        disabled={busy} action={()=>{
          correction.current={cursor:draft.cursor,returnTo:lookupReturn};
          setToolsOpen(false);setSkipOpen(false);nav({cursor:i,lastScreen:'depth'},'depth');
        }} />)}
    </Frame>;
    if(screen==='review'&&draft){
      const {measured,skipped,unfinished}=summarizeObservations(draft.observations);
      const sampling=samplingTimeStatus(draft.details);
      const canSaveTime=sampling==='complete'||(sampling==='missing'&&acceptUnknown);
      return <Frame back={safeReturn}>{renderHeading('Review visit')}
        <VisitStepIndicator step={4} title="Review" />{save!=='saved'&&report}
        <View style={s.card}>
          <Text style={s.label}>{measured} measured · {skipped} skipped · {unfinished} unfinished</Text>
          <Text style={s.body}>{draft.details.date||'Date unknown'} · {draft.details.time||'Time unknown'}</Text>
          {!!draft.details.lakeDepth && <Text style={s.meta}>Lake depth at site: {draft.details.lakeDepth} m</Text>}
          {!!draft.details.airTemp && <Text style={s.meta}>Air: {draft.details.airTemp} °C</Text>}
          <MenuRow title="Review or correct readings" action={()=>openLookup('review')} disabled={busy} />
          <MenuRow title="Edit visit details" action={()=>nav({lastScreen:'details',section:0},'details')} disabled={busy} />
        </View>
        {sampling==='invalid' && <Text style={s.warning}>Correct the sampling date or time. Leave it blank if unknown.</Text>}
        {sampling==='missing' && <Pressable accessibilityRole="checkbox" accessibilityState={{checked:acceptUnknown}}
          onPress={()=>setAcceptUnknown(x=>!x)} style={s.menuRow}>
          <Text style={s.label}>{acceptUnknown?'☑':'☐'}  Save locally with unknown date or time</Text>
        </Pressable>}
        {draft.source==='paper'&&history.some(v=>v.station.id===draft.station.id&&!!v.details.date&&v.details.date===draft.details.date)&&
          <Text style={s.warning}>A saved visit has this station and date. Check for overlap before saving.</Text>}
        {!measured && <Text style={s.meta}>Add at least one measurement to save a visit.</Text>}
        {!!unfinished && <Text style={s.meta}>Finish the remaining depths, mark them skipped, or finish partial.</Text>}
        {!!syncRoute(draft) && sampling==='complete' && <Text style={s.meta}>Finishing saves on this phone and queues this visit for the connected intake Sheet.</Text>}
        <Button title="Save visit" secondary={!!unfinished} disabled={busy||!!unfinished||!measured||!canSaveTime} action={()=>saveFinished(false)} />
        <Button title="Finish partial" secondary={!unfinished} disabled={busy||!measured||!canSaveTime}
          action={()=>{setWarning('');setPartialReason('');setReasonChoice('');setScreen('partial');}} />
        <Button title="Pause visit" secondary disabled={busy} action={pause} />
        <BackLink label="Discard unfinished visit" danger action={()=>discardPreview('review')} />
        {!!warning && <Text style={s.warning}>{warning}</Text>}
      </Frame>;
    }
    if(screen==='partial'&&draft)return <Frame back={safeReturn}>
      {renderHeading('Finish partial')}
      <Text style={s.body}>Keep the readings you took. Unrecorded measurements stay blank.</Text>
      <Text style={s.label}>Why are you stopping?</Text>
      {['Conditions or safety','Equipment issue','Time or access','Other'].map(reason=>
        <MenuRow key={reason} title={reason} selected={reasonChoice===reason} action={()=>setReasonChoice(reason)} disabled={busy} />)}
      {reasonChoice==='Other' && <TextInput accessibilityLabel="Reason for finishing partial" style={s.input}
        maxLength={120} value={partialReason} onChangeText={setPartialReason} editable={!busy} />}
      {!!warning&&<Text accessibilityLiveRegion="polite" style={s.warning}>{warning}</Text>}
      <Button title={syncRoute(draft) && samplingTimeStatus(draft.details)==='complete'?'Save partial and sync':'Save partial on this phone'} action={()=>saveFinished(true)} disabled={busy||!reasonChoice||(reasonChoice==='Other'&&!partialReason.trim())} />
      <Button title="Pause instead" action={pause} secondary disabled={busy} />
    </Frame>;
    return <Frame><Button title="Return home" action={()=>setScreen('home')} /></Frame>;
  }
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
  back: { minHeight: 48, justifyContent:'center', alignSelf:'flex-start', paddingRight:14 },
  dangerText: {color:'#933323'},
  linkText: {fontSize:16, fontWeight:'700', color:TEAL},
  menuRow: { flexDirection:'row', alignItems:'center', gap:12, minHeight:54, backgroundColor:'#fff',
    borderColor:'#afc3ca', borderWidth:1, borderRadius:12, paddingVertical:10, paddingHorizontal:14 },
  menuCopy: {flex:1, gap:2},
  footer: { paddingHorizontal:20, paddingVertical:10, borderTopWidth:1, borderColor:'#afc3ca',
    backgroundColor:'#f4f8fa', width:'100%', maxWidth:580, alignSelf:'center' },
  brandHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#103d3c', borderRadius: 20, padding: 16 },
  logoTile: { width: 70, height: 70, borderRadius: 15, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center' },
  logo: { width: 60, height: 60 },
  brandCopy: { flex: 1 },
  brandTitle: { fontSize: 28, fontWeight: '800', color: '#fff' },
  brandName: { fontSize: 15, lineHeight: 20, color: '#dcf2ed', marginTop: 3 },
  resumeCard: { backgroundColor: '#e6f2ed', borderColor: '#a2c7b8' },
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
