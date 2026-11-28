import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { advance, DEPTHS, editReading, isDraft, newDraft, parseReading } from '../src/model.ts';
import { distanceMetres, fixQuality, MAX_AGE_MS, simulateFix } from '../src/location-model.ts';

test('demo draft and fixture identify the same synthetic station and depth subset', () => {
  const pack = JSON.parse(readFileSync('fixtures/test-station-pack.json', 'utf8'));
  const draft = newDraft();
  assert.equal(pack.synthetic, true);
  assert.equal(pack.environment, 'test');
  assert.equal(pack.stations[0].id, draft.stationId);
  assert.equal(pack.stations[0].revision, draft.stationRevision);
  assert.equal(pack.stations[0].pin.use, 'simulator-only');
  assert.deepEqual(pack.stations[0].protocol.suggestedDepthsM.slice(0, 2), [...DEPTHS]);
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

test('advance without copying readings and complete only after two valid depths', () => {
  const surface = editReading(editReading(newDraft(), 'temperature', '10.4'), 'oxygen', '8.1');
  const bottom = advance(surface)!;
  assert.equal(bottom.step, 1);
  assert.deepEqual(bottom.readings[1], { temperature: '', oxygen: '' });
  assert.equal(advance(bottom), null);
  const completed = advance(editReading(editReading(bottom, 'temperature', '9.9'), 'oxygen', '7.4'))!;
  assert.equal(completed.complete, true);
  assert.deepEqual(completed.readings[0], surface.readings[0]);
  assert.equal(isDraft({ ...completed, stationId: 'LIVE' }), false);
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
