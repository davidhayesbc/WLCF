import type { SQLiteDatabase } from 'expo-sqlite';
import { compareStationPack, encodeStationPack, parseStationPack, stationPackKey, type StationPack } from './station-pack.ts';

type StationPackRow = { payload: string };
type PackTable = Pick<SQLiteDatabase, 'getFirstAsync' | 'getAllAsync' | 'execAsync'>;
async function init(db: PackTable) {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS station_pack_revisions (
      organization_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY (organization_id, revision)
    );
    CREATE TABLE IF NOT EXISTS station_pack_selection (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      organization_id TEXT NOT NULL,
      revision INTEGER NOT NULL
    );
  `);
}
function decode(row: StationPackRow): StationPack {
  const result = parseStationPack(row.payload);
  if (!result.ok) throw new Error('Stored test lake data could not be read.');
  return result.pack;
}
async function active(db: PackTable): Promise<StationPack | null> {
  const row = await db.getFirstAsync<{ payload: string | null }>(`
    SELECT r.payload FROM station_pack_selection s
    LEFT JOIN station_pack_revisions r ON r.organization_id = s.organization_id AND r.revision = s.revision
    WHERE s.id = 1
  `);
  if (!row) return null;
  if (row.payload === null) throw new Error('Stored test lake data could not be read.');
  return decode({payload:row.payload});
}
export async function loadStationPack(db: SQLiteDatabase): Promise<StationPack | null> {
  await init(db);
  return active(db);
}

/** The newest revision of every separately imported lake; legacy packs retain a separate selected slot. */
export async function loadLakeSetups(db: SQLiteDatabase): Promise<StationPack[]> {
  await init(db);
  const rows = await db.getAllAsync<StationPackRow>(`
    SELECT r.payload FROM station_pack_revisions r
    JOIN (SELECT organization_id, MAX(revision) AS revision FROM station_pack_revisions
      WHERE organization_id LIKE 'lake:%' GROUP BY organization_id) latest
      ON r.organization_id = latest.organization_id AND r.revision = latest.revision
    ORDER BY r.organization_id
  `);
  return rows.map(decode);
}
const keyOf = (p: StationPack | null) => p ? stationPackKey(p) : null;

type SavePackOutcome = 'imported' | 'selected' | 'unchanged' | 'older' | 'conflict' | 'stale-preview' | 'storage-limit';
export async function installStationPack(
  db: SQLiteDatabase, candidate: StationPack, previewedActive: StationPack | null,
): Promise<SavePackOutcome> {
  // Revalidate the normalized wire representation at the storage boundary.
  const result = parseStationPack(encodeStationPack(candidate));
  if (!result.ok) return 'conflict';
  candidate = result.pack;
  let outcome: SavePackOutcome = 'conflict';
  await init(db);
  await db.withExclusiveTransactionAsync(async tx => {
    const current = await active(tx);
    if (keyOf(current) !== keyOf(previewedActive) || current?.revision !== previewedActive?.revision) {
      outcome = 'stale-preview'; return;
    }
    const tracked = await tx.getAllAsync<StationPackRow>(
      'SELECT payload FROM station_pack_revisions WHERE organization_id = ? ORDER BY revision DESC LIMIT 128',
      stationPackKey(candidate),
    );
    const history = tracked.map(decode);
    const previous = history[0] ?? null;
    const change = compareStationPack(candidate, previous);
    if (change === 'older' || change === 'conflict') { outcome = change; return; }
    if (change === 'install') {
      // Check prior uses of a station/protocol even when it disappeared from the most recent pack.
      for (const historical of history.slice(1)) {
        const historicalChange = compareStationPack(candidate, historical);
        if (historicalChange === 'older' || historicalChange === 'conflict') { outcome = historicalChange; return; }
      }
      const count = await tx.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM station_pack_revisions');
      if (!count || count.count >= 128) { outcome = 'storage-limit'; return; }
      await tx.runAsync('INSERT INTO station_pack_revisions (organization_id, revision, payload) VALUES (?, ?, ?)',
        stationPackKey(candidate), candidate.revision, encodeStationPack(candidate));
    } else if (current && stationPackKey(current) === stationPackKey(candidate) && current.revision === candidate.revision) {
      outcome = 'unchanged'; return;
    }
    await tx.runAsync(`INSERT INTO station_pack_selection (id, organization_id, revision) VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET organization_id = excluded.organization_id, revision = excluded.revision`,
      stationPackKey(candidate), candidate.revision);
    outcome = change === 'install' ? 'imported' : 'selected';
  });
  return outcome;
}
