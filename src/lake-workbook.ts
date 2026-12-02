import { stationPackKey, type StationPack } from './station-pack.ts';
import { scopeFor, sheetsProvider, type Destination } from './visit-sync.ts';
import type { StationSnapshot } from './visits.ts';

type LakeSetup = Extract<StationPack,{schemaVersion:3}>;

// Keep the existing v3 wire key so installed lake files need no edits.
export const lakeWorkbook = (pack?: StationPack) => pack?.schemaVersion === 3 ? pack.demoSheet : undefined;
export const lakeConsentScope = (pack: LakeSetup) => JSON.stringify(['lake-workbook', stationPackKey(pack)]);
export const lakeConsentSeason = '*';

export function lakeConsent(pack: LakeSetup, routes: Destination[]) {
  return routes.find(r => r.scope === lakeConsentScope(pack) && r.season === lakeConsentSeason
    && r.provider === sheetsProvider && r.target === lakeWorkbook(pack));
}

export function destinationFor(station: StationSnapshot, date: string | undefined, setups: StationPack[], routes: Destination[]) {
  const season = date?.trim().slice(0,4);
  if (!season || !/^(19|20|21)[0-9]{2}$/.test(season)) return undefined;
  const scope = scopeFor(station);
  if (station.lakeSetupKey) {
    const pack = setups.find((p): p is LakeSetup => p.schemaVersion === 3 && stationPackKey(p) === station.lakeSetupKey);
    // Do not quietly send a draft created for a different workbook. A newer
    // revision is fine only when the draft's snapshot was on that same revision.
    if (!pack || station.packId !== pack.packId || station.packRevision !== pack.revision) return undefined;
    const consent = lakeConsent(pack, routes);
    return consent && {...consent, scope, season};
  }
  return station.bundledDemo ? routes.find(r => r.scope === scope && r.season === season) : undefined;
}
