import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { newDraft } from '../src/model.ts';
import { makeDemoPayload } from "../src/demo-exchange.ts";
import { migrate, saveDraft } from '../src/storage.ts';
import { confirmDelivery, loadDelivery, loadLocalVisits, persistVisit, pinDelivery, removeDraft } from '../src/visit-storage.ts';
import { bundledStation, finishVisit, newVisit, recordObservation, readVisit, samplingTimeStatus, skipObservation, skipRemainingDeeper, sortedHistory, summarizeObservations, type Visit } from '../src/visits.ts';

const now = new Date('2026-11-29T18:40:00Z');
function open() {
  const db = new DatabaseSync(':memory:');
  const adapter: { execAsync: (sql: string) => Promise<void>; getFirstAsync: (sql: string, ...params: SQLInputValue[]) => Promise<Record<string,unknown> | null>; getAllAsync: (sql: string, ...params: SQLInputValue[]) => Promise<Record<string,unknown>[]>; runAsync: (sql: string, ...params: SQLInputValue[]) => Promise<{changes:number}>; withExclusiveTransactionAsync: (f: (t: typeof adapter) => Promise<void>) => Promise<void>; } = {
    execAsync: async (sql: string) => { db.exec(sql); },
    getFirstAsync: async (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).all(...params),
    runAsync: async (sql: string, ...params: SQLInputValue[]) => {
      const { changes } = db.prepare(sql).run(...params);
      return { changes: Number(changes) };
    },
    withExclusiveTransactionAsync: async (f: (t: typeof adapter) => Promise<void>) => {
      db.exec('BEGIN EXCLUSIVE');
      try { await f(adapter); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
  return { db, adapter: adapter as unknown as SQLiteDatabase };
}
const create=(id='paper-visit',source:Visit['source']='paper')=>newVisit(id,bundledStation,source,'EX',now);
const one=(v:Visit)=>recordObservation({...v,observations:[{depth:'0',temperature:'12.9',oxygen:'',recorded:false},...v.observations.slice(1)]})!;

test('same form starts paper without date/time and freezes the proposed read-only station revision in SQLite', async () => {
  const h=open();
  try {
    await migrate(h.adapter);await loadLocalVisits(h.adapter);
    const v=create();
    assert.equal(v.details.date,undefined);
    assert.equal(v.details.time,undefined);
    assert.equal(v.details.initials,'EX');
    assert.equal(v.location,'none');
    assert.equal(v.lastScreen,'details');
    assert.ok(create('field-visit','field').details.date);
    const edit={...v,station:{...v.station,revision:77},lastScreen:'details' as const,section:1,details:{...v.details,time:'10:'}};
    await persistVisit(h.adapter,edit);
    const resumed=(await loadLocalVisits(h.adapter)).draft;
    assert.equal(resumed?.source,'paper');
    assert.equal(resumed?.station.revision,77);
    assert.equal(resumed?.section,1);
    assert.equal(resumed?.details.time,'10:');
    assert.equal(resumed?.location,'none');
  } finally {h.db.close();}
});

test('preserves completed legacy visits once; partial and second visits do not replace saved history', async () => {
  const h=open();
  try {
    await migrate(h.adapter);
    const old={...newDraft('EX',{date:'2026-11-29'}),complete:true,step:5,
      readings:Array.from({length:6},(_,i)=>({temperature:String(11+i),oxygen:'8.1'}))};
    await saveDraft(h.adapter,old);
    let local=await loadLocalVisits(h.adapter);
    assert.equal(local.draft,null);
    assert.equal(local.history[0]?.observations.length,6);
    const draft = one(create('new-paper-visit'));
    await persistVisit(h.adapter,draft);
    assert.equal((await loadLocalVisits(h.adapter)).draft?.observations[0].temperature,'12.9');
    await assert.rejects(persistVisit(h.adapter,create('would-replace-open')));
    const done=finishVisit(draft,'partial',now,'Weather',true)!;
    await persistVisit(h.adapter,done);
    await assert.rejects(persistVisit(h.adapter,{...done,reason:'Overwrite'}));
    local=await loadLocalVisits(h.adapter);
    assert.equal(local.history.length,2);
    assert.equal(local.draft,null);
    const history=sortedHistory(local.history);
    assert.equal(history[0].id,'legacy-demo-v1');
    assert.ok(history[1].observations[0].recorded);
    assert.equal(history[1].observations[0].oxygen,'');
    assert.equal(history[1].reason,'Weather');
  } finally {h.db.close();}
});

test('a version 1 completed visit is captured at the original depth count and an unreadable database never gets reset', async () => {
  const h=open();
  try {
    await migrate(h.adapter);
    h.db.prepare('INSERT INTO demo_draft VALUES (1, ?)').run('invalid');
    await assert.rejects(loadLocalVisits(h.adapter));
    assert.equal(h.db.prepare('SELECT payload FROM demo_draft').get()?.payload,'invalid');
    const old={...newDraft(),version:1,complete:true,step:1,readings:[{temperature:'12',oxygen:'1'},{temperature:'13',oxygen:'2'}]};
    h.db.prepare('UPDATE demo_draft SET payload=?').run(JSON.stringify(old));
    const local=await loadLocalVisits(h.adapter);
    assert.equal(local.history[0].observations.length,2);
    assert.equal(local.draft, null);
    assert.equal((await loadLocalVisits(h.adapter)).history.length,1);
  } finally {h.db.close();}
});

test('unfinished or invalid numeric readings remain available but do not advance; absence is not zero', () => {
  const v=create();
  const invalid={...v,observations:[{...v.observations[0],temperature:'-'},...v.observations.slice(1)]};
  assert.equal(recordObservation(invalid),null);
  assert.equal(invalid.observations[0].temperature,'-');
  assert.equal(finishVisit(invalid,'complete',now),null);
  const next=one(v);
  assert.equal(next.observations[0].oxygen,'');
  assert.equal(next.cursor,1);
  assert.equal(next.observations[1].temperature,'');
  assert.equal(finishVisit(next,'partial',now),null);
});

test('settling a pending send is pinned to exact recipient, account and immutable bytes', async () => {
  const h=open();
  try {
    await migrate(h.adapter); await loadLocalVisits(h.adapter);
    const pin={state:'pending' as const,file:'private-test-A',account:'a'.repeat(64),payload:'synthetic'};
    assert.equal(await loadDelivery(h.adapter,'visit'),null);
    assert.deepEqual({...await pinDelivery(h.adapter,'visit',pin)},pin);
    const other={...pin,file:'private-test-B',account:'b'.repeat(64)};
    assert.deepEqual({...await pinDelivery(h.adapter,'visit',other)},pin);
    await assert.rejects(confirmDelivery(h.adapter,'visit',other));
    await assert.rejects(confirmDelivery(h.adapter,'visit',{...pin,payload:'different'}));
    assert.deepEqual({...await loadDelivery(h.adapter,'visit')},pin);
    await confirmDelivery(h.adapter,'visit',pin);
    assert.equal((await pinDelivery(h.adapter,'visit',other)).state,'delivered');
  } finally {h.db.close();}
});

test('unreached depths can be skipped without numbers or partial status when all steps are resolved', () => {
  let v=one(create('field-shallow','field'));
  v={...v, details:{...v.details,lakeDepth:'2.4'}};
  assert.equal(skipRemainingDeeper(v),null,'cannot skip a remaining depth at or above today’s bottom');
  assert.equal(recordObservation(v),null,'blank input is not a measurement');
  v=skipObservation(v,'not-measured')!;
  v=skipObservation(v,'not-measured')!;
  const edit={...v,observations:v.observations.map((o,i)=>i===v.cursor?{...o,temperature:'14.3'}:o)};
  assert.equal(skipObservation(edit,'not-reached'),null,'do not discard any entered number');
  assert.equal(skipRemainingDeeper(edit),null,'bulk skipping also protects entered numbers');
  const ready=skipRemainingDeeper(v)!;
  assert.equal(ready.lastScreen,'review');
  assert.deepEqual(summarizeObservations(ready.observations),{measured:1,skipped:5,unfinished:0});
  assert.ok(ready.observations.slice(3).every(o=>o.skipReason==='not-reached'&&o.temperature===''&&o.oxygen===''));
  const finished=finishVisit(ready,'complete',now)!;
  assert.equal(finished.status,'complete');
  assert.deepEqual(readVisit(JSON.stringify(finished)),finished);
  assert.deepEqual(JSON.parse(makeDemoPayload(finished)!).readings,[['0','12.9','']]);
});

test('legacy resolved blanks are skipped; a corrections save does not advance', () => {
  const v=one(create('old-blank','field'));
  const old={...v,observations:v.observations.map((o,i)=>i===v.cursor?{...o,recorded:true}:o)};
  assert.deepEqual(summarizeObservations(old.observations),{measured:1,skipped:1,unfinished:4});
  const correction={...old,cursor:0,observations:old.observations.map((o,i)=>i===0?{...o,temperature:'0'}:o)};
  const corrected=recordObservation(correction,false)!;
  assert.equal(corrected.cursor,0);
  assert.equal(corrected.observations[0].temperature,'0');
  assert.equal(summarizeObservations(corrected.observations).measured,1);
});

test('a paper visit with an unknown sample date/time requires explicit local-only acceptance', () => {
  const visit=one(create('unknown-date-paper'));
  assert.equal(finishVisit(visit,'partial',now,'Could not continue'),null);
  assert.equal(samplingTimeStatus({date:'2026-02-30',time:'12:00'}),'invalid');
  assert.equal(finishVisit({...visit,details:{date:'2026-02-30'}},'partial',now,'Weather',true),null);
  const ready=finishVisit(visit,'partial',now,'Weather',true)!;
  assert.equal(ready.dateTimeIncomplete,true);
  assert.equal(ready.details.date,undefined);
  assert.equal(makeDemoPayload(ready),null);
});

test('discarding an unfinished visit leaves completed history untouched and permits a new draft', async () => {
  const h=open();
  try {
    await migrate(h.adapter); await loadLocalVisits(h.adapter);
    const finished=finishVisit(one(create('kept-history','field')),'partial',now,'Weather')!;
    await persistVisit(h.adapter,finished);
    const draft=one(create('discarded','field'));
    await persistVisit(h.adapter,draft);
    await assert.rejects(removeDraft(h.adapter,finished.id));
    assert.equal((await loadLocalVisits(h.adapter)).draft?.id,draft.id);
    await removeDraft(h.adapter,draft.id);
    const reopened=await loadLocalVisits(h.adapter);
    assert.equal(reopened.draft,null);
    assert.deepEqual(reopened.history,[finished]);
    await persistVisit(h.adapter,create('next-draft','field'));
    assert.equal((await loadLocalVisits(h.adapter)).draft?.id,'next-draft');
  } finally {h.db.close();}
});
