import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { SQLiteDatabase } from 'expo-sqlite';
import { compareStationPack, encodeStationPack, fitsStationPackBudget, MAX_STATION_PACK_BYTES, parseStationPack, stationPackKey } from '../src/station-pack.ts';
import { installStationPack, loadLakeSetups, loadStationPack } from '../src/station-pack-storage.ts';

const legacy = readFileSync(new URL('../fixtures/test-station-pack.json', import.meta.url), 'utf8');
const alpine = readFileSync(new URL('../design/fixtures/test-branded-organization-pack.json', import.meta.url), 'utf8');
const wlcf = readFileSync(new URL('../design/fixtures/test-wlcf-organization-pack.json', import.meta.url), 'utf8');
const parse = (source: string) => {
  const result = parseStationPack(source);
  assert(result.ok, JSON.stringify(result));
  return result;
};
const change = (source: string, mutator: (x: any) => void) => {
  const json = JSON.parse(source);
  mutator(json);
  return JSON.stringify(json);
};
const rejected = (source: string, code: string) => assert.deepEqual(parseStationPack(source), {ok:false,code});

test('both public test organization fixtures and the old unbranded fixture import', () => {
  assert.equal(parse(alpine).pack.organization.id, 'test-alpine-lakes-network');
  assert.equal(parse(wlcf).pack.branding?.logo?.mimeType, 'image/png');
  assert.equal(parse(wlcf).brandingFallback, false);
  const old = parse(legacy).pack;
  assert.equal(old.organization.id, 'legacy:wlcf-sandbox-demo');
  assert.equal(old.branding, undefined);
  assert.deepEqual(parse(encodeStationPack(old)).pack, old);
});
test('rejects oversized UTF-8 before parsing, permits a BOM, and isolates malformed data', () => {
  assert(!fitsStationPackBudget('é'.repeat(MAX_STATION_PACK_BYTES / 2 + 1)));
  rejected(' '.repeat(MAX_STATION_PACK_BYTES + 1), 'too-large');
  assert.equal(parse('\ufeff' + legacy).pack.revision, 1);
  rejected('{', 'invalid-json');
  rejected(JSON.stringify({ schemaVersion: 4 }), 'unsupported');
});
test('rejects production, non-test station identity, unsafe pin, and storage settings', () => {
  rejected(change(wlcf, x => { x.environment = 'production'; }), 'not-test');
  rejected(change(wlcf, x => { x.synthetic = false; }), 'not-test');
  rejected(change(wlcf, x => { x.stations[0].id = 'REAL-LAKE'; }), 'invalid-station');
  rejected(change(wlcf, x => { x.stations[0].pin.use = 'navigation'; }), 'invalid-station');
  rejected(change(wlcf, x => { x.demoSheet = 'fake-workbook-id'; }), 'unexpected-fields');
  rejected(change(wlcf, x => { x.stations[0].protocol.provider = 'Google Sheets'; }), 'invalid-station');
  rejected(change(wlcf, x => { x.branding.logo.url = 'https://example.test'; }), 'unexpected-fields');
});
test('rejects duplicate stations, invalid timezone, out-of-bounds coordinates and invalid protocol', () => {
  rejected(change(alpine, x => { x.stations.push(x.stations[0]); }), 'duplicate-station');
  rejected(change(alpine, x => { x.stations[0].timeZone = 'Not/A-Zone'; }), 'invalid-station');
  rejected(change(alpine, x => { x.stations[0].pin.latitude = 90.01; }), 'invalid-station');
  rejected(change(alpine, x => { x.stations[0].protocol.suggestedDepthsM = [0, 1, 1]; }), 'invalid-station');
  rejected(change(alpine, x => { x.stations[0].protocol.parameters[0].unit = 'F'; }), 'invalid-station');
});
test('optional invalid branding falls back without accepting remote or executable images', () => {
  const result = parse(change(wlcf, x => { x.branding.logo.base64 = 'PHN2Zz4='; x.branding.accent = 'url(https://example.test)'; }));
  assert(result.brandingFallback);
  assert.equal(result.pack.branding, undefined);
});
test('invalid option lists fall back but valid organization options are kept', () => {
  const result = parse(change(wlcf, x => { x.fieldOptions.windDirection = ['Other']; x.fieldOptions.surface = ['Smooth water']; }));
  assert.equal(result.pack.fieldOptions?.windDirection, undefined);
  assert.deepEqual(result.pack.fieldOptions?.surface, ['Smooth water']);
});
test('packs are namespaced and immutable; station and protocol edits require revision bumps', () => {
  const first = parse(wlcf).pack;
  assert.equal(compareStationPack(parse(alpine).pack, first), 'install');
  assert.equal(compareStationPack(parse(wlcf).pack, first), 'unchanged');
  assert.equal(compareStationPack(parse(change(wlcf, x => { x.organization.displayName = 'Different'; })).pack, first), 'conflict');
  const newer = parse(change(wlcf, x => { x.revision = 2; })).pack;
  assert.equal(compareStationPack(first, newer), 'older');
  assert.equal(compareStationPack(parse(change(wlcf, x => { x.revision = 2; x.stations[0].siteInstructions = 'New instruction'; })).pack, first), 'conflict');
  const protocol = change(wlcf, x => { x.revision = 2; x.stations[0].revision = 2; x.stations[0].protocol.suggestedDepthsM = [0, 0.5]; });
  assert.equal(compareStationPack(parse(protocol).pack, first), 'conflict');
  assert.equal(compareStationPack(parse(change(protocol, x => { x.stations[0].protocol.revision = 2; })).pack, first), 'install');
});

function database() {
  const sqlite = new DatabaseSync(':memory:');
  const shim = {
    async execAsync(query: string) { sqlite.exec(query); },
    async getAllAsync(query: string, ...params: string[]) { return sqlite.prepare(query).all(...params); },
    async getFirstAsync(query: string, ...params: string[]) { return sqlite.prepare(query).get(...params) ?? null; },
    async runAsync(query: string, ...params: Array<string | number>) { sqlite.prepare(query).run(...params); },
    async withExclusiveTransactionAsync(fn: (db: unknown) => Promise<void>) {
      sqlite.exec('BEGIN EXCLUSIVE');
      try { await fn(shim); sqlite.exec('COMMIT'); }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
  };
  return { sqlite, db: shim as unknown as SQLiteDatabase };
}
test('storage preserves old revisions and prior organizations when active pack changes', async () => {
  const { sqlite, db } = database();
  try {
    const first = parse(wlcf).pack, second = parse(change(wlcf, x => { x.revision = 2; })).pack;
    const other = parse(alpine).pack;
    assert.equal(await loadStationPack(db), null);
    assert.equal(await installStationPack(db, first, null), 'imported');
    assert.equal(await installStationPack(db, first, first), 'unchanged');
    assert.equal(await installStationPack(db, second, first), 'imported');
    assert.deepEqual(await loadStationPack(db), second);
    assert.equal(await installStationPack(db, other, first), 'stale-preview');
    assert.equal(await installStationPack(db, other, second), 'imported');
    assert.equal(await installStationPack(db, first, other), 'older');
    assert.deepEqual(await loadStationPack(db), other);
    assert.equal(await installStationPack(db, second, other), 'selected');
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM station_pack_revisions').get()?.n, 3);
  } finally { sqlite.close(); }
});
test('selection write failure rolls back the new revision and does not overwrite active lake data', async () => {
  const { sqlite, db } = database();
  try {
    const first = parse(wlcf).pack, second = parse(change(wlcf, x => { x.revision = 2; })).pack;
    await installStationPack(db, first, null);
    sqlite.exec("CREATE TRIGGER fail_selection BEFORE INSERT ON station_pack_selection BEGIN SELECT RAISE(ABORT, 'simulated failure'); END;");
    await assert.rejects(installStationPack(db, second, first));
    assert.deepEqual(await loadStationPack(db), first);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM station_pack_revisions').get()?.n, 1);
  } finally { sqlite.close(); }
});

const setup = readFileSync(new URL('../fixtures/test-single-lake-setup.json', import.meta.url), 'utf8');
test('one setup owns exactly one lake, its entire station list and a normalized demo workbook', () => {
  const a = parse(change(setup, x => { x.demoSheet = 'https://docs.google.com/spreadsheets/d/synthetic_demo_0123/edit?gid=12#gid=12'; })).pack;
  assert(a.schemaVersion === 3);
  assert.equal(a.demoSheet, 'synthetic_demo_0123');
  assert.equal(a.stations[0].lake, a.lake.name);
  assert(!('lake' in JSON.parse(encodeStationPack(a)).stations[0]));
  assert.deepEqual(parse(encodeStationPack(a)).pack, a);
  for (const bad of [undefined, [], 'https://evil.example/synthetic_demo_0123', 'https://docs.google.com@evil.example/spreadsheets/d/synthetic_demo_0123', 'https://drive.google.com/file/d/synthetic_demo_0123'])
    rejected(change(setup, x => { x.demoSheet = bad; }), 'invalid-sheet');
  rejected(change(setup, x => { x.stations[0].lake = 'A different lake'; }), 'invalid-station');
  rejected(change(setup, x => { x.lake.folder = 'some-folder'; }), 'invalid-pack');
  rejected(change(setup, x => { x.credential = 'test'; }), 'unexpected-fields');
});
test('one organization can install multiple lakes and update one without replacing or rerouting another', async () => {
  const { sqlite, db } = database();
  try {
    const old = parse(wlcf).pack;
    const a = parse(setup).pack;
    const b = parse(change(setup, x => { x.lake.id = 'second-lake'; x.lake.name = 'Second Lake'; x.demoSheet = 'another_synthetic_file'; })).pack;
    const a2 = parse(change(setup, x => { x.revision++; x.lake.name = 'Renamed Training Lake'; x.demoSheet = 'revised_synthetic_file'; })).pack;
    assert.equal(a.organization.id,b.organization.id);
    assert.notEqual(stationPackKey(a),stationPackKey(b));
    assert.equal(await installStationPack(db,old,null),'imported');
    assert.deepEqual(await loadLakeSetups(db),[]);
    assert.equal(await installStationPack(db,a,old),'imported');
    assert.equal(await installStationPack(db,b,a),'imported');
    assert.equal(await installStationPack(db,a2,a),'stale-preview');
    assert.equal(await installStationPack(db,a2,b),'imported');
    assert.deepEqual(await loadLakeSetups(db),[b,a2]);
    assert.equal(await installStationPack(db,a,a2),'older');
    const changedDestination = parse(change(setup, x => { x.revision++; x.lake.name = 'Renamed Training Lake'; x.demoSheet = 'other_synthetic_file'; })).pack;
    assert.equal(await installStationPack(db,changedDestination,a2),'conflict');
    assert.deepEqual(await loadLakeSetups(db),[b,a2]);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM station_pack_revisions').get()?.n,4);
  } finally { sqlite.close(); }
});
