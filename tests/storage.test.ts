import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { advance, editReading, newDraft } from '../src/model.ts';
import { migrate, loadDemoSheet, loadDraft, loadVolunteerInitials, saveDemoSheet, saveDraft, saveVolunteerInitials } from '../src/storage.ts';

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
    const { details: _details, ...base } = newDraft();
    const old = { ...base, version: 1, step: 1, readings: [
      { temperature: '10.4', oxygen: '8.1' }, { temperature: '-', oxygen: '' },
    ] };
    active.db.prepare('INSERT INTO demo_draft VALUES (1, ?)').run(JSON.stringify(old));
    await migrate(active.adapter);
    assert.equal(await loadVolunteerInitials(active.adapter), '');
    const upgraded = await loadDraft(active.adapter);
    assert.equal(upgraded?.step, 1);
    assert.equal(upgraded?.details, undefined);
    assert.equal(upgraded?.readings.length, 6);
    assert.deepEqual(upgraded?.readings.slice(0, 2), old.readings);
    assert.deepEqual(upgraded?.readings[2], { temperature: '', oxygen: '' });
    assert.equal(active.db.prepare('SELECT payload FROM demo_draft').get()?.payload, JSON.stringify(old));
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

test('migrates v2, retains the demo Sheet separately across reopen and can forget it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wlcf-config-test-'));
  let active = openHost(join(dir, 'visit.db'));
  const id = 'Synthetic_Demo_Sheet_0123456789';
  try {
    active.db.exec('CREATE TABLE app_setup (id INTEGER PRIMARY KEY, volunteer_initials TEXT NOT NULL); INSERT INTO app_setup VALUES (1, \'AB\'); PRAGMA user_version = 2;');
    await migrate(active.adapter);
    assert.equal(await loadDemoSheet(active.adapter), null);
    await saveDemoSheet(active.adapter, id);
    await assert.rejects(saveDemoSheet(active.adapter, 'https://example.org/private'));
    active.db.close();
    active = openHost(join(dir, 'visit.db'));
    await migrate(active.adapter);
    assert.equal(await loadDemoSheet(active.adapter), id);
    assert.equal(await loadVolunteerInitials(active.adapter), 'AB');
    await saveDemoSheet(active.adapter, null);
    assert.equal(await loadDemoSheet(active.adapter), null);
  } finally {
    active.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
