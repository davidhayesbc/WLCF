import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { advance, editReading, newDraft } from '../src/model.ts';
import { migrate, loadDraft, loadVolunteerInitials, saveDraft, saveVolunteerInitials } from '../src/storage.ts';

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
    const newer = { ...editReading(step1, 'temperature', '-'), simulation: 'weak' as const,
      details: { date: '2026-07-20', time: '10:40:00', cloud: '0', surface: 'Ripple/light chop', secchiDown: '7.20', secchiUp: '-', ysiPostCal: '93.00' } };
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

test('upgrades a v1 database in place and snapshots app initials only on a new visit', async () => {
  const active = openHost(':memory:');
  try {
    active.db.exec('CREATE TABLE demo_draft (id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL); PRAGMA user_version = 1;');
    const { details: _details, ...old } = newDraft();
    active.db.prepare('INSERT INTO demo_draft VALUES (1, ?)').run(JSON.stringify(old));
    await migrate(active.adapter);
    assert.equal(await loadVolunteerInitials(active.adapter), '');
    assert.deepEqual(await loadDraft(active.adapter), old);
    await saveVolunteerInitials(active.adapter, 'AB/CD');
    const next = newDraft(await loadVolunteerInitials(active.adapter));
    assert.equal(next.details?.initials, 'AB/CD');
    await saveDraft(active.adapter, next);
    await saveVolunteerInitials(active.adapter, 'XY');
    assert.equal(await loadVolunteerInitials(active.adapter), 'XY');
    assert.equal((await loadDraft(active.adapter))?.details?.initials, 'AB/CD');
    await saveVolunteerInitials(active.adapter, '');
    assert.equal(await loadVolunteerInitials(active.adapter), '');
  } finally {
    active.db.close();
  }
});
