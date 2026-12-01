import assert from 'node:assert/strict';
import test from 'node:test';
import { isDraft, newDraft } from '../src/model.ts';
import { detailGroups, detailWarning, optionsFor, samplingDefaults, windArrow, secchiAverage, validVisitDetails } from '../src/visit-details.ts';

test('older drafts still load and raw observations keep zero, notes and mixed surface', () => {
  const { details: _details, ...old } = newDraft();
  assert.equal(isDraft(old), true);
  assert.equal(isDraft({ ...old, details: { cloud: '0', surface: 'Ripple/light chop', airTemp: '-',
    conditionsNotes: 'Smoke haze', ysiPostCal: '93.00', ysiBarometer: '709.9' } }), true);
  assert.equal(validVisitDetails({ unrecognized: 'item' }), false);
});

test('Secchi report value stays separate and neither observation is invented', () => {
  assert.equal(secchiAverage({ secchiReported: '7.10' }), null);
  assert.equal(secchiAverage({ secchiDown: '7,20', secchiUp: '7.00', secchiReported: '7.00' }), '7.10');
  assert.equal(secchiAverage({ secchiDown: '0', secchiUp: '0' }), '0.00');
});

test('validation advises without modifying raw input', () => {
  const fields = detailGroups.flatMap(group => [...group.fields]);
  const date = fields.find(field => field.key === 'date')!;
  const time = fields.find(field => field.key === 'time')!;
  const cloud = fields.find(field => field.key === 'cloud')!;
  const air = fields.find(field => field.key === 'airTemp')!;
  assert.ok(detailWarning(date, '2026-02-30'));
  assert.equal(detailWarning(date, '2026-07-20'), null);
  assert.equal(detailWarning(time, '10:40:00'), null);
  assert.equal(detailWarning(cloud, '0'), null);
  assert.ok(detailWarning(cloud, '11'));
  assert.equal(detailWarning(air, '-1.5'), null);
});

test('organization options override defaults but missing or bad config falls back', () => {
  assert.deepEqual(optionsFor('surface', { surface: ['Glassy', 'Mixed chop'] }), ['Glassy', 'Mixed chop']);
  for (const config of [null, { surface: [] }, { surface: ['Rough', 'rough'] }, { surface: ['Other'] },
    { surface: ['Too long'.repeat(10)] }, { surface: ['Ripple', 1] }]) {
    assert.deepEqual(optionsFor('surface', config), ['Flat', 'Ripple', 'Chop', 'Rough']);
  }
});

test('sampling defaults follow station-local midnight and daylight saving', () => {
  assert.deepEqual(samplingDefaults(new Date('2025-01-29T01:40:00Z'), 'America/Vancouver'),
    { date: '2025-01-28', time: '17:40' });
  assert.deepEqual(samplingDefaults(new Date('2026-07-20T07:00:00Z'), 'America/Vancouver'),
    { date: '2026-07-20', time: '00:00' });
  assert.deepEqual(samplingDefaults(new Date('invalid'), 'America/Vancouver'), {});
  assert.deepEqual(samplingDefaults(new Date(0), 'not/a/zone'), {});
  assert.equal(newDraft('AB', { date: '2026-07-20', time: '10:40' }).details?.initials, 'AB');
});

test('wind arrows cover the compass without guessing for custom or blank observations', () => {
  assert.deepEqual(optionsFor('windDirection', null).map(windArrow), ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖']);
  assert.equal(windArrow(' NE '), '↗');
  assert.equal(windArrow('south-west'), '↙');
  assert.equal(windArrow('gusting across the dock'), undefined);
  assert.equal(windArrow(''), undefined);
});
