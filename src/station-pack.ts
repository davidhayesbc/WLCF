import { sandboxFileId } from './google-sandbox-input.ts';
import { optionsFor, type OptionKey } from './visit-details.ts';

/** The preview imports offline synthetic station references only. */
export const MAX_STATION_PACK_BYTES = 192 * 1024;
export type BrandingImage = { mimeType: 'image/png'; base64: string; alt?: string };
export type PackBranding = { accent?: string; logo?: BrandingImage; icon?: BrandingImage };
export type PackPin = { latitude: number; longitude: number; source: 'synthetic'; use: 'simulator-only' };
export type PackParameter = { id: 'temperature' | 'dissolvedOxygen'; unit: '°C' | 'mg/L' };
export type PackStation = {
  id: string;
  name: string;
  lake: string;
  revision: number;
  effectiveDate: string;
  timeZone: string;
  accessMode: 'dock' | 'boat' | 'shore';
  siteInstructions: string;
  pin: PackPin;
  buoyStatus: 'not-applicable' | 'present' | 'missing' | 'unknown' | 'displaced';
  buoyCheckedAt?: string;
  protocol: { id: string; revision: number; suggestedDepthsM: number[]; parameters: PackParameter[] };
};
type StationPackBase = {
  packId: string;
  revision: number;
  environment: 'test';
  synthetic: true;
  publishedAt: string;
  organization: { id: string; displayName: string };
  branding?: PackBranding;
  fieldOptions?: Partial<Record<OptionKey, string[]>>;
  stations: PackStation[];
};
export type LakeSetup = { id: string; name: string };
export type StationPack = StationPackBase & ({ schemaVersion: 1 | 2 } |
  { schemaVersion: 3; lake: LakeSetup; demoSheet: string });
export const stationPackKey = (pack: StationPack): string =>
  pack.schemaVersion === 3 ? `lake:${pack.organization.id}:${pack.lake.id}` : pack.organization.id;
export type StationPackErrorCode = 'too-large' | 'invalid-json' | 'unsupported' | 'not-test' |
  'unexpected-fields' | 'invalid-pack' | 'invalid-station' | 'duplicate-station' | 'invalid-sheet';
export type StationPackResult = { ok: true; pack: StationPack; brandingFallback: boolean }
  | { ok: false; code: StationPackErrorCode };

type ObjectValue = Record<string, unknown>;
const object = (value: unknown): value is ObjectValue =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value: ObjectValue, allowed: readonly string[]) => Object.keys(value).every(key => allowed.includes(key));
const text = (s: unknown, max: number): s is string => typeof s === 'string' && s.length > 0 &&
  s.length <= max && s.trim() === s && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s);
const id = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value);
const testId = (value: unknown): value is string => typeof value === 'string' && /^TEST-[A-Z0-9][A-Z0-9_-]{0,58}$/.test(value);
const revision = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
const finite = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const day = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const instant = (value: unknown): value is string => typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) &&
  day(value.slice(0, 10)) && Number.isFinite(Date.parse(value)) && value.slice(11, 19) === new Date(value).toISOString().slice(11, 19);
function validZone(value: unknown): value is string {
  if (!text(value, 80) || !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)+)$/.test(value)) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; }
  catch { return false; }
}
const optionKeys: OptionKey[] = ['windDirection', 'windSpeed', 'surface', 'airInstrument', 'anchored', 'ysiBarometerUnit'];

export function fitsStationPackBudget(source: string): boolean {
  if (source.length > MAX_STATION_PACK_BYTES) return false;
  let bytes = 0;
  for (const ch of source) {
    const cp = ch.codePointAt(0)!;
    bytes += cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    if (bytes > MAX_STATION_PACK_BYTES) return false;
  }
  return true;
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function boundedPng(source: string): boolean {
  if (source.length < 60 || source.length > 4 * Math.ceil(32768 / 3) ||
    source.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(source)) return false;
  const length = source.length / 4 * 3 - (source.endsWith('==') ? 2 : source.endsWith('=') ? 1 : 0);
  if (length > 32768) return false;
  const bytes = new Uint8Array(length);
  for (let i = 0, j = 0; i < source.length; i += 4, j += 3) {
    const a = alphabet.indexOf(source[i]), b = alphabet.indexOf(source[i+1]);
    const c = Math.max(0, alphabet.indexOf(source[i+2])), d = Math.max(0, alphabet.indexOf(source[i+3]));
    bytes[j] = (a << 2) | (b >> 4);
    if (j + 1 < length) bytes[j+1] = (b << 4) | (c >> 2);
    if (j + 2 < length) bytes[j+2] = (c << 6) | d;
  }
  if (![137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b)) return false;
  const u32 = (n: number) => (bytes[n] * 0x1000000) + (bytes[n+1] << 16) + (bytes[n+2] << 8) + bytes[n+3];
  let sawData = false;
  for (let i = 8; i + 12 <= length; ) {
    const size = u32(i); const end = i + 12 + size;
    if (end > length) return false;
    const kind = String.fromCharCode(...bytes.slice(i+4, i+8));
    if (i === 8) {
      if (kind !== 'IHDR' || size !== 13 || !finite(u32(i+8), 1, 256) || !finite(u32(i+12), 1, 256)) return false;
    } else if (!['PLTE', 'tRNS', 'IDAT', 'IEND'].includes(kind)) {
      // Do not render animated PNGs or compressed text/metadata embedded in imports.
      return false;
    }
    if (kind === 'IDAT') sawData = sawData || size > 0;
    if (kind === 'IEND') return sawData && size === 0 && end === length;
    i = end;
  }
  return false;
}
function brandingImage(value: unknown): BrandingImage | undefined {
  if (!object(value) || !keys(value, ['mimeType', 'base64', 'alt']) || value.mimeType !== 'image/png' ||
    typeof value.base64 !== 'string' || !boundedPng(value.base64)) return undefined;
  return { mimeType: 'image/png', base64: value.base64, ...(text(value.alt, 96) ? { alt: value.alt } : {}) };
}

function readStation(value: unknown): PackStation | null {
  if (!object(value) || !keys(value, ['id','name','lake','revision','effectiveDate','timeZone','accessMode',
    'siteInstructions','pin','buoyStatus','buoyCheckedAt','protocol'])) return null;
  const { id, name, lake, revision: rev, effectiveDate, timeZone, accessMode, siteInstructions,
    pin, buoyStatus, buoyCheckedAt, protocol } = value;
  if (!testId(id) || !text(name, 96) || !text(lake, 96) || !revision(rev) || !day(effectiveDate) || !validZone(timeZone)
    || (accessMode !== 'dock' && accessMode !== 'boat' && accessMode !== 'shore') || !text(siteInstructions, 1000)
    || (buoyStatus !== 'not-applicable' && buoyStatus !== 'present' && buoyStatus !== 'missing'
      && buoyStatus !== 'unknown' && buoyStatus !== 'displaced')
    || (buoyCheckedAt !== undefined && !day(buoyCheckedAt) && !instant(buoyCheckedAt))
    || !object(pin) || !keys(pin,['latitude','longitude','source','use']) ||
    !finite(pin.latitude,-90,90) || !finite(pin.longitude,-180,180) || pin.source !== 'synthetic' || pin.use !== 'simulator-only'
    || !object(protocol) || !keys(protocol, ['id','revision','suggestedDepthsM','parameters']) ||
    !testId(protocol.id) || !revision(protocol.revision)
    || !Array.isArray(protocol.suggestedDepthsM) || protocol.suggestedDepthsM.length < 1 || protocol.suggestedDepthsM.length > 100 ||
    !protocol.suggestedDepthsM.every((d, i, ds) => finite(d,0,1000) && (i === 0 || d > ds[i-1]))
    || !Array.isArray(protocol.parameters) || protocol.parameters.length !== 2) return null;
  const parameters = protocol.parameters;
  if (!parameters.every(p => object(p) && keys(p, ['id','unit']) &&
    ((p.id === 'temperature' && p.unit === '°C') || (p.id === 'dissolvedOxygen' && p.unit === 'mg/L'))) ||
    !parameters.some(p => p.id === 'temperature') || !parameters.some(p => p.id === 'dissolvedOxygen')) return null;
  return { id, name, lake, revision: rev, effectiveDate, timeZone, accessMode, siteInstructions,
    pin: { latitude: pin.latitude, longitude: pin.longitude, source: 'synthetic', use: 'simulator-only' }, buoyStatus,
    ...(buoyCheckedAt === undefined ? {} : { buoyCheckedAt }),
    protocol: { id: protocol.id, revision: protocol.revision, suggestedDepthsM: protocol.suggestedDepthsM,
      parameters: [{ id: 'temperature', unit: '°C' }, { id: 'dissolvedOxygen', unit: 'mg/L' }] } };
}

export function parseStationPack(source: string): StationPackResult {
  if (!fitsStationPackBudget(source)) return {ok:false,code:'too-large'};
  let raw: unknown;
  try { raw = JSON.parse(source.replace(/^\uFEFF/, '')); } catch { return {ok:false,code:'invalid-json'}; }
  if (!object(raw)) return {ok:false,code:'invalid-pack'};
  const schema = raw.schemaVersion;
  if (schema !== 1 && schema !== 2 && schema !== 3) return {ok:false,code:'unsupported'};
  if (raw.environment !== 'test' || raw.synthetic !== true) return {ok:false,code:'not-test'};
  if (!keys(raw, ['schemaVersion','packId','revision','environment','synthetic','publishedAt','stations',
    ...(schema !== 1 ? ['organization','branding','fieldOptions'] : []),
    ...(schema === 3 ? ['lake','demoSheet'] : [])])) return {ok:false,code:'unexpected-fields'};
  if (!id(raw.packId) || !revision(raw.revision) || !instant(raw.publishedAt) ||
    !Array.isArray(raw.stations) || raw.stations.length === 0 || raw.stations.length > 50) return {ok:false,code:'invalid-pack'};
  let organization = { id: `legacy:${raw.packId}`, displayName: 'Legacy test organization' };
  if (schema !== 1) {
    if (!object(raw.organization) || !keys(raw.organization, ['id','displayName']) ||
      !id(raw.organization.id) || !text(raw.organization.displayName, 96)) return {ok:false,code:'invalid-pack'};
    organization = { id: raw.organization.id, displayName: raw.organization.displayName };
  }
  let lake: LakeSetup | undefined;
  let demoSheet: string | null = null;
  if (schema === 3) {
    if (!object(raw.lake) || !keys(raw.lake, ['id','name']) || !id(raw.lake.id) || !text(raw.lake.name, 96))
      return {ok:false,code:'invalid-pack'};
    lake = { id: raw.lake.id, name: raw.lake.name };
    demoSheet = typeof raw.demoSheet === 'string' && raw.demoSheet.length <= 2048 ? sandboxFileId(raw.demoSheet) : null;
    if (!demoSheet) return {ok:false,code:'invalid-sheet'};
  }
  const stations: PackStation[] = [];
  for (const value of raw.stations) {
    if (lake && (!object(value) || Object.hasOwn(value, 'lake'))) return {ok:false,code:'invalid-station'};
    const station = readStation(lake && object(value) ? { ...value, lake: lake.name } : value);
    if (!station) return {ok:false,code:'invalid-station'};
    if (stations.some(s => s.id === station.id)) return {ok:false,code:'duplicate-station'};
    if (stations.some(s => s.protocol.id === station.protocol.id && s.protocol.revision === station.protocol.revision &&
      JSON.stringify(s.protocol) !== JSON.stringify(station.protocol))) return {ok:false,code:'invalid-station'};
    stations.push(station);
  }
  let branding: PackBranding | undefined;
  let brandingFallback = false;
  if (raw.branding !== undefined) {
    if (!object(raw.branding)) brandingFallback = true;
    else {
      if (!keys(raw.branding, ['logo','icon','accent'])) return {ok:false,code:'unexpected-fields'};
      for (const item of [raw.branding.logo, raw.branding.icon])
        if (object(item) && !keys(item, ['mimeType','base64','alt'])) return {ok:false,code:'unexpected-fields'};
      const logo = brandingImage(raw.branding.logo), icon = brandingImage(raw.branding.icon);
      const accent = typeof raw.branding.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.branding.accent)
        ? raw.branding.accent.toUpperCase() : undefined;
      brandingFallback = (raw.branding.logo !== undefined && !logo) || (raw.branding.icon !== undefined && !icon) ||
        (raw.branding.accent !== undefined && !accent);
      if (logo || icon || accent) branding = { ...(logo ? {logo} : {}), ...(icon ? {icon} : {}), ...(accent ? {accent} : {}) };
    }
  }
  let fieldOptions: StationPack['fieldOptions'];
  if (object(raw.fieldOptions)) {
    if (!keys(raw.fieldOptions, optionKeys)) return {ok:false,code:'unexpected-fields'};
    const options: NonNullable<StationPack['fieldOptions']> = {};
    for (const key of optionKeys) {
      const items = raw.fieldOptions[key];
      if (Array.isArray(items) && optionsFor(key, raw.fieldOptions) === items &&
        items.every(v => text(v, 40))) options[key] = [...items];
    }
    if (Object.keys(options).length) fieldOptions = options;
  }
  const common: StationPackBase = {packId:raw.packId, revision:raw.revision,
    environment:'test', synthetic:true, publishedAt:raw.publishedAt, organization,
    ...(branding ? {branding} : {}), ...(fieldOptions ? {fieldOptions} : {}), stations};
  return {ok:true, brandingFallback, pack: schema === 3
    ? {...common, schemaVersion:3, lake:lake!, demoSheet:demoSheet!}
    : {...common, schemaVersion:schema}};
}

/** v1 derives its organization. v3 derives each station's lake from the setup. */
export function encodeStationPack(pack: StationPack): string {
  if (pack.schemaVersion === 3) {
    const stations = pack.stations.map(({lake, ...station}) => station);
    return JSON.stringify({...pack, stations});
  }
  const {organization, ...rest} = pack;
  return JSON.stringify(pack.schemaVersion === 1 ? rest : pack);
}

export type StationPackChange = 'install' | 'unchanged' | 'older' | 'conflict';
export function compareStationPack(candidate: StationPack, current: StationPack | null): StationPackChange {
  if (!current || stationPackKey(candidate) !== stationPackKey(current)) return 'install';
  if (candidate.packId !== current.packId) return 'conflict';
  if (candidate.revision < current.revision) return 'older';
  if (candidate.revision === current.revision) return encodeStationPack(candidate) === encodeStationPack(current) ? 'unchanged' : 'conflict';
  // A new pack revision may keep a station or protocol revision, but not rewrite it.
  for (const incoming of candidate.stations) {
    const oldProtocols = current.stations.map(s => s.protocol).filter(p => p.id === incoming.protocol.id);
    if (oldProtocols.some(old => old.revision === incoming.protocol.revision &&
      JSON.stringify(old) !== JSON.stringify(incoming.protocol))) return 'conflict';
    const prior = current.stations.find(s => s.id === incoming.id);
    if (!prior) continue;
    if (incoming.revision < prior.revision) return 'older';
    const {protocol: nextProtocol, lake: nextLake, ...nextStation} = incoming;
    const {protocol: priorProtocol, lake: priorLake, ...priorStation} = prior;
    if (incoming.revision === prior.revision && (JSON.stringify(nextStation) !== JSON.stringify(priorStation) || (candidate.schemaVersion !== 3 && nextLake !== priorLake))) return 'conflict';
    if (nextProtocol.id === priorProtocol.id) {
      if (nextProtocol.revision < priorProtocol.revision) return 'older';
      if (nextProtocol.revision === priorProtocol.revision && JSON.stringify(nextProtocol) !== JSON.stringify(priorProtocol)) return 'conflict';
    }
    if (incoming.revision === prior.revision && (nextProtocol.id !== priorProtocol.id || nextProtocol.revision !== priorProtocol.revision)) return 'conflict';
  }
  return 'install';
}
