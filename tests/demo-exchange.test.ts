import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeDemoPayload, parseSamples, samplesForLake, serialDate, serialTime } from '../src/demo-exchange.ts';
import { bundledStation, newVisit, type Visit } from '../src/visits.ts';

function finished(): Visit {
  const visit = newVisit('demo-visit-01234', bundledStation, 'paper', 'XY', new Date('2026-05-04T20:00:00Z'));
  return {
    ...visit,
    status: 'partial',
    details: { ...visit.details, date: '2026-05-01', time: '09:05' },
    reason: 'Do not send this free text',
    location: 'good',
    observations: [
      { depth: '0', temperature: '17.4', oxygen: '9.1', recorded: true },
      { depth: '1.00', temperature: '16.6', oxygen: '', recorded: true },
      { depth: '1.00', temperature: '16.6', oxygen: '8.5', recorded: true },
      { depth: '2.50', temperature: '13.1', oxygen: '', recorded: false },
    ],
  };
}

test('demo send uses a closed payload, retaining repeats and missing values but excluding private details', () => {
  const payload = makeDemoPayload(finished());
  assert.ok(payload);
  assert.deepEqual(JSON.parse(payload), {
    schema: 1, id: 'demo-visit-01234', date: '2026-05-01', time: '09:05', source: 'paper', status: 'partial',
    readings: [['0', '17.4', '9.1'], ['1.00', '16.6', ''], ['1.00', '16.6', '8.5']],
  });
  assert.ok(!payload.includes('XY') && !payload.includes('free text') && !payload.includes('location'));
});

test('drafts, samples and imported stations cannot produce demo send payloads', () => {
  const saved = finished();
  assert.equal(makeDemoPayload({ ...saved, status: 'draft' }), null);
  assert.equal(makeDemoPayload({ ...saved, station: { ...saved.station, bundledDemo: false } }), null);
  assert.equal(makeDemoPayload({ ...saved, station: { ...saved.station, packId: 'another-pack' } }), null);
  const app = parseSamples([{ kind: 'app', payload: makeDemoPayload(saved) }]);
  assert.equal(app.length, 1);
  assert.equal(makeDemoPayload(app[0].visit), null, 'server history should never be eligible to send again');
});

test('Google serial date and time are interpreted without changing the zone or accepting impossible dates', () => {
  assert.equal(serialDate(25569), '1970-01-01');
  assert.equal(serialDate(25569.75), '1970-01-01');
  assert.equal(serialTime(0.5), '12:00:00');
  assert.equal(serialTime(0), '00:00:00');
  assert.equal(serialTime(1), '');
  assert.equal(serialDate('2026-02-30'), '');
  assert.equal(serialDate('April 21'), '');
});

const header = ['Depth (m)', 'Temp. (°C)', 'D.O. (mg/L)'];
const identity = [['YOUR DATA'], ['Synthetic Lake'], ['Practice Dock'], [25569], [0.5]];
function sample(sampleId: number, i = identity, profile: unknown[][] = [header, [0, 13.25, 9.75]]) {
  return { kind: 'legacy', sampleId, identity: i, profile };
}

test('real template header shape imports numeric values, retains repeats, and never promotes blank or text DO to zero', () => {
  const file = sample(123, identity, [
    header, [0, 13.25, 9.75], [0.5, 11.2, 'n/a'], [0.5, 11.1, 0], [1, '', ''],
    [-1, 12, 5], [2, '=SUM(11,1)', null], [3, '', '7.50'],
  ]);
  const samples = parseSamples([file]);
  assert.equal(samples.length, 1);
  const v = samples[0].visit;
  assert.equal(v.station.lake, 'Synthetic Lake');
  assert.equal(v.station.name, 'Practice Dock');
  assert.equal(v.station.bundledDemo, false);
  assert.deepEqual(v.details, { date: '1970-01-01', time: '12:00:00' });
  assert.deepEqual(v.observations.map(o => [o.depth, o.temperature, o.oxygen]), [
    ['0', '13.25', '9.75'], ['0.5', '11.2', ''], ['0.5', '11.1', '0'], ['3', '', '7.50'],
  ]);
  assert.equal(makeDemoPayload(v), null);
});

test('rejects example columns, empty templates, mismatched profile headers and invalid app entries', () => {
  const samples = parseSamples([
    sample(101, [['EXAMPLE DATA'], ['Not actual']], [header, [0, 20, 8]]),
    sample(102, identity, [header, [0], [1, '', '']]),
    sample(103, identity, [['Level', 'Wind', 'Air'], [1, 2, 3]]),
    { kind: 'app', payload: '{' },
    null,
    [],
  ]);
  assert.deepEqual(samples, []);
});

test('coalesces duplicate source keys but not duplicate recorded depths', () => {
  const one = sample(124, identity, [header, [0, 12, 9], [0, 12, 8]]);
  const rows = parseSamples([one, one]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].visit.observations.length, 2);
});

test('a setup exposes only the selected lake from its workbook, never generic app or other-lake rows', () => {
  const all = parseSamples([
    sample(4, [['YOUR DATA'], [' synthetic lake '], ['Upper Dock']]),
    sample(5, [['YOUR DATA'], ['Other Lake'], ['Lower Dock']]),
    {kind:'app',payload:makeDemoPayload(finished())},
  ]);
  const alpha = samplesForLake(all, 'Synthetic Lake', 'lake:example:training');
  assert.equal(alpha.length,1);
  assert.equal(alpha[0].visit.station.lake,'Synthetic Lake');
  assert.equal(alpha[0].visit.station.lakeSetupKey,'lake:example:training');
  assert.equal(alpha[0].visit.station.name,'Upper Dock');
  assert.equal(makeDemoPayload(alpha[0].visit),null);
  assert.equal(samplesForLake(all,'Unrelated','lake:example:unrelated').length,0);
});

test('intake history filters organization and lake and preserves partial, zero and skipped depths', () => {
  const payload = {id:'intake-test-0001',station:['Fictional','Synthetic Lake','Dock','TEST-DOCK'],
    date:'2026-11-15',time:'16:30',source:'paper',status:'partial',
    observations:[['1','8.4','0',''],['2','7.2','',''],['3','','','not-reached']]};
  const parsed = parseSamples([{kind:'intake',payload:JSON.stringify(payload)}]);
  assert.equal(parsed.length,1);
  assert.deepEqual(samplesForLake(parsed,'Other lake','key','Fictional'),[]);
  assert.deepEqual(samplesForLake(parsed,'Synthetic Lake','key','Other org'),[]);
  const visit=samplesForLake(parsed,'Synthetic Lake','lake:test:synthetic','Fictional')[0].visit;
  assert.equal(visit.station.lakeSetupKey,'lake:test:synthetic');
  assert.equal(visit.status,'partial');
  assert.equal(visit.source,'paper');
  assert.deepEqual(visit.observations.map(o=>[o.oxygen,o.recorded,o.skipReason]),[
    ['0',true,undefined],['',true,undefined],['',false,'not-reached'],
  ]);
  assert.equal(makeDemoPayload(visit),null);
});

test('filled field form keeps its visit ID, provenance, numeric zero and blank readings', () => {
  const samples = parseSamples([{kind:'legacy',sampleId:27,visitId:'synthetic-visit-1234',source:'paper',status:'partial',
    identity:[['YOUR DATA'],['Alpha Lake'],['Test dock'],[46357],[0.375]],
    profile:[['Depth (m)','Temp. (°C)','D.O. (mg/L)'],[0,17,0],[1,'',''],[2,14,'']]}]);
  assert.equal(samples.length,1);
  assert.equal(samples[0].visit.id,'sample-form-synthetic-visit-1234');
  assert.equal(samples[0].visit.source,'paper');
  assert.equal(samples[0].visit.status,'partial');
  assert.deepEqual(samples[0].visit.observations.map(o=>[o.depth,o.temperature,o.oxygen]),[['0','17','0'],['2','14','']]);
  assert.equal(samplesForLake(samples,'Alpha Lake','demo-setup').length,1);
});
