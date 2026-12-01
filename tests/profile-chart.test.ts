import assert from 'node:assert/strict';
import { test } from 'node:test';
import { depthAxisTitle, profileAxisTitles, profileChart } from '../src/profile-chart.ts';

const row = (depth: string, temperature: string, oxygen: string) => ({ depth, temperature, oxygen, recorded: true });

test('both profile views have named units, aligned numeric ticks and the same downward depth scale', () => {
  const rows = [row('0', '13.9', '8.7'), row('6', '14.5', '4.1'), row('12', '15.1', '')];
  const temp = profileChart(rows, 'temperature')!;
  const oxygen = profileChart(rows, 'oxygen')!;
  assert.equal(depthAxisTitle, 'Depth (m)');
  assert.equal(profileAxisTitles.temperature, 'Temperature (°C)');
  assert.equal(profileAxisTitles.oxygen, 'Dissolved oxygen (mg/L)');
  assert.deepEqual(temp.depthTicks.map(t => t.label), ['0', '3', '6', '9', '12']);
  assert.deepEqual(oxygen.depthTicks, temp.depthTicks);
  assert.deepEqual(temp.measurementTicks.map(t => t.label), ['13.9', '14.5', '15.1']);
  assert.deepEqual(oxygen.measurementTicks.map(t => t.label), ['4.1', '6.4', '8.7']);
  assert.deepEqual(temp.points.map(p => p.top), [6, 50, 94]);
  assert.deepEqual(temp.points.map(p => p.left), temp.measurementTicks.map(t => t.position));
  assert.equal(oxygen.count, 2);
});

test('constant values get one centered label and overlapping samples retain their count', () => {
  const plot = profileChart([row('0', '', '-0.48'), row('0', '', '-0,48')], 'oxygen')!;
  assert.deepEqual(plot.measurementTicks, [{ label: '−0.48', position: 50 }]);
  assert.equal(plot.points.length, 1);
  assert.equal(plot.points[0].count, 2);
  assert.equal(plot.points[0].top, 6);
  assert.equal(plot.points[0].left, 50);
});

test('an unavailable metric or an invalid depth does not add a plot point', () => {
  assert.equal(profileChart([row('2', '14', ''), row('-1', '', '10'), row('', '', '5')], 'oxygen'), null);
});
