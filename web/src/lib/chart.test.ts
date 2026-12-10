import { describe, expect, it } from 'vitest';
import { chartPoints } from './chart';
import { readingKey } from './anomaly';
import type { Reading } from '../types';

const r = (value: number, timestamp: number): Reading => ({
  metric: 'A',
  value,
  timestamp,
  source: 'manual',
  screenTab: 1,
});

it('returns the last N points in chronological order', () => {
  const points = chartPoints([r(1, 1000), r(2, 2000), r(3, 3000)], 2);
  expect(points.map((p) => p.y)).toEqual([2, 3]);
});

it('marks anomalous points with their reason', () => {
  const readings = [r(1, 1000), r(2, 2000)];
  const anomalies = new Map([
    [
      readingKey(readings[1]),
      { level: 'warn' as const, reason: 'Outside the usual range', z: 5 },
    ],
  ]);

  const points = chartPoints(readings, 10, anomalies);
  expect(points[0].anomaly).toBe(false);
  expect(points[0].reason).toBeNull();
  expect(points[1].anomaly).toBe(true);
  expect(points[1].reason).toBe('Outside the usual range');
});

it('formats x labels as short local dates', () => {
  const points = chartPoints([r(5, Date.UTC(2026, 0, 2, 12))], 10);
  expect(points).toHaveLength(1);
  expect(points[0].x.length).toBeGreaterThan(0);
});
