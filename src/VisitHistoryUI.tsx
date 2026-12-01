import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { parseReading } from './model';
import { depthAxisTitle, profileAxisTitles, profileChart, type ProfileQuantity } from './profile-chart';
import { observationState, type Observation, type Visit } from './visits';

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dateLabel(date: string | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date?.trim() ?? '');
  if (!match) return 'Date unknown';
  const year = +match[1], month = +match[2], day = +match[3];
  const checked = new Date(date!.trim());
  if (!Number.isFinite(checked.valueOf()) || checked.getUTCFullYear() !== year ||
    checked.getUTCMonth() + 1 !== month || checked.getUTCDate() !== day) return 'Date unknown';
  return `${months[month - 1]} ${day}, ${year}`;
}

function timeLabel(time: string | undefined): string | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(time?.trim() ?? '');
  if (!match) return null;
  const h = +match[1];
  return `${h % 12 || 12}:${match[2]}${match[3] && match[3] !== '00' ? ':' + match[3] : ''} ${h < 12 ? 'a.m.' : 'p.m.'}`;
}

function badges(visit: Visit, remote: boolean): string[] {
  return [...(visit.status === 'partial' ? ['Partial'] : []),
    ...(visit.source === 'paper' ? ['From paper'] : []), ...(remote ? ['Sheet sample'] : [])];
}

function Badges({ values }: { values: string[] }) {
  if (values.length === 0) return null;
  return <View style={styles.badges}>
    {values.map(value => <Text key={value} style={[styles.badge, value === 'Partial' && styles.partial]}>{value}</Text>)}
  </View>;
}

function VisitRow({ visit, remote, open }: { visit: Visit; remote: boolean; open: (v: Visit) => void }) {
  const date = dateLabel(visit.details.date), time = timeLabel(visit.details.time);
  const tags = badges(visit, remote);
  return <Pressable accessibilityRole="button" onPress={() => open(visit)}
    accessibilityLabel={[date, time, visit.station.name, ...tags].filter(Boolean).join(', ')}
    style={({ pressed }) => [styles.visitRow, pressed && styles.pressed]}>
    <View style={styles.rowContent}>
      <Text style={styles.date}>{date}</Text>
      <Text style={styles.body}>{visit.station.name}{time ? ` · ${time}` : ''}</Text>
      <Badges values={tags} />
    </View>
    <Text style={styles.chevron} accessibilityElementsHidden importantForAccessibility="no">›</Text>
  </Pressable>;
}

export function VisitHistoryList({ localRows, remoteRows, onLocal, onRemote }: {
  localRows: Visit[]; remoteRows: Visit[]; onLocal: (v: Visit) => void; onRemote: (v: Visit) => void;
}) {
  return <>
    <Text accessibilityRole="header" style={styles.heading}>Saved on this phone</Text>
    {localRows.length === 0 && <Text style={styles.body}>No visits saved for this lake yet.</Text>}
    {localRows.map(visit => <VisitRow key={visit.id} visit={visit} remote={false} open={onLocal} />)}
    {remoteRows.length > 0 && <>
      <Text accessibilityRole="header" style={styles.heading}>Samples from the Sheet</Text>
      {remoteRows.map(visit => <VisitRow key={visit.id} visit={visit} remote open={onRemote} />)}
    </>}
  </>;
}

function ProfileChart({ rows }: { rows: Observation[] }) {
  const [quantity, setQuantity] = useState<ProfileQuantity>('temperature');
  const { fontScale } = useWindowDimensions();
  const chart = profileChart(rows.filter(o=>observationState(o)==='measured'), quantity);
  const tickScale = Math.min(fontScale, 1.6);
  return <>
    <View style={styles.segment} accessibilityRole="tablist">
      {(['temperature', 'oxygen'] as const).map(key => <Pressable
        key={key} accessibilityRole="tab" accessibilityState={{ selected: quantity === key }}
        accessibilityLabel={profileAxisTitles[key]} onPress={() => setQuantity(key)}
        style={({ pressed }) => [styles.segmentOption, quantity === key && styles.selected, pressed && styles.pressed]}>
        <Text style={[styles.segmentLabel, quantity === key && styles.selectedLabel]}>
          {key === 'temperature' ? 'Temperature' : 'Oxygen'}
        </Text>
      </Pressable>)}
    </View>
    {chart ? <View style={styles.card} accessible accessibilityLabel={
      `${profileAxisTitles[quantity]} by depth in metres. ${chart.count} samples. Surface at the top. Exact readings are below.`
    }>
      <Text style={styles.chartAxis}>{depthAxisTitle} ↓</Text>
      <View style={styles.chartLayout}>
        <View style={{ width: Math.min(75, 44 * fontScale), height: 180 }}>
          {chart.depthTicks.map(tick => <Text key={tick.label} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.6}
            style={[styles.chartTick, styles.depthTick, { top: `${tick.position}%`, marginTop: -10 * tickScale }]}>{tick.label}</Text>)}
        </View>
        <View style={styles.chartColumn}>
          <View style={styles.chart}>
            {chart.depthTicks.map(tick => <View key={tick.label} style={[styles.gridLine, { top: `${tick.position}%` }]} />)}
            {chart.measurementTicks.map(tick => <View key={tick.label} style={[styles.tickMark, { left: `${tick.position}%` }]} />)}
            {chart.points.map(p => <View key={p.key} style={[styles.dot, p.count > 1 && styles.ring, {
              left: `${p.left}%`, top: `${p.top}%`
            }]} />)}
          </View>
          <View style={{ height: 20 * tickScale + 5 }}>
            {chart.measurementTicks.map(tick => <Text key={tick.label} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.6}
              style={[styles.chartTick, styles.measurementTick, { left: `${tick.position - 14}%` }]}>{tick.label}</Text>)}
          </View>
        </View>
      </View>
      <Text style={[styles.chartAxis, styles.xAxis]}>{profileAxisTitles[quantity]}</Text>
      {chart.points.some(point => point.count > 1) && <Text style={styles.meta}>Ring = overlapping readings.</Text>}
    </View> : <Text accessibilityLiveRegion="polite" style={styles.body}>No measurements for this view. See the exact readings below.</Text>}
  </>;
}

type DisplayObservation = Observation & { skipReason?: 'not-reached' | 'not-measured' };

function ReadingTable({ rows }: { rows: DisplayObservation[] }) {
  const repeats = new Map<number | string, number>();
  const { fontScale, width } = useWindowDimensions();
  const wide = width / Math.max(1, fontScale) >= 340;
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.heading}>Readings table</Text>
    {rows.length === 0 && <Text style={styles.body}>No readings.</Text>}
    {rows.length > 0 && wide && <View style={[styles.tableRow, styles.labels]} accessible
      accessibilityLabel="Columns: depth in metres, temperature in degrees Celsius, dissolved oxygen in milligrams per litre">
      <Text style={[styles.colDepth, styles.tableLabel]}>Depth (m)</Text>
      <Text style={[styles.colMetric, styles.tableLabel]}>Temp. (°C)</Text>
      <Text style={[styles.colMetric, styles.tableLabel]}>DO (mg/L)</Text>
    </View>}
    {rows.map((row, index) => {
      const key = parseReading(row.depth) ?? row.depth;
      const ordinal = (repeats.get(key) ?? 0) + 1;
      repeats.set(key, ordinal);
      const depth = row.depth.trim() || 'Unknown';
      const temperature = row.temperature.trim(), oxygen = row.oxygen.trim();
      const state = !temperature && !oxygen ? (row.skipReason === 'not-reached' ? 'Not reached' : 'Not measured') : null;
      const description = [
        depth === 'Unknown' ? 'Depth not recorded' : `${depth} metres`,
        ordinal > 1 ? `repeat ${ordinal}` : null, state,
        temperature ? `Temperature ${temperature} degrees Celsius` : 'Temperature not measured',
        oxygen ? `Dissolved oxygen ${oxygen} milligrams per litre` : 'Dissolved oxygen not measured',
      ].filter(Boolean).join('. ');
      return <View key={index} style={styles.reading} accessible accessibilityLabel={description}>
        <View style={wide ? styles.tableRow : styles.stacked}>
          <View style={wide ? styles.colDepth : undefined}>
            <Text style={styles.depthValue}>{depth}{!wide && depth !== 'Unknown' ? ' m' : ''}</Text>
            {ordinal > 1 && <Text style={styles.meta}>Repeat {ordinal}</Text>}
          </View>
          <Text style={[wide && styles.colMetric, styles.tableValue]}>{wide ? temperature || '—' : `Temperature: ${temperature ? temperature + ' °C' : 'Not measured'}`}</Text>
          <Text style={[wide && styles.colMetric, styles.tableValue]}>{wide ? oxygen || '—' : `Dissolved oxygen: ${oxygen ? oxygen + ' mg/L' : 'Not measured'}`}</Text>
        </View>
        {state && <Text style={styles.meta}>{state}</Text>}
      </View>;
    })}
    {wide && rows.some(r => !r.temperature.trim() || !r.oxygen.trim()) && <Text style={styles.meta}>— = not measured.</Text>}
  </View>;
}

export function VisitProfileUI({ visit, remote }: { visit: Visit; remote: boolean }) {
  const rows = visit.observations.filter(row => row.recorded);
  const date = dateLabel(visit.details.date), time = timeLabel(visit.details.time);
  return <>
    <View style={styles.profileIdentity}>
      <Text accessibilityRole="header" style={styles.heading}>{visit.station.lake}</Text>
      <Text style={styles.body}>{visit.station.name}</Text>
      <Text style={styles.date}>{date}</Text>
      <Text style={styles.meta}>{time ?? 'Time not recorded'} · {remote ? 'Read only' : 'Saved on this phone'}</Text>
      <Badges values={badges(visit, remote)} />
    </View>
    <ProfileChart key={visit.id} rows={rows} />
    <ReadingTable rows={rows} />
  </>;
}

const INK = '#102b38', TEAL = '#005d58';
const styles = StyleSheet.create({
  heading: { color: INK, fontSize: 22, fontWeight: '800' },
  date: { color: INK, fontSize: 21, fontWeight: '800', fontVariant: ['tabular-nums'] },
  body: { color: INK, fontSize: 17 },
  meta: { color: '#36565a', fontSize: 15 },
  visitRow: { minHeight: 56, backgroundColor: '#fff', borderWidth: 1, borderColor: '#9db8b8', borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 11, flexDirection: 'row', gap: 10, alignItems: 'center' },
  rowContent: { flex: 1, gap: 5 },
  chevron: { fontSize: 27, color: TEAL, fontWeight: '800' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  badge: { color: '#124d44', backgroundColor: '#e8f2eb', alignSelf: 'flex-start', paddingHorizontal: 8,
    paddingVertical: 3, borderRadius: 6, fontSize: 14, fontWeight: '700' },
  partial: { color: '#654200', backgroundColor: '#fff2d4' },
  profileIdentity: { gap: 5 },
  pressed: { opacity: .68 },
  segment: { flexDirection: 'row', gap: 4, borderWidth: 1, borderColor: '#94b3b1', borderRadius: 12, padding: 4, backgroundColor: '#e8f2ef' },
  segmentOption: { flex: 1, minHeight: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center', padding: 6 },
  segmentLabel: { color: TEAL, fontSize: 16, textAlign: 'center', fontWeight: '800' },
  selected: { backgroundColor: TEAL },
  selectedLabel: { color: '#fff' },
  card: { backgroundColor: '#fff', borderRadius: 14, borderColor: '#afc3ca', borderWidth: 1, padding: 14, gap: 10 },
  chartAxis: { fontSize: 15, color: INK, fontWeight: '700' },
  chartLayout: { flexDirection: 'row' },
  chartColumn: { flex: 1 },
  chart: { height: 180, borderLeftWidth: 1, borderBottomWidth: 1, borderColor: '#42747b' },
  chartTick: { position: 'absolute', color: INK, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'], includeFontPadding: false },
  depthTick: { left: 0, right: 7, textAlign: 'right' },
  measurementTick: { top: 5, width: '28%', textAlign: 'center' },
  tickMark: { position: 'absolute', bottom: 0, width: 1, height: 5, backgroundColor: '#42747b' },
  xAxis: { textAlign: 'center' },
  gridLine: { position: 'absolute', width: '100%', height: 1, backgroundColor: '#a4c0b7' },
  dot: { position: 'absolute', width: 10, height: 10, marginLeft: -5, marginTop: -5, backgroundColor: TEAL, borderRadius: 8 },
  ring: { width: 16, height: 16, marginLeft: -8, marginTop: -8, borderWidth: 2, borderColor: TEAL, backgroundColor: '#fff' },
  reading: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#a4bdbd', paddingTop: 7, gap: 4 },
  tableRow: { flexDirection: 'row', gap: 7, alignItems: 'baseline' },
  stacked: { gap: 3 },
  labels: { backgroundColor: '#edf5f1', borderRadius: 6, paddingVertical: 6 },
  colDepth: { flex: 1.15, minWidth: 0 },
  colMetric: { flex: 1, minWidth: 0, textAlign: 'right' },
  tableLabel: { color: '#25484b', fontSize: 14, fontWeight: '800' },
  depthValue: { color: INK, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  tableValue: { color: INK, fontSize: 16, fontVariant: ['tabular-nums'] },
});
