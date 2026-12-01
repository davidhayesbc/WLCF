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

test('a 0 to 5 m profile shows every whole metre, aligned to both sets of readings', () => {
  const rows = Array.from({ length: 6 }, (_, i) => row(String(i), String(16 - i), String(8 - i)));
  for (const quantity of ['temperature', 'oxygen'] as const) {
    const plot = profileChart(rows, quantity)!;
    assert.deepEqual(plot.depthTicks.map(t => t.label), ['0', '1', '2', '3', '4', '5']);
    assert.deepEqual(plot.points.map(p => p.top), plot.depthTicks.map(t => t.position));
  }
});

test('fractional samples keep their exact position between whole-metre ticks', () => {
  const plot = profileChart([row('0', '16', '8'), row('2.4', '15', '7')], 'temperature')!;
  assert.deepEqual(plot.depthTicks.map(t => t.label), ['0', '1', '2', '3']);
  assert.ok(plot.points[1].top > plot.depthTicks[2].position);
  assert.ok(plot.points[1].top < plot.depthTicks[3].position);
  assert.ok(Math.abs(plot.points[1].top - (6 + 88 * (2.4 / 3))) < 1e-9);
});

test('deeper profiles stay readable, and missing intermediate depths draw no points', () => {
  const plot = profileChart([row('0', '15', '8'), row('19', '5', '4')], 'temperature')!;
  assert.deepEqual(plot.depthTicks.map(t => t.label), ['0', '5', '10', '15', '20']);
  assert.equal(plot.points.length, 2);
  assert.ok(plot.points[1].top < plot.depthTicks.at(-1)!.position);
});
