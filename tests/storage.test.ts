import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { advance, editReading, newDraft } from '../src/model.ts';
import { migrate, loadDraft, saveDraft } from '../src/storage.ts';

// Exercise the production schema and bound SQL on a file-backed host SQLite database.
function openHost(path: string) {
  const db = new DatabaseSync(path);
  const tx = {
    execAsync: async (sql: string) => { db.exec(sql); },
    runAsync: async (sql: string, value: SQLInputValue) => db.prepare(sql).run(value),
  };
  const adapter = {
    getFirstAsync: async (sql: string) => db.prepare(sql).get() ?? null,
    withExclusiveTransactionAsync: async (f: (t: typeof tx) => Promise<void>) => {
      db.exec('BEGIN EXCLUSIVE');
      try { await f(tx); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  } as unknown as SQLiteDatabase;
  return { adapter, db };
}

test('migrate, write drafts transactionally, reopen and retain step and unfinished inputs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wlcf-test-'));
  let active = openHost(join(dir, 'visit.db'));
  try {
    await migrate(active.adapter);
    assert.equal(await loadDraft(active.adapter), null);
    const step1 = advance(editReading(editReading(newDraft(), 'temperature', '10.4'), 'oxygen', '8.1'))!;
    await saveDraft(active.adapter, step1);
    const newer = { ...editReading(step1, 'temperature', '-'), simulation: 'weak' as const };
    await saveDraft(active.adapter, newer);
    assert.deepEqual(await loadDraft(active.adapter), newer);
    active.db.close();
    active = openHost(join(dir, 'visit.db'));
    await migrate(active.adapter);
    assert.deepEqual(await loadDraft(active.adapter), newer);
    assert.equal(active.db.prepare('SELECT COUNT(*) AS n FROM demo_draft').get()?.n, 1);
    active.db.exec("UPDATE demo_draft SET payload = 'invalid'");
    await assert.rejects(loadDraft(active.adapter));
    assert.equal(active.db.prepare('SELECT payload FROM demo_draft').get()?.payload, 'invalid');
  } finally {
    active.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
