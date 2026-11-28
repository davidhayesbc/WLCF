import * as Location from 'expo-location';
import { Platform } from 'react-native';
import { fixQuality, type Fix, type Precision } from './location-model';

export type DeviceResult =
  | { state: 'fix'; fix: Fix }
  | { state: 'denied'; canAskAgain: boolean }
  | { state: 'unavailable' | 'cancelled' };

export interface LocationAdapter {
  check(signal: AbortSignal, onAcquiring: () => void): Promise<DeviceResult>;
}
const WINDOW_MS = 30_000;

export const deviceLocation: LocationAdapter = {
  async check(signal, onAcquiring) {
    if (signal.aborted) return { state: 'cancelled' };
    const permission = await Location.requestForegroundPermissionsAsync();
    if (signal.aborted) return { state: 'cancelled' };
    if (!permission.granted) return { state: 'denied', canAskAgain: permission.canAskAgain };
    const android = permission.android?.accuracy;
    const ios = permission.ios?.accuracy;
    const precision: Precision = Platform.OS === 'android'
      ? android === 'fine' ? 'precise' : android === 'coarse' ? 'approximate' : 'unknown'
      : ios === 'full' ? 'precise' : ios === 'reduced' ? 'approximate' : 'unknown';
    if (!(await Location.hasServicesEnabledAsync())) return { state: 'unavailable' };
    if (signal.aborted) return { state: 'cancelled' };

    return new Promise<DeviceResult>(resolve => {
      let subscription: Location.LocationSubscription | undefined;
      let done = false;
      let best: Fix | undefined;
      const finish = (result: DeviceResult) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        subscription?.remove();
        resolve(result);
      };
      const abort = () => finish({ state: 'cancelled' });
      const fail = () => finish({ state: 'unavailable' });
      const timer = setTimeout(() => {
        if (best && !['stale', 'invalid'].includes(fixQuality(best, Date.now()))) {
          finish({ state: 'fix', fix: best });
        } else fail();
      }, WINDOW_MS);
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) { abort(); return; }
      onAcquiring();
      if (done) return;
      void Location.watchPositionAsync(
        { accuracy: precision === 'approximate' ? Location.Accuracy.Balanced : Location.Accuracy.Highest,
          distanceInterval: 0, timeInterval: 1000, mayShowUserSettingsDialog: false },
        loc => {
          if (done) return;
          const incoming = loc.coords.accuracy;
          const fix: Fix = { latitude: loc.coords.latitude, longitude: loc.coords.longitude,
            timestamp: loc.timestamp, accuracy: incoming !== null && incoming >= 0 && Number.isFinite(incoming) ? incoming : null,
            precision };
          const quality = fixQuality(fix, Date.now());
          if (quality === 'invalid' || quality === 'stale') return;
          if (quality === 'usable' || quality === 'approximate') {
            finish({ state: 'fix', fix });
          } else if (!best || fix.timestamp >= best.timestamp) {
            best = fix;
          }
        }, fail,
      ).then(s => { if (done) s.remove(); else subscription = s; }, fail);
    });
  },
};
