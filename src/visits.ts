import { parseReading, restoreDraft, type Draft } from './model.ts';
import { detailGroups, detailWarning, samplingDefaults, validVisitDetails, type DetailField, type VisitDetails } from './visit-details.ts';

export type StationSnapshot = {
  organization: string; packId: string; packRevision: number;
  id: string; revision: number; lake: string; name: string; timeZone: string;
  accessMode: string; siteInstructions: string; buoyStatus: string;
  protocolId: string; protocolRevision: number; depths: number[];
  fieldOptions?: unknown; lakeSetupKey?: string; bundledDemo: boolean;
};
export type SkipReason = 'not-reached' | 'not-measured';
export type Observation = { depth: string; temperature: string; oxygen: string; recorded: boolean; skipReason?: SkipReason };
export type ObservationState = 'measured' | 'skipped' | 'unfinished';
export const skipReasonLabel: Record<SkipReason, string> = {
  'not-reached': 'Not reached',
  'not-measured': 'Not measured',
};
export function observationState(o: Observation): ObservationState {
  return !o.recorded ? 'unfinished'
    : parseReading(o.temperature) !== null || parseReading(o.oxygen) !== null ? 'measured' : 'skipped';
}
export function summarizeObservations(observations: Observation[]) {
  const counts = { measured: 0, skipped: 0, unfinished: 0 };
  observations.forEach(o => counts[observationState(o)]++);
  return counts;
}
const timeFields = detailGroups[0].fields.filter(f => f.key === 'date' || f.key === 'time');
export function samplingTimeStatus(details: VisitDetails): 'complete' | 'missing' | 'invalid' {
  if (timeFields.some(field => detailWarning(field as DetailField, details[field.key] ?? ''))) return 'invalid';
  return timeFields.every(field => !!details[field.key]?.trim()) ? 'complete' : 'missing';
}
export type Visit = {
  schema: 1; id: string; created: string; station: StationSnapshot;
  source: 'field' | 'paper'; lastScreen: 'details' | 'depth' | 'review';
  section: number; cursor: number; observations: Observation[]; details: VisitDetails;
  location: 'none' | 'good' | 'weak' | 'unavailable';
  status: 'draft' | 'complete' | 'partial'; finished?: string; reason?: string; dateTimeIncomplete?: boolean;
};

export const bundledStation: StationSnapshot = {
  organization: 'Whistler Lakes Conservation Foundation', packId: 'wlcf-sandbox-demo', packRevision: 1,
  id: 'TEST-DEMO-LAKE-DOCK', revision: 1, lake: 'Demo Lake', name: 'Demo Dock', timeZone: 'America/Vancouver',
  accessMode: 'dock', siteInstructions: 'Fictional dock. Rehearse on shore. Do not travel to the demo pin.',
  buoyStatus: 'not applicable', protocolId: 'TEST-DEMO-PROFILE', protocolRevision: 1,
  depths: [0, 1, 2, 3, 4, 5], bundledDemo: true,
};

const blank = (m: number): Observation => ({ depth: String(m), temperature: '', oxygen: '', recorded: false });

export function newVisit(id: string, station: StationSnapshot, source: Visit['source'], initials: string, now: Date): Visit {
  return { schema: 1, id, station, source, section: 0, cursor: 0, observations: station.depths.map(blank),
    details: { ...(source === 'field' ? samplingDefaults(now, station.timeZone) : {}), ...(initials ? { initials } : {}) },
    location: 'none', status: 'draft', lastScreen: 'details', created: now.toISOString() };
}

export function validObservation(obs: Observation): boolean {
  const depth = parseReading(obs.depth);
  return depth !== null && depth >= 0 && [obs.temperature, obs.oxygen].every(v => !v.trim() || parseReading(v) !== null);
}

function resolvedAt(v: Visit, observation: Observation, advance: boolean) {
  const observations = v.observations.map((o, i) => i === v.cursor ? observation : o);
  return { ...v, observations,
    cursor: advance ? Math.min(v.cursor + 1, observations.length - 1) : v.cursor,
    lastScreen: advance && v.cursor + 1 === observations.length ? 'review' : 'depth',
  } satisfies Visit;
}

export function recordObservation(v: Visit, advance = true): Visit | null {
  const obs = v.observations[v.cursor];
  if (!obs || !validObservation(obs) ||
    (parseReading(obs.temperature) === null && parseReading(obs.oxygen) === null)) return null;
  const { skipReason: _skip, ...measured } = obs;
  return resolvedAt(v, { ...measured, recorded: true }, advance);
}

export function skipObservation(v: Visit, reason: SkipReason, advance = true): Visit | null {
  const obs = v.observations[v.cursor];
  if (!obs || obs.temperature.trim() || obs.oxygen.trim() || !validObservation(obs)) return null;
  return resolvedAt(v, { ...obs, temperature: '', oxygen: '', recorded: true, skipReason: reason }, advance);
}

/** Explicit shortcut for the suggested depths below today's bottom. Never discards input or changes measured depths. */
export function skipRemainingDeeper(v: Visit): Visit | null {
  const bottom = parseReading(v.details.lakeDepth ?? '');
  if (bottom === null || bottom < 0) return null;
  const tail = v.observations.slice(v.cursor);
  if (!tail.length || !tail.every(o => {
    const d = parseReading(o.depth);
    return d !== null && d > bottom && observationState(o) === 'unfinished' && !o.temperature.trim() && !o.oxygen.trim();
  })) return null;
  return { ...v, lastScreen: 'review', observations: [
    ...v.observations.slice(0, v.cursor),
    ...tail.map(o => ({ ...o, temperature: '', oxygen: '', recorded: true, skipReason: 'not-reached' as const })),
  ] };
}

export function finishVisit(v: Visit, status: 'complete' | 'partial', now: Date, reason?: string, acceptUnknownTime = false): Visit | null {
  const counts = summarizeObservations(v.observations);
  const sampling = samplingTimeStatus(v.details);
  if (v.status !== 'draft' || (status === 'partial' && !reason?.trim()) || !counts.measured
    || (status === 'complete' && (counts.unfinished || v.observations.some(o => !validObservation(o))))
    || sampling === 'invalid' || (sampling === 'missing' && !acceptUnknownTime)) return null;
  return { ...v, status, finished: now.toISOString(), ...(reason ? { reason: reason.trim() } : {}),
    ...(sampling === 'missing' ? { dateTimeIncomplete: true } : {}) };
}

export function fromLegacy(raw: unknown): Visit | null {
  const restored = restoreDraft(raw);
  if (!restored) return null;
  const original = raw as Omit<Draft, 'version'> & { version: number };
  const migrated = newVisit('legacy-demo-v1', bundledStation, 'field', '', new Date(0));
  const complete = original.complete;
  const readings = complete ? original.readings : restored.readings;
  return { ...migrated, details: restored.details ?? {}, lastScreen: 'depth', cursor: complete ? readings.length - 1 : restored.step,
    observations: readings.map((r, i) => ({ ...blank(bundledStation.depths[i]), ...r,
      recorded: complete || (i < restored.step && !!(r.temperature || r.oxygen)) })),
    status: complete ? 'complete' : 'draft', location: restored.simulation,
    ...(complete ? { finished: migrated.created } : {}) };
}

const isStr = (x: unknown, max = 512): x is string => typeof x === 'string' && x.length <= max;
export function readVisit(payload: string): Visit {
  const v: Visit = JSON.parse(payload);
  if (!v || v.schema !== 1 || !isStr(v.id, 90) || !v.station || !isStr(v.station.id, 120)
    || !isStr(v.station.lake, 160) || !isStr(v.station.name, 160) || !Array.isArray(v.station.depths)
    || !['field', 'paper'].includes(v.source) || !['details', 'depth', 'review'].includes(v.lastScreen)
    || !['draft', 'complete', 'partial'].includes(v.status) || !validVisitDetails(v.details)
    || !Array.isArray(v.observations) || !v.observations.length || v.observations.length > 300
    || !v.observations.every(o => o && isStr(o.depth, 32) && isStr(o.temperature, 32) && isStr(o.oxygen, 32)
      && typeof o.recorded === 'boolean' && (o.skipReason === undefined ||
        ((o.skipReason === 'not-reached' || o.skipReason === 'not-measured') && o.recorded && !o.temperature.trim() && !o.oxygen.trim())))
    || (v.dateTimeIncomplete !== undefined && typeof v.dateTimeIncomplete !== 'boolean')
    || !Number.isInteger(v.cursor) || !v.observations[v.cursor] || !Number.isInteger(v.section) || v.section < 0 || v.section > 2)
    throw new Error('Unreadable visit');
  return v;
}

export function sortedHistory(visits: Visit[]): Visit[] {
  const key = (v: Visit) => (v.details.date ?? '') + (v.details.time ?? '');
  return [...visits].sort((a, b) => key(b).localeCompare(key(a)) || b.created.localeCompare(a.created));
}

export function newVisitId(): string {
  // React Native/Hermes need not expose Web Crypto. This is a local demo ID, not a secret.
  const random = Array.from({ length: 4 }, () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0')).join('');
  return Date.now().toString(36) + '-' + random;
}
