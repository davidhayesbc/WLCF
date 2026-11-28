export type Precision = 'precise' | 'approximate' | 'unknown';
export type Fix = {
  latitude: number;
  longitude: number;
  timestamp: number;
  accuracy: number | null;
  precision: Precision;
};

export type Quality = 'usable' | 'weak' | 'approximate' | 'stale' | 'invalid';
export const MAX_AGE_MS = 15_000;
export const DEMO_ACCURACY_M = 35;

export function fixQuality(fix: Fix, now: number): Quality {
  if (!Number.isFinite(fix.latitude) || Math.abs(fix.latitude) > 90 ||
      !Number.isFinite(fix.longitude) || Math.abs(fix.longitude) > 180 ||
      !Number.isFinite(fix.timestamp) || fix.timestamp > now) return 'invalid';
  if (now - fix.timestamp > MAX_AGE_MS) return 'stale';
  if (fix.precision === 'approximate') return 'approximate';
  if (fix.precision !== 'precise' || fix.accuracy === null || !Number.isFinite(fix.accuracy) ||
      fix.accuracy < 0 || fix.accuracy > DEMO_ACCURACY_M) return 'weak';
  return 'usable';
}

export function simulateFix(kind: 'good' | 'weak' | 'unavailable', now: number): Fix | null {
  if (kind === 'unavailable') return null;
  return { latitude: 0.00012, longitude: 0.00008, timestamp: now, accuracy: kind === 'good' ? 8 : 95, precision: 'precise' };
}

export function distanceMetres(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) *
    Math.sin((b.longitude - a.longitude) * rad / 2) ** 2;
  return 6371008.8 * 2 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}
