import React, { useState } from 'react';
import {
  Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  detailGroups, detailWarning, optionsFor, secchiAverage, windArrow, type DetailField, type DetailKey, type VisitDetails,
} from './visit-details';
import type { Visit } from './visits';

const ink = '#102b38';
const teal = '#005d58';
const quiet = '#395762';
const page = '#f4f8fa';

export function VisitStepIndicator({ step, title }: { step: 1 | 2 | 3 | 4; title: string }) {
  return <View accessible accessibilityLabel={`${title}, step ${step} of 4`} style={s.step}>
    <Text style={s.stepText}>{title} · Step {step} of 4</Text>
    <View style={s.segments} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {[1, 2, 3, 4].map(part => <View key={part} style={[s.segment, part <= step && s.completed,
        part === step && s.current]} />)}
    </View>
  </View>;
}

function Action({ label, onPress, disabled, primary = false, selected, compact = false }: {
  label: string; onPress: () => void; disabled: boolean; primary?: boolean; selected?: boolean; compact?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled, selected }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [s.action, primary && s.primary, compact && s.compact,
      selected && s.selected, (disabled || pressed) && s.dim]}>
    <Text style={[s.actionText, primary && s.primaryText]}>{label}</Text>
  </Pressable>;
}

const compassRotation: Record<string, string> = {
  '↑':'0deg', '↗':'45deg', '→':'90deg', '↘':'135deg',
  '↓':'180deg', '↙':'225deg', '←':'270deg', '↖':'315deg',
};
function CompassArrow({direction}: {direction: string}) {
  return <View accessible={false} importantForAccessibility="no-hide-descendants"
    style={[s.compass,{transform:[{rotate:compassRotation[direction] ?? '0deg'}]}]}>
    <View style={s.compassShaft} /><View style={s.compassHead} />
  </View>;
}

function Field({ field, value, edit, disabled, fieldOptions }: {
  field: DetailField; value: string; edit: (value: string) => void; disabled: boolean; fieldOptions?: unknown;
}) {
  const options = 'optionKey' in field ? optionsFor(field.key, fieldOptions) : null;
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(!!options && value !== '' && !options.includes(value));
  const [focusCustom, setFocusCustom] = useState(false);
  const warning = detailWarning(field, value);
  const arrow = (text: string) => field.key === 'windDirection' ? windArrow(text) : undefined;
  const hint = (field.key === 'secchiReported' || field.key === 'ysiBarometerUnit') ? field.hint : '';
  function choose(option: string) {
    setOpen(false);
    setFocusCustom(false);
    setCustom(false);
    edit(option);
  }

  return <View style={s.field}>
    <Text style={s.label}>{field.label}</Text>
    {!!hint && <Text style={s.meta}>{hint}</Text>}
    {options && <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${field.label}: ${value || 'Not recorded'}`}
        accessibilityState={{ expanded: open, disabled }} disabled={disabled}
        onPress={() => { Keyboard.dismiss(); setOpen(true); }} style={[s.chooser, disabled && s.dim]}>
        {!!arrow(value) && <CompassArrow direction={arrow(value)!} />}
        <Text style={s.chooserLabel}>{value || 'Not recorded'}</Text>
        <Text accessible={false} importantForAccessibility="no" style={s.arrow}>⌄</Text>
      </Pressable>
      {open && <Modal transparent animationType="fade" visible onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={s.scrim}>
          <View accessibilityViewIsModal style={s.sheet}>
            <View style={s.sheetHeader}>
              <Text accessibilityRole="header" style={s.groupTitle}>{field.label}</Text>
              <Action compact label="Close" disabled={false} onPress={() => setOpen(false)} />
            </View>
            <ScrollView style={s.options} keyboardShouldPersistTaps="handled">
              {['', ...options].map(option => <Pressable key={option} accessibilityRole="button"
                accessibilityLabel={option || 'Not recorded'} accessibilityState={{ selected: option === value, disabled }}
                disabled={disabled} style={[s.choice, option === value && s.choiceSelected]} onPress={() => choose(option)}>
                {!!arrow(option) && <CompassArrow direction={arrow(option)!} />}
                <Text style={s.chooserLabel}>{option || 'Not recorded'}</Text>
                {option === value && <Text accessible={false} importantForAccessibility="no" style={s.arrow}>✓</Text>}
              </Pressable>)}
              {'allowCustom' in field && <Action label="Other: enter observation" disabled={disabled}
                onPress={() => { setOpen(false); setCustom(true); setFocusCustom(true); }} />}
            </ScrollView>
          </View>
        </SafeAreaView>
      </Modal>}
    </>}
    {(!options || custom) && <TextInput
      accessibilityLabel={options ? `${field.label}, custom observation` : field.label}
      value={value} maxLength={256} editable={!disabled} autoCorrect={false} autoFocus={focusCustom}
      keyboardType={'kind' in field ? (Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric') : 'default'}
      onChangeText={edit} style={s.input} />}
    {!!warning && <Text style={s.warning}>{warning}</Text>}
  </View>;
}

function Group({ title, optional = false, initialOpen = false, children }: React.PropsWithChildren<{
  title: string; optional?: boolean; initialOpen?: boolean;
}>) {
  const [open, setOpen] = useState(initialOpen);
  return <View style={s.group}>
    {optional
      ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(value => !value)}
          style={s.groupToggle}>
          <View style={s.flex}><Text style={s.groupTitle}>{title}</Text><Text style={s.meta}>Optional</Text></View>
          <Text accessible={false} importantForAccessibility="no" style={s.arrow}>{open ? '⌃' : '⌄'}</Text>
        </Pressable>
      : <Text accessibilityRole="header" style={s.groupTitle}>{title}</Text>}
    {(!optional || open) && children}
  </View>;
}

type SecchiMode = 'pair' | 'reported';
function hasAny(details: VisitDetails, keys: readonly DetailKey[]) {
  return keys.some(key => !!details[key]);
}

export type VisitDetailsUIProps = {
  draft: Visit;
  navigate: (change: Partial<Visit>) => void;
  edit: (key: DetailKey, value: string) => void;
  saveText: string;
  retry: () => void;
  busy: boolean;
  pause: () => void;
  stationHelp: () => void;
  back?: () => void;
};

const fields = new Map<DetailKey, DetailField>(detailGroups.flatMap(group => [...group.fields]).map(field => [field.key, field]));
const weatherFields = ['cloud', 'windDirection', 'windSpeed', 'airInstrument', 'conditionsNotes'] as const;
const instrumentFields = ['ysiPostCal', 'ysiBarometer', 'ysiBarometerUnit'] as const;
const pairFields = ['secchiDown', 'secchiUp'] as const;

export function VisitDetailsUI({ draft, navigate, edit, saveText, retry, busy, pause, stationHelp, back }: VisitDetailsUIProps) {
  const { section, details, station, source } = draft;
  const first = section === 0;
  const [secchiMode, setSecchiMode] = useState<SecchiMode | null>(null);
  const paired = hasAny(details, pairFields);
  const reported = hasAny(details, ['secchiReported']);
  const mode = secchiMode ?? (paired ? 'pair' : reported ? 'reported' : null);
  const average = secchiAverage(details);
  const renderFields = (keys: readonly DetailKey[]) => keys.map(key =>
    <Field key={key} field={fields.get(key)!} value={details[key] ?? ''} edit={value => edit(key, value)}
      disabled={busy} fieldOptions={station.fieldOptions} />);
  const go = (action: () => void) => { Keyboard.dismiss(); action(); };
  const failed = saveText.startsWith('Could not');

  return <SafeAreaView style={s.safe}>
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView key={section} keyboardShouldPersistTaps="handled" contentContainerStyle={s.layout}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" disabled={busy}
          onPress={() => go(first ? back ?? pause : () => navigate({ section: 0 }))} style={s.back}>
          <Text style={s.backText}>‹  Back</Text>
        </Pressable>
        <View style={s.header}>
          <Text accessibilityRole="header" style={s.title}>Visit details</Text>
          <Text style={s.meta}>{station.lake} · {station.name}</Text>
          {source === 'paper' && <Text style={s.meta}>From paper · Use the original date and time</Text>}
          <VisitStepIndicator step={first ? 1 : 2} title={first ? 'Conditions' : 'Water & instrument'} />
        </View>
        {first ? <>
          <Group title="Observed conditions">{renderFields(['airTemp', 'surface'])}</Group>
          <Group title="Weather & notes" optional initialOpen={hasAny(details, weatherFields)}>
            {renderFields(weatherFields)}
          </Group>
          <Group title="Sampling time & recorder">{renderFields(['date', 'time', 'initials'])}</Group>
          {source === 'field' && <Action label="Directions & station" onPress={() => go(stationHelp)} disabled={busy} />}
        </> : <>
          <Group title="At the site">{renderFields(['anchored', 'lakeDepth'])}</Group>
          <Group title="Water clarity · Secchi" optional initialOpen={paired || reported}>
            <Text style={s.meta}>Choose the values you have. Leave unknown readings blank.</Text>
            <View style={s.actionRow}>
              <Action compact label="Two readings" selected={mode === 'pair'} onPress={() => setSecchiMode('pair')} disabled={busy} />
              <Action compact label="Reported average" selected={mode === 'reported'} onPress={() => setSecchiMode('reported')} disabled={busy} />
            </View>
            {mode === 'pair' && <>
              {renderFields(pairFields)}
              {average !== null && <Text accessibilityLiveRegion="polite" style={s.status}>Calculated Secchi average: {average} m</Text>}
              {reported && <Text style={s.meta}>The separately reported average is still saved.</Text>}
            </>}
            {mode === 'reported' && <>
              {renderFields(['secchiReported'])}
              {paired && <Text style={s.meta}>The two original readings are still saved.</Text>}
            </>}
          </Group>
          <Group title="Instrument" optional initialOpen={hasAny(details, instrumentFields)}>
            {renderFields(instrumentFields)}
          </Group>
          <Group title="Volunteer time">{renderFields(['hours'])}</Group>
        </>}
      </ScrollView>
      <View style={s.footer}>
        <View style={s.footerInner}>
          {!!saveText && saveText !== 'Saved on this phone' && <Text accessibilityLiveRegion="polite"
            style={failed ? s.warning : s.status}>{saveText}</Text>}
          {failed && <Action label="Retry local save" disabled={busy} onPress={() => go(retry)} />}
          <Action primary label={first ? 'Continue to water details' : 'Start depth readings'} disabled={busy}
            onPress={() => go(() => navigate(first ? { section: 1 } : { lastScreen: 'depth' }))} />
          <Action label="Pause visit" disabled={busy} onPress={() => go(pause)} />
        </View>
      </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: page }, flex: { flex: 1 },
  layout: { width: '100%', maxWidth: 580, alignSelf: 'center', paddingHorizontal: 20, paddingVertical: 16, gap: 14 },
  back: {minHeight:48,justifyContent:'center',alignSelf:'flex-start',paddingRight:14},
  backText: {color:teal,fontSize:16,fontWeight:'700'},
  header: { gap: 5 }, title: { color: ink, fontSize: 32, fontWeight: '800' },
  meta: { color: quiet, fontSize: 15 },
  step: { gap: 7, marginTop: 5 }, stepText: { color: teal, fontSize: 16, fontWeight: '800' },
  segments: { flexDirection: 'row', gap: 5 },
  segment: { backgroundColor: '#dde8ec', flex: 1, height: 4, borderRadius: 2 },
  completed: { backgroundColor: '#42747b' }, current: { backgroundColor: teal },
  group: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#afc3ca', borderRadius: 14, padding: 13, gap: 13 },
  groupToggle: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  groupTitle: { color: ink, fontSize: 20, fontWeight: '800' },
  field: { gap: 5 }, label: { color: ink, fontSize: 17, fontWeight: '700' },
  input: { color: ink, fontSize: 21, minHeight: 52, borderWidth: 1.5, borderColor: '#4c6f79', borderRadius: 9,
    paddingHorizontal: 12, paddingVertical: 8 },
  chooser: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 52, paddingHorizontal: 11,
    paddingVertical: 8, borderColor: '#42747b', borderWidth: 1, backgroundColor: '#e5f1f1', borderRadius: 9 },
  chooserLabel: { color: ink, flex: 1, fontWeight: '700', fontSize: 17 },
  arrow: { color: teal, minWidth: 22, textAlign: 'center', fontSize: 22, fontWeight: '700' },
  compass:{width:22,height:22,position:'relative'},
  compassShaft:{position:'absolute',width:2,height:14,top:4,left:10,backgroundColor:teal},
  compassHead:{position:'absolute',width:9,height:9,left:6.5,top:4,borderTopWidth:2,borderLeftWidth:2,
    borderColor:teal,transform:[{rotate:'45deg'}]},
  status: { color: '#24574b', fontSize: 16, fontWeight: '700' },
  warning: { color: '#872c16', fontSize: 16, fontWeight: '700' },
  action: { backgroundColor: '#e5f1f1', borderColor: '#42747b', borderWidth: 1, borderRadius: 9, minHeight: 48,
    paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center', justifyContent: 'center' },
  compact: { flexGrow: 1, flexShrink: 1 }, actionText: { color: ink, textAlign: 'center', fontSize: 16, fontWeight: '800' },
  primary: { backgroundColor: teal, borderColor: teal, minHeight: 52 }, primaryText: { color: '#fff', fontSize: 18 },
  selected: { backgroundColor: '#d5ebe4', borderColor: teal, borderWidth: 2 }, dim: { opacity: 0.58 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch', gap: 7 },
  footer: { backgroundColor: '#fff', borderTopWidth: 1, borderColor: '#afc3ca' },
  footerInner: { width: '100%', maxWidth: 580, alignSelf: 'center', paddingHorizontal: 15, paddingVertical: 8, gap: 6 },
  scrim: { flex: 1, justifyContent: 'center', backgroundColor: '#102b3899', paddingHorizontal: 16 },
  sheet: { width: '100%', maxHeight: '85%', maxWidth: 460, alignSelf: 'center', padding: 12, gap: 8,
    backgroundColor: '#fff', borderRadius: 16 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  options: { flexGrow: 0 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 48, paddingHorizontal: 10,
    paddingVertical: 6, marginBottom: 4, borderWidth: 1, borderColor: '#afc3ca', borderRadius: 8 },
  choiceSelected: { backgroundColor: '#e6f2ed', borderColor: teal, borderWidth: 2 },
});
