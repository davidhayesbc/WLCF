import type { SQLiteDatabase } from 'expo-sqlite';
import type { Destination, SyncItem, Submission } from './visit-sync.ts';

export const syncSchema = `
  CREATE TABLE IF NOT EXISTS field_sync_routes (scope TEXT NOT NULL, season TEXT NOT NULL,
    enabled INTEGER NOT NULL, route TEXT NOT NULL, PRIMARY KEY(scope,season));
  CREATE TABLE IF NOT EXISTS field_sync_outbox (id TEXT PRIMARY KEY, route TEXT NOT NULL, payload TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('waiting','reconnect','conflict','delivered')),
    attempts INTEGER NOT NULL DEFAULT 0, retryAt INTEGER NOT NULL DEFAULT 0);
`;

export async function queueVisit(db: Pick<SQLiteDatabase,'runAsync'>, submission: Submission) {
  await db.runAsync("INSERT INTO field_sync_outbox(id,route,payload,state) VALUES (?,?,?,'waiting')",
    submission.id,JSON.stringify(submission.route),submission.payload);
}

export async function loadSyncItems(db: SQLiteDatabase): Promise<SyncItem[]> {
  const rows = await db.getAllAsync<Omit<SyncItem,'route'> & { route: string }>(
    'SELECT id,route,payload,state,attempts,retryAt FROM field_sync_outbox ORDER BY rowid');
  return rows.map(row => ({ ...row, route: JSON.parse(row.route) as Destination }));
}

export async function writeRoute(tx: Pick<SQLiteDatabase,'runAsync'|'getFirstAsync'>, route: Omit<Destination,'revision'>) {
  const prev = await tx.getFirstAsync<{route:string}>('SELECT route FROM field_sync_routes WHERE scope=? AND season=?',
    route.scope,route.season);
  const revision = prev ? (JSON.parse(prev.route) as Destination).revision + 1 : 1;
  const saved = {...route,revision};
  await tx.runAsync(`INSERT INTO field_sync_routes VALUES (?,?,1,?)
    ON CONFLICT(scope,season) DO UPDATE SET route=excluded.route,enabled=1`,
    route.scope,route.season,JSON.stringify(saved));
  return saved;
}

export async function saveRoute(db: SQLiteDatabase, route: Omit<Destination,'revision'>) {
  await db.withExclusiveTransactionAsync(async tx => { await writeRoute(tx,route); });
}

export async function disableRoute(db: SQLiteDatabase, route: Destination) {
  await db.runAsync('UPDATE field_sync_routes SET enabled=0 WHERE scope=? AND season=? AND route=?',
    route.scope,route.season,JSON.stringify(route));
}

export async function loadRoutes(db: SQLiteDatabase): Promise<Destination[]> {
  const rows = await db.getAllAsync<{route:string}>('SELECT route FROM field_sync_routes WHERE enabled=1');
  return rows.map(row => JSON.parse(row.route) as Destination);
}

export async function writeSyncState(db: SQLiteDatabase, row: SyncItem) {
  await db.runAsync(`UPDATE field_sync_outbox SET state=?, attempts=?, retryAt=?
    WHERE id=? AND route=? AND payload=? AND state!='delivered'`,
    row.state,row.attempts,row.retryAt,row.id,JSON.stringify(row.route),row.payload);
}

export async function retryPinned(db: SQLiteDatabase, route: Destination) {
  await db.runAsync(`UPDATE field_sync_outbox SET state='waiting',retryAt=0
    WHERE state='reconnect' AND json_extract(route,'$.provider')=? AND json_extract(route,'$.target')=?
    AND json_extract(route,'$.actor')=?`,route.provider,route.target,route.actor);
}
