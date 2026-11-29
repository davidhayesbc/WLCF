import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { advance, DEPTHS, editReading, isDraft, newDraft, parseReading, restoreDraft } from '../src/model.ts';
import { distanceMetres, fixQuality, MAX_AGE_MS, simulateFix } from '../src/location-model.ts';

test('demo draft and fixture identify the same synthetic station and full depth sequence', () => {
  const pack = JSON.parse(readFileSync('fixtures/test-station-pack.json', 'utf8'));
  const draft = newDraft();
  assert.equal(pack.synthetic, true);
  assert.equal(pack.environment, 'test');
  assert.equal(pack.stations[0].id, draft.stationId);
  assert.equal(pack.stations[0].revision, draft.stationRevision);
  assert.equal(pack.stations[0].pin.use, 'simulator-only');
  assert.deepEqual(pack.stations[0].protocol.suggestedDepthsM, [...DEPTHS]);
});

test('retain unfinished raw values but do not advance on missing input', () => {
  const draft = editReading(newDraft(), 'temperature', '-');
  assert.equal(draft.readings[0].temperature, '-');
  assert.equal(advance(draft), null);
  assert.ok(isDraft(JSON.parse(JSON.stringify(draft))));
  assert.equal(parseReading(''), null);
  assert.equal(parseReading('0'), 0);
  assert.equal(parseReading('-0,2'), -0.2);
  assert.equal(parseReading('1,2.3'), null);
});

test('advance through all six saved depths without copying or skipping readings', () => {
  let draft = newDraft();
  for (const [i, depth] of DEPTHS.entries()) {
    assert.equal(draft.step, i);
    assert.equal(draft.complete, false);
    assert.deepEqual(draft.readings[i], { temperature: '', oxygen: '' });
    assert.equal(advance(draft), null);
    draft = advance(editReading(editReading(draft, 'temperature', String(10 - depth)), 'oxygen', '8.1'))!;
  }
  assert.ok(draft.complete);
  assert.ok(isDraft(draft));
  assert.deepEqual(draft.readings.map(r => r.temperature), ['10', '9', '8', '7', '6', '5']);
  assert.equal(isDraft({ ...draft, stationId: 'LIVE' }), false);
  assert.equal(isDraft({ ...draft, step: 6 }), false);
});

test('extend a completed two-depth demo at 2 m and preserve metadata and readings', () => {
  const details = { date: '2026-11-28', time: '10:40', initials: 'AB/CD' };
  const readings = [{ temperature: '10,4', oxygen: '8.10' }, { temperature: '9.9', oxygen: '7.4' }];
  const old = { ...newDraft(), version: 1, step: 1, complete: true, readings, details, simulation: 'weak' };
  const next = restoreDraft(old)!;
  assert.ok(isDraft(next));
  assert.equal(next.step, 2);
  assert.equal(next.complete, false);
  assert.deepEqual(next.readings.slice(0, 2), readings);
  assert.deepEqual(next.details, details);
  assert.equal(next.simulation, 'weak');
  assert.equal(advance(next), null);
  assert.equal(restoreDraft({ ...old, readings: readings.slice(0, 1) }), null);
});

test('distinguish authorization, accuracy estimate, stale fixes and station offset', () => {
  const now = Date.now();
  const f = simulateFix('good', now)!;
  assert.equal(fixQuality(f, now), 'usable');
  assert.equal(fixQuality({ ...f, precision: 'approximate' }, now), 'approximate');
  assert.equal(fixQuality({ ...f, precision: 'unknown' }, now), 'weak');
  assert.equal(fixQuality({ ...f, accuracy: null }, now), 'weak');
  assert.equal(fixQuality({ ...f, timestamp: now + 1 }, now), 'invalid');
  assert.equal(fixQuality({ ...f, latitude: 91 }, now), 'invalid');
  assert.equal(fixQuality(f, now + MAX_AGE_MS + 1), 'stale');
  assert.equal(fixQuality(simulateFix('weak', now)!, now), 'weak');
  assert.equal(simulateFix('unavailable', now), null);
  assert.ok(Math.abs(distanceMetres(f, { latitude: 0, longitude: 0 }) - 16) < 1);
});
