import { validVisitDetails, type VisitDetails } from './visit-details.ts';

// The synthetic station protocol; tested against the bundled fixture.
export const DEPTHS = [0, 1, 2, 3, 4, 5] as const;
export type DepthIndex = number;
export const LAST_DEPTH_INDEX = DEPTHS.length - 1;
const blankReading = (): Reading => ({ temperature: '', oxygen: '' });
export type Reading = { temperature: string; oxygen: string };
export type Draft = {
  version: 2;
  stationId: 'TEST-DEMO-LAKE-DOCK';
  stationRevision: 1;
  step: DepthIndex;
  readings: Reading[];
  complete: boolean;
  details?: VisitDetails; // Older drafts have no visit details.
  simulation: 'none' | 'good' | 'weak' | 'unavailable';
};

export function newDraft(initials = '', sampling: Pick<VisitDetails, 'date' | 'time'> = {}): Draft {
  return {
    version: 2, stationId: 'TEST-DEMO-LAKE-DOCK', stationRevision: 1, step: 0,
    readings: DEPTHS.map(blankReading),
    details: { ...sampling, ...(initials ? { initials } : {}) }, complete: false, simulation: 'none',
  };
}

export function parseReading(text: string): number | null {
  const t = text.trim();
  if (!/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(t)) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export function canAdvance(reading: Reading): boolean {
  return parseReading(reading.temperature) !== null && parseReading(reading.oxygen) !== null;
}

export function editReading(draft: Draft, field: keyof Reading, value: string): Draft {
  const readings: Draft['readings'] = [...draft.readings];
  readings[draft.step] = { ...readings[draft.step], [field]: value };
  return { ...draft, readings, complete: false };
}

export function advance(draft: Draft): Draft | null {
  if (!canAdvance(draft.readings[draft.step])) return null;
  if (draft.step < LAST_DEPTH_INDEX) return { ...draft, step: draft.step + 1 };
  if (!draft.readings.every(canAdvance)) return null;
  return { ...draft, complete: true };
}

type DraftEnvelope = Omit<Draft, 'version'> & { version: 1 | 2 };

function hasProfile(d: DraftEnvelope, count: number): boolean {
  return d.stationId === 'TEST-DEMO-LAKE-DOCK' && d.stationRevision === 1 &&
    (d.details === undefined || validVisitDetails(d.details)) &&
    Number.isInteger(d.step) && d.step >= 0 && d.step < count && typeof d.complete === 'boolean' &&
    ['none', 'good', 'weak', 'unavailable'].includes(d.simulation) &&
    Array.isArray(d.readings) && d.readings.length === count &&
    d.readings.every(r => r && typeof r.temperature === 'string' && typeof r.oxygen === 'string') &&
    (!d.complete || (d.step === count - 1 && d.readings.every(canAdvance)));
}

export function isDraft(value: unknown): value is Draft {
  if (!value || typeof value !== 'object') return false;
  const d = value as Draft;
  return d.version === 2 && hasProfile(d, DEPTHS.length);
}

export function restoreDraft(value: unknown): Draft | null {
  if (isDraft(value)) return value;
  if (!value || typeof value !== 'object') return null;
  const old = value as DraftEnvelope;
  if (old.version !== 1 || !hasProfile(old, 2)) return null;
  // The first two protocol depths are unchanged. Keep their raw values and
  // unfinished position, or continue a previously completed short demo at 2 m.
  return {
    ...old,
    version: 2,
    step: old.complete ? 2 : old.step,
    complete: false,
    readings: [...old.readings, ...DEPTHS.slice(2).map(blankReading)],
  };
}
