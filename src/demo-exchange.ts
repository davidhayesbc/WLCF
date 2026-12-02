import { parseReading } from './model.ts';
import { detailGroups, detailWarning, type DetailField } from './visit-details.ts';
import { bundledStation, type Observation, type Visit } from './visits.ts';

const idPattern = /^[a-z0-9-]{8,80}$/;
export type RemoteProfile = { key: string; visit: Visit };
type DemoRecord = {
  schema: 1; id: string; date: string; time: string; source: Visit['source']; status: 'complete' | 'partial';
  readings: [string,string,string][];
};
const fields = detailGroups.flatMap<DetailField>(g => g.fields);
const dateField = fields.find(f => f.key === 'date')!;
const timeField = fields.find(f => f.key === 'time')!;
const validDate = (text: unknown) => typeof text === 'string' && !!text && !detailWarning(dateField, text) ? text : '';
const validTime = (text: unknown) => typeof text === 'string' && !!text && !detailWarning(timeField, text) ? text : '';
const numeric = (value: unknown): string => {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const s = String(value).trim();
  return s.length <= 32 && parseReading(s) !== null ? s : '';
};
const record = (depth: string, temperature: string, oxygen: string): Observation => ({ depth, temperature, oxygen, recorded: true });

export function makeDemoPayload(v: Visit): string | null {
  if (!v.station.bundledDemo || v.station.id !== bundledStation.id || v.station.packId !== bundledStation.packId
    || v.status === 'draft' || v.dateTimeIncomplete || !idPattern.test(v.id) || v.id.startsWith('sample-')) return null;
  const readings = v.observations.filter(o => o.recorded).flatMap((o): DemoRecord['readings'] => {
    const m = numeric(o.depth);
    const t = numeric(o.temperature);
    const d = numeric(o.oxygen);
    return m && Number(m.replace(',', '.')) >= 0 && (t || d) ? [[m, t, d]] : [];
  });
  if (!readings.length || readings.length > 300) return null;
  const safe: DemoRecord = { schema: 1, id: v.id, date: validDate(v.details.date?.trim() ?? ''),
    time: validTime(v.details.time?.trim() ?? ''), source: v.source, status: v.status, readings };
  return JSON.stringify(safe);
}

export function googleResult(raw: string): {status:string; actor?:string; samples?:unknown; limited?:boolean} {
  try {
    const decoded = JSON.parse(raw);
    if (decoded && typeof decoded.status === 'string') return decoded;
  } catch { /* native bounded text code */ }
  return { status: raw };
}

function nativeProfile(key: string, station: Visit['station'], date: string, time: string, observations: Observation[],
 source: Visit['source'], status: 'complete'|'partial'): RemoteProfile {
  return { key, visit: { schema: 1, id: key, station, details: { date, time },
    source, status, created: '', lastScreen: 'review', section: 0, cursor: 0, observations, location: 'none' } };
}

export function serialDate(value: unknown): string {
  if (typeof value !== 'number') return typeof value === 'string' ? validDate(value.trim()) : '';
  if (!Number.isFinite(value) || value < 1 || value > 100000) return '';
  return new Date(Date.UTC(1899, 11, 30) + Math.floor(value)*86400000).toISOString().slice(0,10);
}
export function serialTime(value: unknown): string {
  if (typeof value !== 'number') return typeof value === 'string' ? validTime(value.trim()) : '';
  if (!Number.isFinite(value) || value < 0 || value >= 1) return '';
  const sec = Math.min(86399, Math.round(value * 86400));
  return [Math.floor(sec/3600), Math.floor(sec/60)%60, sec%60].map(n=>String(n).padStart(2,'0')).join(':');
}

export function parseSamples(input: unknown): RemoteProfile[] {
  if (!Array.isArray(input)) return [];
  const profiles: RemoteProfile[] = [];
  const clean = (v: unknown, n: number) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0,n) : '';
  for (const sample of input.slice(0,32)) {
    if (!sample || typeof sample !== 'object') continue;
    if (sample.kind === 'app' && typeof sample.payload === 'string' && sample.payload.length < 24001) {
      try {
        const v: DemoRecord = JSON.parse(sample.payload);
        if (!v || v.schema !== 1 || !idPattern.test(v.id) || !Array.isArray(v.readings) || v.readings.length > 300
          || !['field','paper'].includes(v.source) || !['complete','partial'].includes(v.status)) continue;
        const o = sampleObservations(v.readings);
        if (o.length) profiles.push(nativeProfile('sample-app-' + v.id, { ...bundledStation, bundledDemo:false }, validDate(v.date), validTime(v.time), o, v.source, v.status));
      } catch { /* malformed rows are not visits */ }
    } else if (sample.kind === 'intake' && typeof sample.payload === 'string' && sample.payload.length <= 40000) {
      try {
        const v = JSON.parse(sample.payload);
        if (!v || typeof v.id !== 'string' || !idPattern.test(v.id) || !Array.isArray(v.station)
          || v.station.length !== 4 || !Array.isArray(v.observations) || v.observations.length > 300
          || !['field','paper'].includes(v.source) || !['complete','partial'].includes(v.status)
          || !validDate(v.date) || !validTime(v.time)) continue;
        const [organization,lake,name,id] = v.station.map((x: unknown) => clean(x,256));
        if (!(organization && lake && name && id)) continue;
        const observations: Observation[] = v.observations.flatMap((r: unknown) => {
          if (!Array.isArray(r) || r.length !== 4) return [];
          const measured = sampleObservations([r]);
          if (measured.length && r[3] === '') return measured;
          const depth = numeric(r[0]);
          if (!depth || Number(depth.replace(',', '.')) < 0 || r[1] !== '' || r[2] !== ''
            || (r[3] !== 'not-reached' && r[3] !== 'not-measured')) return [];
          return [{depth,temperature:'',oxygen:'',recorded:false,skipReason:r[3]}];
        });
        if (observations.some(o => o.recorded)) profiles.push(nativeProfile(
          'sample-intake-' + v.id, {...bundledStation, organization,lake,name,id,bundledDemo:false},
          v.date,v.time,observations,v.source,v.status));
      } catch { /* malformed rows are not visits */ }
    } else if (sample.kind === 'legacy' && Number.isInteger(sample.sampleId) && Array.isArray(sample.identity) && Array.isArray(sample.profile)) {
      const identity: unknown[] = sample.identity;
      const one = (i: number) => Array.isArray(identity[i]) ? identity[i][0] : undefined;
      if (clean(one(0), 40).toUpperCase() !== 'YOUR DATA') continue;
      const hdr = sample.profile[0];
      if (!Array.isArray(hdr) || !/depth/i.test(String(hdr[0])) || !/temp/i.test(String(hdr[1])) || !/(d\.o|oxygen)/i.test(String(hdr[2]))) continue;
      const lake = clean(one(1), 120);
      if (!lake) continue;
      const form = typeof sample.visitId === 'string' && idPattern.test(sample.visitId);
      const key = form ? 'sample-form-' + sample.visitId : 'sample-legacy-' + sample.sampleId;
      const obs = sampleObservations(sample.profile.slice(1,form ? 301 : 76));
      if (obs.length) profiles.push(nativeProfile(key, { ...bundledStation, id: key, lake, name: clean(one(2),120) || 'Station not listed', bundledDemo:false },
        serialDate(one(3)), serialTime(one(4)), obs, form && sample.source==='paper' ? 'paper' : 'field',
        form && sample.status==='partial' ? 'partial' : 'complete'));
    }
  }
  return Array.from(new Map(profiles.map(p => [p.key, p])).values());
}

/** Lake workbooks expose matching legacy and intake profiles, not standalone Demo Lake rows. */
export function samplesForLake(profiles: RemoteProfile[], name: string, setupKey: string, organization?: string): RemoteProfile[] {
  const compare = (text: string) => text.normalize('NFC').trim().toLowerCase();
  return profiles.filter(p => compare(p.visit.station.lake) === compare(name)
    && (p.key.startsWith('sample-legacy-') || p.key.startsWith('sample-form-') || (p.key.startsWith('sample-intake-') && !!organization
      && compare(p.visit.station.organization) === compare(organization))))
    .map(p => ({...p, visit: {...p.visit, station: {...p.visit.station, lake: name, lakeSetupKey: setupKey}}}));
}

function sampleObservations(rows: unknown[]): Observation[] {
  return rows.flatMap(r => {
    if (!Array.isArray(r)) return [];
    const depth = numeric(r[0]), t=numeric(r[1]), o=numeric(r[2]);
    return depth && Number(depth.replace(',', '.')) >= 0 && (t || o) ? [record(depth,t,o)] : [];
  });
}

export const sheetStatus: Record<string,string> = {
  prompt_closed:'Google closed the chooser. No confirmation was received.',
  prompt_missing:'Google did not return an authorization result.',
  no_selection:'Choose the configured Sheet in Google.',
  wrong_file:'That was not the configured Sheet.',
  not_native:'Use a native Google Sheet, not an Excel file.',
  not_editor:'An editor Google account is needed to send.',
  account_changed:'Choose the same Google account used to start this send. Nothing was rerouted.',
  account_unavailable:'Could not verify which Google account was selected.',
  sheet_access:'Google refused access. Check sharing and enable the Sheets, Drive and Picker APIs in the OAuth project.',
  sheet_conflict:'The demo destination has conflicting data. Nothing was overwritten.',
  sheet_size:'The demo workbook is too large to check safely.',
  sheet_busy:'Google is busy. Try again later.',
  sheet_unavailable:'Could not confirm the request. Check internet access or try again later.',
  not_found:'This Google account cannot find the configured Sheet.',
  authorization:'Google did not grant access. Check the test account and try again.',
  invalid:'The saved visit cannot be transferred in the demo format.',
  busy:'A Google check is already running.',
};
