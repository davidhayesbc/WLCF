import type { SQLiteDatabase } from 'expo-sqlite';
import { loadRoutes, queueVisit, syncSchema, writeRoute } from './sync-storage.ts';
import { destinationFor, lakeConsent, lakeConsentScope, lakeConsentSeason, lakeWorkbook } from './lake-workbook.ts';
import { stationPackKey, type StationPack } from './station-pack.ts';
import { isActor, prepareSubmission, sheetsProvider, type Submission } from './visit-sync.ts';
import { fromLegacy, readVisit, type Visit } from './visits.ts';

export type Delivery = { state: 'pending' | 'delivered'; file: string; account: string; payload: string };
export type LocalVisits = { draft: Visit | null; history: Visit[] };

export async function loadLocalVisits(db: SQLiteDatabase): Promise<LocalVisits> {
  await db.withExclusiveTransactionAsync(async tx => {
    await tx.execAsync(`
      CREATE TABLE IF NOT EXISTS field_visits (id TEXT PRIMARY KEY, status TEXT NOT NULL, payload TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS field_one_draft ON field_visits(status) WHERE status = 'draft';
      CREATE TABLE IF NOT EXISTS field_visit_upgrade (id INTEGER PRIMARY KEY CHECK (id = 1));
      ${syncSchema}
      CREATE TABLE IF NOT EXISTS field_demo_delivery (
        id TEXT PRIMARY KEY, file_id TEXT NOT NULL, account TEXT NOT NULL, payload TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('pending', 'delivered'))
      );
    `);
    if (!await tx.getFirstAsync('SELECT id FROM field_visit_upgrade WHERE id = 1')) {
      const previous = await tx.getFirstAsync<{ payload: string }>('SELECT payload FROM demo_draft WHERE id = 1');
      if (previous) {
        const converted = fromLegacy(JSON.parse(previous.payload));
        if (!converted) throw new Error('Unreadable previous visit');
        await tx.runAsync('INSERT INTO field_visits VALUES (?, ?, ?)', converted.id, converted.status, JSON.stringify(converted));
      }
      await tx.runAsync('INSERT INTO field_visit_upgrade VALUES (1)');
    }
  });
  const rows = await db.getAllAsync<{ id: string; status: string; payload: string }>('SELECT id, status, payload FROM field_visits');
  const visits = rows.map(r => {
    const visit = readVisit(r.payload);
    if (visit.id !== r.id || visit.status !== r.status) throw new Error('Local visit mismatch');
    return visit;
  });
  return { draft: visits.find(v => v.status === 'draft') ?? null, history: visits.filter(v => v.status !== 'draft') };
}

export async function persistVisit(db: SQLiteDatabase, visit: Visit, submission?: Submission): Promise<void> {
  readVisit(JSON.stringify(visit));
  await db.withExclusiveTransactionAsync(async tx => {
    const result = await tx.runAsync(`INSERT INTO field_visits VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET status=excluded.status, payload=excluded.payload WHERE field_visits.status = 'draft'`,
    visit.id, visit.status, JSON.stringify(visit));
    if (result.changes !== 1) throw new Error('A finished visit is read-only');
    if (submission) {
      if (visit.status === 'draft' || submission.id !== visit.id) throw new Error('Invalid visit transfer');
      await queueVisit(tx,submission);
    }
  });
}

// With a newly verified editor, consent and backlog become durable together.
// Without one, only an existing enabled consent for this exact workbook may be used.
export async function queueSavedLakeVisits(db: SQLiteDatabase, pack: Extract<StationPack,{schemaVersion:3}>, verifiedActor?: string) {
  let queued = 0;
  await db.withExclusiveTransactionAsync(async tx => {
    const target = lakeWorkbook(pack);
    if (!target) throw new Error('No lake workbook');
    if (verifiedActor !== undefined && !isActor(verifiedActor)) throw new Error('Invalid Google account');
    const route = verifiedActor === undefined
      ? lakeConsent(pack,await loadRoutes(tx))
      : await writeRoute(tx,{provider:sheetsProvider,scope:lakeConsentScope(pack),season:lakeConsentSeason,target,actor:verifiedActor});
    if (!route) throw new Error('Lake sync is not enabled for this workbook');
    const rows = await tx.getAllAsync<{id:string;status:string;payload:string}>(`
      SELECT v.id,v.status,v.payload FROM field_visits v
      WHERE v.status IN ('complete','partial')
        AND json_extract(v.payload,'$.station.lakeSetupKey') = ?
        AND NOT EXISTS (SELECT 1 FROM field_sync_outbox o WHERE o.id=v.id)
        AND NOT EXISTS (SELECT 1 FROM field_demo_delivery d WHERE d.id=v.id)
      ORDER BY v.rowid`, stationPackKey(pack));
    for (const row of rows) {
      const visit = readVisit(row.payload);
      if (visit.id !== row.id || visit.status !== row.status) throw new Error('Local visit mismatch');
      const submission = prepareSubmission(visit,destinationFor(visit.station,visit.details.date,[pack],[route]));
      if (!submission) continue;
      await queueVisit(tx,submission);
      queued++;
    }
  });
  return queued;
}

export async function removeDraft(db: SQLiteDatabase, id: string): Promise<void> {
  const result = await db.runAsync("DELETE FROM field_visits WHERE id = ? AND status = 'draft'", id);
  if (result.changes !== 1) throw new Error('Draft not found; no visits were removed');
}

export async function loadDelivery(db: SQLiteDatabase, id: string): Promise<Delivery | null> {
  return await db.getFirstAsync<Delivery>('SELECT state, file_id AS file, account, payload FROM field_demo_delivery WHERE id = ?', id);
}

export async function pinDelivery(db: SQLiteDatabase, id: string, delivery: Delivery): Promise<Delivery> {
  let pinned: Delivery | null = null;
  await db.withExclusiveTransactionAsync(async tx => {
    await tx.runAsync('INSERT OR IGNORE INTO field_demo_delivery VALUES (?, ?, ?, ?, ?)',
      id, delivery.file, delivery.account, delivery.payload, 'pending');
    pinned = await tx.getFirstAsync<Delivery>('SELECT state, file_id AS file, account, payload FROM field_demo_delivery WHERE id = ?', id);
  });
  if (!pinned) throw new Error('Could not pin delivery');
  return pinned;
}

export async function confirmDelivery(db: SQLiteDatabase, id: string, delivery: Delivery): Promise<void> {
  const result = await db.runAsync(`UPDATE field_demo_delivery SET state='delivered'
    WHERE id=? AND file_id=? AND account=? AND payload=?`, id, delivery.file, delivery.account, delivery.payload);
  if (result.changes !== 1) throw new Error('Could not record delivery');
}
