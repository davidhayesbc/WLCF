import { observationState, samplingTimeStatus, type StationSnapshot, type Visit } from './visits.ts';
import { detailGroups, secchiAverage } from './visit-details.ts';

export type Destination = { provider: string; scope: string; season: string; revision: number; target: string; actor: string };
export type SyncState = 'waiting' | 'reconnect' | 'conflict' | 'delivered';
export type Submission = { id: string; route: Destination; payload: string };
export type SyncItem = Submission & { state: SyncState; attempts: number; retryAt: number };
export type DeliveryResult = SyncState;
export interface VisitProvider {
  send(submission: Submission): Promise<DeliveryResult>;
}
export interface SyncStore {
  list(): Promise<SyncItem[]>;
  update(row: SyncItem): Promise<void>;
}
export const sheetsProvider = 'google-sheets';
export const scopeFor = (s: StationSnapshot) => JSON.stringify([s.lakeSetupKey ?? s.packId, s.id]);
export const isActor = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
export const syncLabel: Record<SyncState,string> = {
  waiting: 'Saved on this phone · Waiting to sync',
  reconnect: 'Saved on this phone · Reconnect Google in Visit sync',
  conflict: 'Saved on this phone · Sheet needs review',
  delivered: 'Synced to Google Sheets',
};

export function prepareSubmission(v: Visit, route: Destination | undefined): Submission | undefined {
  if (!route || v.status === 'draft' || v.dateTimeIncomplete || samplingTimeStatus(v.details) !== 'complete' ||
    scopeFor(v.station) !== route.scope || v.details.date?.trim().slice(0,4) !== route.season) return;
  const observations = v.observations.flatMap(o => {
    const state = observationState(o);
    return state === 'unfinished' ? [] : [[o.depth.trim(),state === 'measured' ? o.temperature.trim() : '',
      state === 'measured' ? o.oxygen.trim() : '', state === 'skipped' ? o.skipReason ?? 'not-measured' : '']];
  });
  if (!observations.some(row => row[1] || row[2])) return;
  const fields = detailGroups.flatMap(g => g.fields.flatMap(f => v.details[f.key]?.trim()
    ? [[f.label, v.details[f.key]!]] : []));
  const average = secchiAverage(v.details);
  if (average !== null) fields.push(['Calculated Secchi average (m)',average]);
  const payload = JSON.stringify({ schema: 1, id: v.id, submissionRevision: 1,
    station: [v.station.organization, v.station.lake, v.station.name, v.station.id],
    protocol: [v.station.packId, String(v.station.packRevision), String(v.station.revision),
      v.station.protocolId, String(v.station.protocolRevision), v.station.timeZone],
    date: v.details.date!.trim(), time: v.details.time!.trim(), source: v.source,
    status: v.status, reason: v.reason ?? '', fields, observations });
  return { id: v.id, route: {...route}, payload };
}

/** One drain at a time. Persistence and transport stay behind separate interfaces. */
export function makeSyncRunner(store: SyncStore, providers: ReadonlyMap<string, VisitProvider>, active: () => boolean,
  online: () => Promise<boolean>, now: () => number = Date.now) {
  let running: Promise<void> | null = null;
  let rerun = false;
  let manual = false;
  return function run(force = false): Promise<void> {
    rerun = true; manual ||= force;
    if (running) return running;
    running = (async () => {
      while (rerun) {
        rerun = false;
        const retry = manual; manual = false;
        if (!active() || !await online()) continue;
        for (const row of await store.list()) {
          if (!active()) break;
          if (row.state !== 'waiting' || (!retry && row.retryAt > now())) continue;
          const provider = providers.get(row.route.provider);
          if (!provider) continue;
          const state = await provider.send(row).catch((): DeliveryResult => 'waiting');
          const attempts = Math.min(row.attempts + 1,20);
          await store.update({...row,state,attempts,retryAt:state === 'waiting'
            ? now()+Math.min(120000, 5000 * 2 ** Math.min(attempts - 1,5)) : 0});
        }
      }
    })().finally(() => { running = null; });
    return running;
  };
}

export function googleDelivery(status: string): DeliveryResult {
  if (status === 'delivered') return 'delivered';
  if (['invalid','sheet_conflict','sheet_size','wrong_file','not_native'].includes(status)) return 'conflict';
  if (['authorization','account_changed','account_unavailable','not_editor','not_found','sheet_access','reconnect'].includes(status)) return 'reconnect';
  return 'waiting';
}
