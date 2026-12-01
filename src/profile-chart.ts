import { parseReading } from './model.ts';
import type { Observation } from './visits.ts';

export type ProfileQuantity = 'temperature' | 'oxygen';
export const profileAxisTitles = {
  temperature: 'Temperature (°C)',
  oxygen: 'Dissolved oxygen (mg/L)',
} as const;
export const depthAxisTitle = 'Depth (m)';

function tickLabel(value: number) {
  const rounded = Number(value.toPrecision(10));
  return rounded < 0 ? `−${-rounded}` : String(rounded);
}

export function profileChart(rows: Observation[], quantity: ProfileQuantity) {
  const dots = new Map<string, { x: number; y: number; count: number }>();
  let xmin = Infinity, xmax = -Infinity, deepest = 0, count = 0;
  for (const row of rows) {
    const x = parseReading(row[quantity]), y = parseReading(row.depth);
    // Keep unplottable rows in the exact readings table, not above the lake surface.
    if (y === null || y < 0) continue;
    deepest = Math.max(deepest, y);
    if (x === null) continue;
    xmin = Math.min(xmin, x);
    xmax = Math.max(xmax, x);
    count++;
    const key = `${x}|${y}`;
    dots.set(key, { x, y, count: (dots.get(key)?.count ?? 0) + 1 });
  }
  if (!count) return null;

  // Label shallow profiles every metre. For deeper profiles, keep the same
  // whole-metre convention with fewer, evenly spaced grid lines.
  const wholeDepth = Math.max(1, Math.ceil(deepest));
  const minStep = wholeDepth <= 5 ? 1 : Math.ceil(wholeDepth / 4);
  const magnitude = 10 ** Math.floor(Math.log10(minStep));
  const step = ([1, 2, 3, 4, 5, 10].find(n => n * magnitude >= minStep) ?? 10) * magnitude;
  const intervals = Math.ceil(wholeDepth / step);
  const depthPosition = (ratio: number) => 6 + 88 * ratio;
  const valuePosition = (ratio: number) => 14 + 72 * ratio;
  const measurementTicks = (xmin === xmax ? [{ value: xmin, ratio: .5 }] :
    [{ value: xmin, ratio: 0 }, { value: xmin / 2 + xmax / 2, ratio: .5 }, { value: xmax, ratio: 1 }])
    .map(({ value, ratio }) => ({ label: tickLabel(value), position: valuePosition(ratio) }))
    .filter((tick, i, ticks) => ticks.findIndex(t => t.label === tick.label) === i);

  return {
    count,
    depthTicks: Array.from({ length: intervals + 1 }, (_, i) => ({
      label: String(i * step), position: depthPosition(i / intervals),
    })),
    measurementTicks,
    points: Array.from(dots, ([key, p]) => ({
      key, count: p.count,
      left: valuePosition(xmin === xmax ? .5 : (p.x - xmin) / (xmax - xmin)),
      top: depthPosition((p.y / step) / intervals),
    })),
  };
}
