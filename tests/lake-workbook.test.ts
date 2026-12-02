import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {destinationFor,lakeConsent,lakeConsentScope,lakeConsentSeason,lakeWorkbook} from '../src/lake-workbook.ts';
import {parseStationPack,stationPackKey} from '../src/station-pack.ts';
import {bundledStation} from '../src/visits.ts';
import {scopeFor,sheetsProvider,type Destination} from '../src/visit-sync.ts';

const json=readFileSync(new URL('../fixtures/test-single-lake-setup.json',import.meta.url),'utf8');
function setup(id = 'workbook-alpha-012', revision = 1, lakeId?: string) {
  const raw=JSON.parse(json);
  raw.demoSheet = `https://docs.google.com/spreadsheets/d/${id}/edit?gid=4`;
  raw.revision=revision;
  if(lakeId) raw.lake.id=lakeId;
  const parsed=parseStationPack(JSON.stringify(raw));
  assert(parsed.ok && parsed.pack.schemaVersion===3);
  return parsed.pack;
}
const a=setup();
const station={...bundledStation, bundledDemo:false, lakeSetupKey:stationPackKey(a),packId:a.packId,packRevision:a.revision};
const granted:Destination={provider:sheetsProvider,scope:lakeConsentScope(a),season:lakeConsentSeason,revision:1,target:lakeWorkbook(a)!,actor:'1'.repeat(64)};

test('one configured workbook resolves to both paths and consent applies across stations and years',()=>{
  for(const [st,date] of [[station,'2025-11-15'],[{...station,id:'another'},'2026-11-15']] as const){
    const route=destinationFor(st,date,[a],[granted]);
    assert.equal(route?.target,lakeWorkbook(a));
    assert.equal(route?.actor,granted.actor);
    assert.equal(route?.scope,scopeFor(st));
    assert.equal(route?.season,date.slice(0,4));
  }
});

test('import alone, another lake, a past manual override, and unknown years never opt in a lake',()=>{
  const b=setup(granted.target,1,'test-other-lake');
  assert.equal(destinationFor(station,'2026-01-01',[a],[]),undefined);
  assert.equal(lakeConsent(b,[granted]),undefined);
  assert.equal(destinationFor(station,'2026-01-01',[a,b],[{...granted,scope:scopeFor(station),season:'2026'}]),undefined);
  assert.equal(destinationFor(station,'',[a],[granted]),undefined);
});

test('a different JSON workbook must be reconnected and a draft never follows it',()=>{
  const newer=setup('workbook-alpha-013',2);
  const updated={...station,packRevision:2};
  assert.equal(lakeConsent(newer,[granted]),undefined);
  assert.equal(destinationFor(updated,'2026-01-01',[newer],[granted]),undefined);
  const reconnected={...granted,target:lakeWorkbook(newer)!};
  assert.equal(destinationFor(station,'2026-01-01',[newer],[reconnected]),undefined);
  assert.equal(destinationFor(updated,'2026-01-01',[newer],[reconnected])?.target,reconnected.target);
  const sameWorkbook=setup(granted.target,2);
  assert.equal(destinationFor(updated,'2026-01-01',[sameWorkbook],[granted])?.target,granted.target);
});
