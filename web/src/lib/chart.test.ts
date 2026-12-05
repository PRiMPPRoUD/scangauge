import { describe, expect, it } from 'vitest';
import { chartPoints } from './chart';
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

it('formats x labels as short local dates', () => {
  const points = chartPoints([r(5, Date.UTC(2026, 0, 2, 12))], 10);
  expect(points).toHaveLength(1);
  expect(points[0].x.length).toBeGreaterThan(0);
});
