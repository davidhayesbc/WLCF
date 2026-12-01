import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { newVisit, bundledStation, finishVisit } from '../src/visits.ts';
import { loadLocalVisits, persistVisit } from '../src/visit-storage.ts';
import { loadRoutes, loadSyncItems, retryPinned, saveRoute, disableRoute, writeSyncState } from '../src/sync-storage.ts';
import { googleDelivery, makeSyncRunner, prepareSubmission, scopeFor, sheetsProvider, type Destination, type VisitProvider } from '../src/visit-sync.ts';

const route: Destination = { provider:sheetsProvider, scope:scopeFor(bundledStation), season:'2026', revision:1,
  target:'test_fake_intake_assembly',actor:'a'.repeat(64) };
const draft = { ...newVisit('fictional-aaaa',bundledStation,'paper','AB',new Date('2026-12-01T13:00:00Z')),
  details:{date:'2026-11-01',time:'11:00',initials:'AB',conditionsNotes:'=literal note',secchiDown:'1.23',secchiUp:'1.43'},
  observations:[{depth:'0.5',temperature:'8,3',oxygen:'0',recorded:true},
    {depth:'1',temperature:'',oxygen:'',recorded:true,skipReason:'not-reached' as const},
    {depth:'2',temperature:'',oxygen:'',recorded:false}] };
const final = finishVisit(draft,'partial',new Date('2026-12-01T13:00:00Z'),'Conditions or safety')!;
const prepared = prepareSubmission(final,route)!;

function host() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE demo_draft (id INTEGER PRIMARY KEY, payload TEXT NOT NULL);');
  const sql = {
    execAsync: async (statement:string)=>db.exec(statement),
    runAsync: async (statement:string,...args:SQLInputValue[])=>db.prepare(statement).run(...args),
    getFirstAsync: async (statement:string,...args:SQLInputValue[])=>db.prepare(statement).get(...args) ?? null,
    getAllAsync: async (statement:string,...args:SQLInputValue[])=>db.prepare(statement).all(...args),
  };
  const adapter = {...sql,withExclusiveTransactionAsync:async(f:(tx:typeof sql)=>Promise<void>)=>{
    db.exec('BEGIN EXCLUSIVE');
    try { await f(sql);db.exec('COMMIT'); }
    catch(error) { db.exec('ROLLBACK');throw error; }
  }} as unknown as SQLiteDatabase;
  return {db,adapter};
}

test('only finished, dated visits with an exact station/year route are queued', () => {
  assert.equal(prepareSubmission(draft,route),undefined);
  assert.equal(prepareSubmission({...final,dateTimeIncomplete:true},route),undefined);
  assert.equal(prepareSubmission(final,{...route,season:'2025'}),undefined);
  assert.equal(prepareSubmission(final,{...route,scope:'different-station'}),undefined);
  const payload=JSON.parse(prepared.payload);
  assert.deepEqual(payload.observations,[['0.5','8,3','0',''],['1','','','not-reached']]);
  assert.equal(payload.reason,'Conditions or safety');
  assert.ok(payload.fields.some((f:string[])=>f[1]==='=literal note'));
  assert.ok(payload.fields.some((f:string[])=>f[0]==='Calculated Secchi average (m)' && f[1]==='1.33'));
  assert.ok(!prepared.payload.includes(route.target));
});

test('local finish and immutable outbox insert commit together, or neither does', async () => {
  const {db,adapter}=host();
  try {
    await loadLocalVisits(adapter);
    await persistVisit(adapter,draft);
    db.exec("CREATE TRIGGER test_outbox_failure BEFORE INSERT ON field_sync_outbox BEGIN SELECT RAISE(ABORT,'mock write failure'); END;");
    await assert.rejects(persistVisit(adapter,final,prepared));
    assert.equal((await loadLocalVisits(adapter)).draft?.id,draft.id);
    assert.deepEqual(await loadSyncItems(adapter),[]);
    db.exec('DROP TRIGGER test_outbox_failure');
    await persistVisit(adapter,final,prepared);
    assert.equal((await loadLocalVisits(adapter)).history[0].id,draft.id);
    assert.deepEqual(await loadSyncItems(adapter),[{...prepared,state:'waiting',attempts:0,retryAt:0}]);
    await assert.rejects(persistVisit(adapter,final,prepared));
    assert.equal((await loadSyncItems(adapter)).length,1);
  } finally { db.close(); }
});

test('offline, online, single-flight and provider swap use the original pinned route', async () => {
  const {db,adapter}=host();
  try {
    await loadLocalVisits(adapter);
    await saveRoute(adapter,route);
    const pinned = (await loadRoutes(adapter))[0];
    await persistVisit(adapter,final,prepareSubmission(final,pinned));
    await saveRoute(adapter,{...route,provider:'future-provider',target:'new_destination'});
    const replacement=(await loadRoutes(adapter))[0];
    assert.equal(replacement.revision,2);
    await disableRoute(adapter,replacement);
    assert.deepEqual(await loadRoutes(adapter),[]);
    let online=false,active=true, n=0;
    const runner = makeSyncRunner({list:()=>loadSyncItems(adapter),update:r=>writeSyncState(adapter,r)},
      new Map<string,VisitProvider>([
        [sheetsProvider,{send:async s=>{n++;assert.deepEqual(s.route,pinned); return 'delivered';}}],
        ['future-provider',{send:async()=>assert.fail('queued visit cannot change provider')}],
      ]),()=>active,async()=>online);
    await runner();
    online=true;active=false;await runner();
    assert.equal(n,0);
    active=true;await Promise.all([runner(),runner(true),runner()]);
    assert.equal(n,1);
    assert.equal((await loadSyncItems(adapter))[0].state,'delivered');
    assert.equal((await loadLocalVisits(adapter)).history.length,1);
  } finally { db.close(); }
});

test('manual sync bypasses transient backoff, but only exact reauthorization unlocks a held visit', async () => {
  const {db,adapter}=host();
  try {
    await loadLocalVisits(adapter);await persistVisit(adapter,final,prepared);
    let n=0;
    const runner = makeSyncRunner({list:()=>loadSyncItems(adapter),update:r=>writeSyncState(adapter,r)},
      new Map([[sheetsProvider,{send:async()=>googleDelivery(['sheet_unavailable','authorization','delivered'][n++] ?? 'invalid')}]]),
      ()=>true,async()=>true,()=>1);
    await runner();await runner();
    assert.equal(n,1);
    await runner(true);await runner(true);
    assert.equal(n,2);
    assert.equal((await loadSyncItems(adapter))[0].state,'reconnect');
    await retryPinned(adapter,{...route,actor:'b'.repeat(64)});
    await runner(true);assert.equal(n,2);
    await retryPinned(adapter,route);
    await runner();assert.equal(n,3);
    assert.equal((await loadSyncItems(adapter))[0].state,'delivered');
    assert.equal(googleDelivery('sheet_conflict'),'conflict');
  } finally { db.close(); }
});
