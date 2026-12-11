import { describe, expect, it } from 'vitest';
import { chartPoints, multiChartData } from './chart';
import { readingKey } from './anomaly';
import type { Reading } from '../types';

const r = (value: number, timestamp: number, metric = 'A'): Reading => ({
  metric,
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

describe('multiChartData', () => {
  it('keeps each series on its own real timestamps (no exact-match alignment)', () => {
    // Real scans save one tab at a time, so metrics from different tabs
    // never share a timestamp. Each series must still carry its points.
    const readings = [
      r(1, 1000, 'A'),
      r(3, 3000, 'A'),
      r(20, 2000, 'B'),
      r(30, 4000, 'B'),
    ];

    const data = multiChartData(readings, ['A', 'B']);
    expect(data.series.map((s) => s.metric)).toEqual(['A', 'B']);
    expect(data.series[0].points.map((p) => [p.x, p.y])).toEqual([
      [1000, 1],
      [3000, 3],
    ]);
    expect(data.series[1].points.map((p) => [p.x, p.y])).toEqual([
      [2000, 20],
      [4000, 30],
    ]);
    expect(data.series[0].color).not.toBe(data.series[1].color);
  });

  it('normalizes each series to 0-100 by its own range, keeping raw values', () => {
    const readings = [r(10, 1000, 'A'), r(20, 2000, 'A'), r(30, 3000, 'A')];

    const data = multiChartData(readings, ['A'], 30, new Map(), true);
    expect(data.series[0].points.map((p) => p.y)).toEqual([0, 50, 100]);
    expect(data.series[0].points.map((p) => p.raw)).toEqual([10, 20, 30]);
  });

  it('normalizes a flat series to the middle', () => {
    const readings = [r(7, 1000, 'A'), r(7, 2000, 'A')];

    const data = multiChartData(readings, ['A'], 30, new Map(), true);
    expect(data.series[0].points.map((p) => p.y)).toEqual([50, 50]);
  });

  it('attaches anomaly flags and reasons to their own points', () => {
    const hot = r(30, 3000, 'B');
    const anomalies = new Map([
      [
        readingKey(hot),
        { level: 'warn' as const, reason: 'Outside the usual range', z: 5 },
      ],
    ]);
    const readings = [r(20, 2000, 'B'), hot];

    const data = multiChartData(readings, ['B'], 30, anomalies);
    expect(data.series[0].points.map((p) => p.anomaly)).toEqual([false, true]);
    expect(data.series[0].points.map((p) => p.reason)).toEqual([
      null,
      'Outside the usual range',
    ]);
  });

  it('keeps only points inside the last limit distinct timestamps', () => {
    const readings = [
      r(1, 1000, 'A'),
      r(2, 2000, 'A'),
      r(3, 3000, 'A'),
      r(4, 4000, 'A'),
      r(9, 500, 'B'),
    ];

    const data = multiChartData(readings, ['A', 'B'], 2);
    expect(data.series[0].points.map((p) => p.y)).toEqual([3, 4]);
    expect(data.series[1].points).toEqual([]);
  });
});

it('formats x labels as short local dates', () => {
  const points = chartPoints([r(5, Date.UTC(2026, 0, 2, 12))], 10);
  expect(points).toHaveLength(1);
  expect(points[0].x.length).toBeGreaterThan(0);
});
