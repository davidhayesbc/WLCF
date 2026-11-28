import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState, KeyboardAvoidingView, Linking, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { advance, DEPTHS, editReading, newDraft, type DepthIndex, type Draft, type Reading } from './src/model';
import { loadDraft, migrate, saveDraft } from './src/storage';
import { deviceLocation, type DeviceResult } from './src/device-location';
import { distanceMetres, fixQuality, simulateFix } from './src/location-model';
import pack from './fixtures/test-station-pack.json';
import { GoogleSigninButton } from '@react-native-google-signin/google-signin';
import { googleSignInEnabled, signInGoogle, signOutGoogle } from './src/google-account';
import type { PreviewAccount } from './src/google-account-model';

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

function AccountCheck({ account, setAccount, back }: {
  account: PreviewAccount | null;
  setAccount: (value: PreviewAccount | null) => void;
  back: () => void;
}) {
  const request = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function run(action: () => Promise<void>) {
    if (request.current) return;
    request.current = true;
    setBusy(true);
    setMessage('');
    try { await action(); }
    finally { setBusy(false); request.current = false; }
  }

  return <Frame>
    <Text accessibilityRole="header" style={s.title}>Google sign-in preview</Text>
    <Text style={s.body}>Sign-in is optional and needs internet. It does not grant access to the Foundation, Drive or Sheets. Your demo draft stays on this phone.</Text>
    {!googleSignInEnabled ? <Text style={s.status}>Google sign-in is not configured in this build.</Text> : <>
      {account ? <View style={s.card}>
        <Text style={s.body}>Google account for this app session: {account.email}</Text>
        <Text style={s.body}>To choose a different account, sign out and sign in again.</Text>
        <Button title="Sign out of WLCF" disabled={busy} action={() => void run(async () => {
          if (await signOutGoogle()) {
            setAccount(null);
            setMessage('Signed out. Your offline draft was not changed.');
          } else setMessage('Could not sign out. Try again.');
        })} />
      </View> : <GoogleSigninButton accessibilityLabel="Sign in with Google" size={GoogleSigninButton.Size.Wide}
        style={{ minHeight: 52, alignSelf: 'flex-start' }} disabled={busy} onPress={() => void run(async () => {
          const outcome = await signInGoogle();
          if (outcome.state === 'signed-in') {
            setAccount(outcome.account);
          } else {
            setMessage({
              cancelled: 'Sign-in cancelled. You can continue without an account.',
              unavailable: 'Google Play services is not available. You can continue without an account.',
              unconfigured: 'Google sign-in is not configured in this build.',
              failed: 'Could not sign in. Check your connection or try another account.',
            }[outcome.state]);
          }
        })} />}
      {busy && <Text accessibilityLiveRegion="polite" style={s.status}>Waiting for Google…</Text>}
      {!!message && <Text accessibilityLiveRegion="polite" style={s.body}>{message}</Text>}
    </>}
    <Button title="Back to Demo Lake" action={back} secondary disabled={busy} />
  </Frame>;
}

function Demo({ db, initial }: { db: SQLiteDatabase; initial: Draft | null }) {
  const [draft, setDraft] = useState<Draft | null>(initial);
  const current = useRef(draft);
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const writes = useRef(0);
  const transition = useRef(false);
  const [busy, setBusy] = useState(false);
  const [screen, setScreen] = useState<'home' | 'visit' | 'gps' | 'account'>('home');
  const [account, setAccount] = useState<PreviewAccount | null>(null);
  const [save, setSave] = useState<'idle' | 'saving' | 'saved' | 'failed'>(initial ? 'saved' : 'idle');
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

  function nextDepth() {
    if (transition.current || !current.current) return;
    const next = advance(current.current);
    if (!next) { setValidation(true); return; }
    void changeStep(next);
  }

  const saveText = { idle: '', saving: 'Saving on this phone…', saved: 'Saved on this phone',
    failed: 'Could not save on this phone. Keep the app open and retry.' }[save];

  if (screen === 'account') return <AccountCheck account={account} setAccount={setAccount} back={() => setScreen('home')} />;
  if (screen === 'gps') return <GpsCheck back={() => setScreen('home')} />;
  if (screen === 'home' || !draft) return <Frame>
    <Text accessibilityRole="header" style={s.title}>Whistler Lakes</Text>
    <Text style={s.lead}>Demo Lake Dock</Text>
    <Text style={s.body}>Fictional station. Enter made-up readings only. This test works offline and does not upload anything.</Text>
    <Text style={s.body}>Station pack revision {pack.revision} · {station.accessMode} practice</Text>
    {saveText !== '' && <Text accessibilityLiveRegion="polite" style={save === 'failed' ? s.warning : s.status}>{saveText}</Text>}
    <Button title={draft ? (draft.complete ? 'View saved demo' : 'Resume demo') : 'Start demo visit'}
      disabled={busy} action={() => draft ? setScreen('visit') : void changeStep(newDraft(), () => setScreen('visit'))} />
    <Button title="Open device GPS check" secondary action={() => setScreen('gps')} disabled={busy} />
    <Button title="Google sign-in preview" secondary action={() => setScreen('account')} disabled={busy} />
  </Frame>;

  const depth = DEPTHS[draft.step];
  const reading = draft.readings[draft.step];
  const simulated = draft.simulation === 'none' ? null : simulateFix(draft.simulation, Date.now());
  const showDepth = (step: DepthIndex) => current.current && void changeStep({ ...current.current, step, complete: false });
  return <Frame>
    <Text accessibilityRole="header" style={s.title}>Demo Lake Dock</Text>
    <Text accessibilityLiveRegion="polite" style={save === 'failed' ? s.warning : s.status}>{saveText}</Text>
    <Button title={draft.complete ? 'Back to test home' : 'Pause visit'} secondary disabled={busy}
      action={() => current.current && void changeStep(current.current, () => setScreen('home'))} />
    {save === 'failed' && <Button title="Retry local save" action={() => current.current && void changeStep(current.current)} disabled={busy} />}
    {draft.complete ? <View style={s.card}>
      <Text accessibilityRole="header" style={s.lead}>Demo profile saved</Text>
      {DEPTHS.map((m, i) => <Text key={m} style={s.body}>{m} m: {draft.readings[i].temperature} °C · {draft.readings[i].oxygen} mg/L</Text>)}
      <Button title="Edit surface reading" action={() => showDepth(0)} secondary disabled={busy} />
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
      <Button title={draft.step === 0 ? 'Save & next depth' : 'Save demo profile'} action={nextDepth} disabled={busy} />
      {draft.step === 1 && <Button title="Back to 0 m" action={() => showDepth(0)} secondary disabled={busy} />}
    </View>}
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
  const [data, setData] = useState<{ db: SQLiteDatabase; draft: Draft | null } | 'failed' | null>(null);
  useEffect(() => {
    let active = true;
    let db: SQLiteDatabase | undefined;
    void (async () => {
      try {
        db = await openDatabaseAsync('wlcf-m1-demo.db');
        await migrate(db);
        const draft = await loadDraft(db);
        if (active) setData({ db, draft });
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
  return <Demo db={data.db} initial={data.draft} />;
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
  input: { minHeight: 54, borderWidth: 2, borderColor: '#4c6f79', borderRadius: 9, paddingHorizontal: 12, paddingVertical: 8, color: INK, fontSize: 22 },
  button: { minHeight: 52, backgroundColor: TEAL, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10 },
  secondary: { backgroundColor: '#e5f1f1', borderColor: '#42747b', borderWidth: 1 },
  dim: { opacity: 0.58 },
  buttonText: { fontSize: 18, fontWeight: '800', color: '#fff', textAlign: 'center' },
  secondaryText: { color: INK },
  status: { fontSize: 17, fontWeight: '700', color: '#24574b' },
  warning: { fontSize: 17, fontWeight: '700', color: '#872c16' },
  data: { fontSize: 17, color: INK },
});
