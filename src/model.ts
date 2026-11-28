import { validVisitDetails, type VisitDetails } from './visit-details.ts';

export const DEPTHS = [0, 1] as const;
export type DepthIndex = 0 | 1;
export type Reading = { temperature: string; oxygen: string };
export type Draft = {
  version: 1;
  stationId: 'TEST-DEMO-LAKE-DOCK';
  stationRevision: 1;
  step: DepthIndex;
  readings: [Reading, Reading];
  complete: boolean;
  details?: VisitDetails; // Older drafts have no visit details.
  simulation: 'none' | 'good' | 'weak' | 'unavailable';
};

export function newDraft(initials = '', sampling: Pick<VisitDetails, 'date' | 'time'> = {}): Draft {
  return {
    version: 1, stationId: 'TEST-DEMO-LAKE-DOCK', stationRevision: 1, step: 0,
    readings: [{ temperature: '', oxygen: '' }, { temperature: '', oxygen: '' }],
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
  if (draft.step === 0) return { ...draft, step: 1 };
  if (!draft.readings.every(canAdvance)) return null;
  return { ...draft, complete: true };
}

export function isDraft(value: unknown): value is Draft {
  if (!value || typeof value !== 'object') return false;
  const d = value as Draft;
  return d.version === 1 && d.stationId === 'TEST-DEMO-LAKE-DOCK' && d.stationRevision === 1 &&
    (d.details === undefined || validVisitDetails(d.details)) &&
    (d.step === 0 || d.step === 1) && typeof d.complete === 'boolean' &&
    ['none', 'good', 'weak', 'unavailable'].includes(d.simulation) &&
    Array.isArray(d.readings) && d.readings.length === 2 &&
    d.readings.every(r => r && typeof r.temperature === 'string' && typeof r.oxygen === 'string') &&
    (!d.complete || (d.step === 1 && d.readings.every(canAdvance)));
}
