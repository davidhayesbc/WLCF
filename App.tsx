import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState, Keyboard, KeyboardAvoidingView, Linking, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { requireOptionalNativeModule } from 'expo';
import { authorizationDiagnostic, demoSheetConfigId, sandboxFileId } from './src/google-sandbox-input';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { advance, DEPTHS, LAST_DEPTH_INDEX, editReading, newDraft, type DepthIndex, type Draft, type Reading } from './src/model';
import { loadDemoSheet, loadDraft, loadVolunteerInitials, migrate, saveDemoSheet, saveDraft, saveVolunteerInitials } from './src/storage';
import { deviceLocation, type DeviceResult } from './src/device-location';
import { distanceMetres, fixQuality, simulateFix } from './src/location-model';
import pack from './fixtures/test-station-pack.json';
import organizationExample from './design/fixtures/test-wlcf-organization-pack.json';
import { detailGroups, detailWarning, optionsFor, samplingDefaults, secchiAverage, type DetailField, type DetailKey, type VisitDetails } from './src/visit-details';

const station = pack.stations[0];
const INK = '#102b38';
const TEAL = '#005d58';

function Button({ title, action, secondary = false, disabled = false }: {
  title: string; action: () => void; secondary?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
    onPress={action} style={({ pressed }) => [s.button, secondary && s.secondary, (pressed || disabled) && s.dim]}>
    <Text style={[s.buttonText, secondary && s.secondaryText]}>{title}</Text>
  </Pressable>;
}

function Frame({ children }: React.PropsWithChildren) {
  return <SafeAreaView style={s.safe}>
    <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.layout}>
        <Text style={s.badge}>TEST MODE · MILESTONE 1</Text>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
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
    <Text accessibilityRole="header" style={s.title}>Device GPS check</Text>
    <Text style={s.body}>Try outdoors from a safe place on shore. This screen does not use the demo station pin. Your real position is displayed briefly on this screen and is not saved or sent.</Text>
    <View style={s.card}>
      <Text accessibilityLiveRegion="polite" style={s.body}>{message}</Text>
      {fix && <>
        <Text style={s.data}>Permission: {fix.precision}</Text>
        <Text style={s.data}>Latitude: {fix.latitude}</Text>
        <Text style={s.data}>Longitude: {fix.longitude}</Text>
        <Text style={s.data}>Phone-reported accuracy: {fix.accuracy === null ? 'unknown' : `${fix.accuracy.toFixed(1)} m`}</Text>
        <Text style={s.data}>Fix time: {new Date(fix.timestamp).toISOString()}</Text>
      </>}
    </View>
    {busy ? <Button title="Cancel check" action={() => pending.current?.abort()} secondary />
      : <Button title={result ? 'Retry location' : 'Check device GPS'} action={() => void check()} />}
    {result?.state === 'denied' && !result.canAskAgain &&
      <Button title="Open phone settings" action={() => void Linking.openSettings().catch(() => setSettingsError(true))} secondary />}
    {settingsError && <Text style={s.warning}>Open the phone Settings app to change location permission.</Text>}
    <Button title="Continue without GPS" action={back} secondary />
  </Frame>;
}

const googleSandbox = Platform.OS === 'android'
  ? requireOptionalNativeModule<{ check(id: string): Promise<string>; checkAuthorization(): Promise<string> }>('WlcfGoogleSandbox')
  : null;

const googleResults: Record<string, string> = {
  authorized: 'Google authorization verified. No Sheet was opened or changed.',
  confirmed: 'Google authorized this Sheet, and the selected account can edit it. No data was written.',
  prompt_closed: 'Google closed the prompt without returning authorization details (P0). No data was written.',
  prompt_missing: 'Google returned from the prompt but supplied no authorization details (P1). No data was written.',
  no_selection: 'No file was selected. Open Google again and choose the sandbox Sheet.',
  wrong_file: 'Google returned a different file. Choose the exact sandbox Sheet.',
  invalid: 'Enter a Google Sheets link or file ID, or paste the test configuration JSON.',
  config_invalid: 'Use version 1 test JSON with a native demo Sheet link or file ID.',
  config_saved: 'Demo Sheet saved on this phone. Tap Check sandbox Sheet access to verify it.',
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

function GoogleSandbox({ back, demoSheet, setDemoSheet }: {
  back: () => void; demoSheet: string | null; setDemoSheet: (id: string | null) => Promise<void>;
}) {
  const [link, setLink] = useState('');
  const [result, setResult] = useState('');
  const [mode, setMode] = useState<'account' | 'sheet'>('account');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const module = googleSandbox;

  async function saveConfig(clear = false) {
    if (inFlight.current) return;
    setMode('sheet');
    const id = clear ? null : demoSheetConfigId(link);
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

  async function connect(mode: 'account' | 'sheet') {
    if (inFlight.current || !module) return;
    setMode(mode);
    const id = mode === 'sheet' ? (link.trim() ? sandboxFileId(link) ?? demoSheetConfigId(link) : demoSheet) : null;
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
    <Text style={s.body}>Optional: check edit access to a separate test Sheet. Choose the same test account. No cells are read or written.</Text>
    <Text style={s.label}>Sandbox Sheet link, ID, or test JSON</Text>
    {demoSheet && <Text style={s.status}>Demo Sheet configured on this phone.</Text>}
    <TextInput accessibilityLabel="Sandbox Sheet link, ID, or test JSON" value={link} maxLength={2048} multiline
      autoCapitalize="none" autoCorrect={false} editable={!busy} style={[s.input, s.configInput]}
      onChangeText={text => { setLink(text); if (mode === 'sheet') setResult(''); }} />
    <Button title="Check sandbox Sheet access"
      action={() => void connect('sheet')} disabled={busy || !module} />
    {mode === 'sheet' && feedback}
    {link.trim().startsWith('{') && <Button title="Save demo Sheet from JSON" secondary
      action={() => void saveConfig()} disabled={busy} />}
    {demoSheet && <Button title="Forget saved demo Sheet" secondary action={() => void saveConfig(true)} disabled={busy} />}
    <Button title="Back to test home" action={back} secondary disabled={busy} />
  </Frame>;
}

function DetailFieldInput({ field, value, edit, disabled }: {
  field: DetailField; value: string; edit: (value: string) => void; disabled: boolean;
}) {
  const options = 'optionKey' in field ? optionsFor(field.key, organizationExample.fieldOptions) : null;
  const [expanded, setExpanded] = useState(false);
  const [custom, setCustom] = useState(!!options && value !== '' && !options.includes(value));
  const hint = 'hint' in field ? field.hint : '';
  const warning = detailWarning(field, value);
  if ('readOnly' in field) return <View style={s.detailField}>
    <Text style={s.label}>{field.label}</Text>
    <Text style={s.body}>{value || 'Not recorded on this visit'}</Text>
    <Text style={s.body}>{hint}</Text>
  </View>;
  return <View style={s.detailField}>
    <Text style={s.label}>{field.label}</Text>
    {hint !== '' && <Text style={s.body}>{hint}</Text>}
    {options && <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${field.label}: ${value || 'Not recorded'}`}
        accessibilityState={{ expanded, disabled }} disabled={disabled} onPress={() => setExpanded(v => !v)}
        style={[s.button, s.secondary, disabled && s.dim]}>
        <Text style={[s.buttonText, s.secondaryText]}>{value || 'Not recorded'} {expanded ? '▴' : '▾'}</Text>
      </Pressable>
      {expanded && <View style={s.detailField}>
        {['', ...options].map(option => <Pressable key={option} accessibilityRole="button"
          accessibilityState={{ selected: option === value, disabled }} disabled={disabled}
          style={[s.button, s.secondary, option === value && s.choiceSelected]}
          onPress={() => { setCustom(false); setExpanded(false); edit(option); }}>
          <Text style={[s.buttonText, s.secondaryText]}>{option || 'Not recorded'}</Text>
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

function Details({ details, section, setSection, edit, saveText, failed, retry, busy, resume, pause }: {
  details: VisitDetails; section: number; setSection: (index: number) => void;
  edit: (key: DetailKey, value: string) => void; saveText: string; failed: boolean; retry: () => void;
  busy: boolean; resume: () => void; pause: () => void;
}) {
  const group = detailGroups[section]!;
  const average = secchiAverage(details);
  return <Frame key={section}>
    <Text accessibilityRole="header" style={s.title}>Visit details</Text>
    <Text style={s.body}>Use made-up data. Leave unknown fields blank; none of these fields block saving.</Text>
    {section === 0 && <Text style={s.body}>Sampling time is local to the station ({station.timeZone}). Date and time are editable.</Text>}
    <Text accessibilityLiveRegion="polite" style={failed ? s.warning : s.status}>{saveText}</Text>
    {failed && <Button title="Retry local save" action={retry} secondary disabled={busy} />}
    <Text accessibilityRole="header" style={s.lead}>{group.title} · {section + 1} of {detailGroups.length}</Text>
    <View style={s.card}>
      {group.fields.map(field => <DetailFieldInput key={field.key} field={field} value={details[field.key] ?? ''}
        edit={value => edit(field.key, value)} disabled={busy} />)}
      {section === 2 && average !== null && <Text style={s.status}>Calculated Secchi average: {average} m</Text>}
    </View>
    {section < detailGroups.length - 1
      ? <Button title={`Next: ${detailGroups[section + 1]!.title}`} action={() => setSection(section + 1)} disabled={busy} />
      : <Button title="Save & return to depth readings" action={resume} disabled={busy} />}
    {section > 0 && <Button title={`Back: ${detailGroups[section - 1]!.title}`} action={() => setSection(section - 1)} secondary disabled={busy} />}
    {section < detailGroups.length - 1 && <Button title="Save & go to depth readings" action={resume} secondary disabled={busy} />}
    <Button title="Pause visit" action={pause} secondary disabled={busy} />
  </Frame>;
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

function Demo({ db, initial, initialInitials, initialDemoSheet }: {
  db: SQLiteDatabase; initial: Draft | null; initialInitials: string; initialDemoSheet: string | null;
}) {
  const [demoSheet, setDemoSheet] = useState(initialDemoSheet);
  const [initials, setInitials] = useState(initialInitials);
  const [draft, setDraft] = useState<Draft | null>(initial);
  const current = useRef(draft);
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const writes = useRef(0);
  const transition = useRef(false);
  const [busy, setBusy] = useState(false);
  const [screen, setScreen] = useState<'home' | 'visit' | 'gps' | 'google' | 'details' | 'setup'>('home');
  const [save, setSave] = useState<'idle' | 'saving' | 'saved' | 'failed'>(initial ? 'saved' : 'idle');
  const [detailSection, setDetailSection] = useState(0);
  const [validation, setValidation] = useState(false);
  const focus = useRef<React.ComponentRef<typeof TextInput>>(null);

  const setCurrent = (d: Draft) => { current.current = d; setDraft(d); };
  function persist(d: Draft) {
    const write = ++writes.current;
    setSave('saving');
    const job = queue.current.then(async () => {
      try {
        await saveDraft(db, d);
        if (write === writes.current) setSave('saved');
        return true;
      } catch {
        if (write === writes.current) setSave('failed');
        return false;
      }
    });
    queue.current = job;
    return job;
  }

  async function changeStep(next: Draft, after?: () => void) {
    if (transition.current) return;
    transition.current = true;
    setBusy(true);
    try {
      if (await persist(next)) {
        setCurrent(next);
        setValidation(false);
        after?.();
      }
    } finally {
      transition.current = false;
      setBusy(false);
    }
  }

  function type(field: keyof Reading, value: string) {
    if (transition.current || !current.current) return;
    const next = editReading(current.current, field, value);
    setCurrent(next);
    setValidation(false);
    void persist(next);
  }

  function editDetail(key: DetailKey, value: string) {
    if (transition.current || !current.current) return;
    const updated = { ...current.current, details: { ...current.current.details, [key]: value } };
    setCurrent(updated);
    void persist(updated);
  }

  function leaveDetails(target: 'home' | 'visit') {
    if (current.current) void changeStep(current.current, () => setScreen(target));
  }

  function nextDepth() {
    if (transition.current || !current.current) return;
    const next = advance(current.current);
    if (!next) { setValidation(true); return; }
    void changeStep(next, () => Keyboard.dismiss());
  }

  const saveText = { idle: '', saving: 'Saving on this phone…', saved: 'Saved on this phone',
    failed: 'Could not save on this phone. Keep the app open and retry.' }[save];

  if (screen === 'setup') return <AppSetup initial={initials} back={() => setScreen('home')} save={async value => {
    await saveVolunteerInitials(db, value);
    setInitials(value);
  }} />;
  if (screen === 'details' && draft) return <Details details={draft.details ?? {}} section={detailSection}
    setSection={setDetailSection} edit={editDetail} saveText={saveText} failed={save === 'failed'} busy={busy}
    retry={() => current.current && void changeStep(current.current)}
    resume={() => leaveDetails('visit')} pause={() => leaveDetails('home')} />;
  if (screen === 'google') return <GoogleSandbox back={() => setScreen('home')} demoSheet={demoSheet}
    setDemoSheet={async id => { await saveDemoSheet(db, id); setDemoSheet(id); }} />;
  if (screen === 'gps') return <GpsCheck back={() => setScreen('home')} />;
  if (screen === 'home' || !draft) return <Frame>
    <Text accessibilityRole="header" style={s.title}>Whistler Lakes</Text>
    <Text style={s.lead}>Demo Lake Dock</Text>
    <Text style={s.body}>Fictional station. Enter made-up readings only. This test works offline and does not upload anything.</Text>
    <Text style={s.body}>Station pack revision {pack.revision} · {station.accessMode} practice</Text>
    {saveText !== '' && <Text accessibilityLiveRegion="polite" style={save === 'failed' ? s.warning : s.status}>{saveText}</Text>}
    <Button title={draft ? (draft.complete ? 'View saved demo' : 'Resume demo') : 'Start demo visit'}
      disabled={busy} action={() => draft ? setScreen('visit') : void changeStep(newDraft(initials, samplingDefaults(new Date(), station.timeZone)), () => setScreen('details'))} />
    {draft && <Button title="Open visit details" secondary action={() => setScreen('details')} disabled={busy} />}
    <Button title="App setup" secondary action={() => setScreen('setup')} disabled={busy} />
    <Button title="Open device GPS check" secondary action={() => setScreen('gps')} disabled={busy} />
    {googleSandbox && <Button title="Test Google connection" secondary action={() => setScreen('google')} disabled={busy} />}
  </Frame>;

  const depth = DEPTHS[draft.step];
  const reading = draft.readings[draft.step];
  const simulated = draft.simulation === 'none' ? null : simulateFix(draft.simulation, Date.now());
  const showDepth = (step: DepthIndex) => current.current && void changeStep(
    { ...current.current, step, complete: false }, () => Keyboard.dismiss(),
  );
  return <Frame key={draft.complete ? 'profile' : `depth-${depth}`}>
    <Text accessibilityRole="header" style={s.title}>Demo Lake Dock</Text>
    <Text accessibilityLiveRegion="polite" style={save === 'failed' ? s.warning : s.status}>{saveText}</Text>
    {save === 'failed' && <Button title="Retry local save" action={() => current.current && void changeStep(current.current)} disabled={busy} />}
    {draft.complete ? <View style={s.card}>
      <Text accessibilityRole="header" style={s.lead}>Demo profile saved</Text>
      {DEPTHS.map((m, i) => <View key={m} style={s.detailField}>
        <Text style={s.body}>{m} m: {draft.readings[i].temperature} °C · {draft.readings[i].oxygen} mg/L</Text>
        <Button title={`Edit ${m} m reading`} action={() => showDepth(i)} secondary disabled={busy} />
      </View>)}
    </View> : <View style={s.card}>
      <Text accessibilityRole="header" style={s.depth}>{depth} m</Text>
      <Text style={s.body}>Depth {draft.step + 1} of {DEPTHS.length}</Text>
      <Text style={s.label}>Temperature (°C)</Text>
      <TextInput key={`temp-${depth}`} accessibilityLabel="Temperature, degrees Celsius"
        keyboardType={Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric"} style={s.input} value={reading.temperature} editable={!busy}
        maxLength={32} returnKeyType="next" onSubmitEditing={() => focus.current?.focus()}
        onChangeText={value => type('temperature', value)} />
      <Text style={s.label}>Dissolved oxygen (mg/L)</Text>
      <TextInput key={`oxygen-${depth}`} ref={focus} accessibilityLabel="Dissolved oxygen, milligrams per litre"
        keyboardType={Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric"} style={s.input} value={reading.oxygen} editable={!busy}
        maxLength={32} returnKeyType="done" onChangeText={value => type('oxygen', value)} />
      {validation && <Text accessibilityLiveRegion="polite" style={s.warning}>Enter a number in both fields before advancing. You can pause with unfinished text.</Text>}
      <Button title={draft.step < LAST_DEPTH_INDEX ? 'Save & next depth' : 'Save demo profile'} action={nextDepth} disabled={busy} />
    </View>}
    {!draft.complete && draft.step > 0 && <Button title={`Back to ${DEPTHS[draft.step - 1]} m`}
      action={() => showDepth(draft.step - 1)} secondary disabled={busy} />}
    <Button title={draft.complete ? 'Back to test home' : 'Pause visit'} secondary disabled={busy}
      action={() => current.current && void changeStep(current.current, () => setScreen('home'))} />
    <Button title="Open visit details" secondary action={() => setScreen('details')} disabled={busy} />
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.lead}>Simulated GPS</Text>
      <Text style={s.body}>Made-up positions only. These buttons do not use device location.</Text>
      <Text accessibilityLiveRegion="polite" style={s.body}>{simulated
        ? `${draft.simulation === 'good' ? 'Usable' : 'Weak'} simulated fix · ${Math.round(distanceMetres(simulated, station.pin))} m from fake pin · reported accuracy ${simulated.accuracy} m`
        : draft.simulation === 'unavailable' ? 'No simulated fix. Readings can still be saved.' : 'No simulation selected.'}</Text>
      {(['good', 'weak', 'unavailable'] as const).map(kind => <Button key={kind} secondary disabled={busy}
        title={kind === 'good' ? 'Simulate usable fix' : kind === 'weak' ? 'Simulate weak fix' : 'Simulate no fix'}
        action={() => {
          if (transition.current || !current.current) return;
          const updated = { ...current.current, simulation: kind };
          setCurrent(updated);
          void persist(updated);
        }} />)}
    </View>
  </Frame>;
}

function Bootstrap() {
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<{ db: SQLiteDatabase; draft: Draft | null; initials: string; demoSheet: string | null } | 'failed' | null>(null);
  useEffect(() => {
    let active = true;
    let db: SQLiteDatabase | undefined;
    void (async () => {
      try {
        db = await openDatabaseAsync('wlcf-m1-demo.db');
        await migrate(db);
        const draft = await loadDraft(db);
        const initials = await loadVolunteerInitials(db);
        const demoSheet = await loadDemoSheet(db);
        if (active) setData({ db, draft, initials, demoSheet });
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
  if (!data) return <Frame><ActivityIndicator color={TEAL} /><Text style={s.body}>Opening local storage…</Text></Frame>;
  return <Demo db={data.db} initial={data.draft} initialInitials={data.initials} initialDemoSheet={data.demoSheet} />;
}

export default function App() {
  return <SafeAreaProvider><Bootstrap /></SafeAreaProvider>;
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f4f8fa' }, fill: { flex: 1 },
  layout: { paddingHorizontal: 20, paddingVertical: 16, gap: 14, alignSelf: 'center', width: '100%', maxWidth: 580 },
  badge: { fontSize: 15, fontWeight: '800', color: '#603906', backgroundColor: '#ffedba', padding: 9, alignSelf: 'flex-start', borderRadius: 7 },
  title: { fontSize: 34, fontWeight: '800', color: INK },
  lead: { fontSize: 23, fontWeight: '800', color: INK },
  depth: { fontSize: 40, fontWeight: '800', color: INK },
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
  status: { fontSize: 17, fontWeight: '700', color: '#24574b' },
  warning: { fontSize: 17, fontWeight: '700', color: '#872c16' },
  data: { fontSize: 17, color: INK },
});
