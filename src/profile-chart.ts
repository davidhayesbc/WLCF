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

  const minStep = Math.max(1, deepest) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(minStep));
  const step = ([1, 1.25, 2, 2.5, 3, 4, 5, 7.5, 10].find(n => n * magnitude >= minStep) ?? 10) * magnitude;
  const depthMax = 4 * step;
  const depthPosition = (ratio: number) => 6 + 88 * ratio;
  const valuePosition = (ratio: number) => 14 + 72 * ratio;
  const measurementTicks = (xmin === xmax ? [{ value: xmin, ratio: .5 }] :
    [{ value: xmin, ratio: 0 }, { value: xmin / 2 + xmax / 2, ratio: .5 }, { value: xmax, ratio: 1 }])
    .map(({ value, ratio }) => ({ label: tickLabel(value), position: valuePosition(ratio) }))
    .filter((tick, i, ticks) => ticks.findIndex(t => t.label === tick.label) === i);

  return {
    count,
    depthTicks: [0, 1, 2, 3, 4].map(i => ({ label: tickLabel(i * step), position: depthPosition(i / 4) })),
    measurementTicks,
    points: Array.from(dots, ([key, p]) => ({
      key, count: p.count,
      left: valuePosition(xmin === xmax ? .5 : (p.x - xmin) / (xmax - xmin)),
      top: depthPosition(p.y / depthMax),
    })),
  };
}
