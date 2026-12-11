import { describe, expect, it } from 'vitest';
import {
  MIN_BASELINE_SAMPLES,
  assessValue,
  baselinesForReadings,
  buildBaseline,
  detectAnomalies,
  readingKey,
  robustZ,
  thresholdFor,
} from './anomaly';
import type { Reading } from '../types';

const reading = (
  metric: string,
  value: number,
  timestamp: number,
  id?: number,
): Reading => ({
  id,
  metric,
  value,
  timestamp,
  source: 'manual',
  screenTab: 1,
});

describe('buildBaseline', () => {
  it('needs six readings before a baseline exists', () => {
    expect(MIN_BASELINE_SAMPLES).toBe(6);
    expect(buildBaseline([1, 2, 3, 4, 5])).toBeNull();
    expect(buildBaseline([1, 2, 3, 4, 5, 6])).not.toBeNull();
  });

  it('computes median, MAD, and percentiles', () => {
    const baseline = buildBaseline([10, 11, 12, 13, 14, 15])!;
    expect(baseline.count).toBe(6);
    expect(baseline.median).toBe(12.5);
    expect(baseline.mad).toBe(1.5);
    expect(baseline.p05).toBeCloseTo(10.25);
    expect(baseline.p95).toBeCloseTo(14.75);
  });

  it('keeps a zero MAD instead of dropping the baseline', () => {
    const baseline = buildBaseline([5, 5, 5, 5, 5, 5])!;
    expect(baseline.mad).toBe(0);
  });
});

describe('assessValue', () => {
  it('flags a hard-range violation even without history', () => {
    const result = assessValue('Coolant Temp', 999, null, 'normal');
    expect(result.level).toBe('warn');
    expect(result.reason).toMatch(/possible range/);
  });

  it('reports the hard range even when a baseline exists', () => {
    const baseline = buildBaseline([90, 92, 94, 96, 98, 100])!;
    const result = assessValue('Coolant Temp', 999, baseline, 'normal');
    expect(result.level).toBe('warn');
    expect(result.reason).toMatch(/possible range/);
    expect(result.z).toBeNull();
  });

  it('does not warn at the hard-range boundary', () => {
    expect(assessValue('Coolant Temp', 150, null, 'normal').level).toBe('ok');
    expect(assessValue('Coolant Temp', -40, null, 'normal').level).toBe('ok');
  });

  it('leaves a value near the median alone', () => {
    const baseline = buildBaseline([90, 92, 94, 96, 98, 100])!;
    expect(assessValue('Coolant Temp', 95, baseline, 'normal').level).toBe('ok');
  });

  it('warns when a value is far from the learned median', () => {
    const baseline = buildBaseline([90, 92, 94, 96, 98, 100])!;
    const result = assessValue('Coolant Temp', 140, baseline, 'normal');
    expect(result.level).toBe('warn');
    expect(result.reason).toMatch(/usual range/);
    expect(result.z).not.toBeNull();
  });

  it('does not divide by zero when MAD is zero', () => {
    const baseline = buildBaseline([5, 5, 5, 5, 5, 5])!;
    expect(robustZ(5, baseline)).toBe(0);
    expect(Number.isFinite(robustZ(100, baseline))).toBe(true);
    expect(assessValue('Coolant Temp', 5, baseline, 'normal').level).toBe('ok');
    expect(assessValue('Coolant Temp', 100, baseline, 'normal').level).toBe('warn');
  });

  it('accepts unknown metrics without history', () => {
    expect(assessValue('Unlisted Metric', 42, null, 'normal').level).toBe('ok');
  });
});

describe('thresholdFor', () => {
  it('gives volatile metrics a wider threshold', () => {
    expect(thresholdFor('Coolant Temp', 'normal')).toBe(3.5);
    expect(thresholdFor('Engine RPM', 'normal')).toBe(5.0);
  });

  it('changes with sensitivity', () => {
    expect(thresholdFor('Coolant Temp', 'low')).toBe(5.0);
    expect(thresholdFor('Coolant Temp', 'high')).toBe(2.5);
    expect(thresholdFor('Engine RPM', 'low')).toBe(6.5);
    expect(thresholdFor('Engine RPM', 'high')).toBe(4.0);
  });
});

describe('detectAnomalies', () => {
  it('assesses each reading only against earlier readings', () => {
    const readings = [
      reading('A', 10, 1, 1),
      reading('A', 10, 2, 2),
      reading('A', 10, 3, 3),
      reading('A', 10, 4, 4),
      reading('A', 10, 5, 5),
      reading('A', 10, 6, 6),
      reading('A', 100, 7, 7),
    ];

    const anomalies = detectAnomalies(readings, 'normal');
    expect(anomalies.size).toBe(1);
    expect(anomalies.has(readingKey(readings[6]))).toBe(true);
    expect(anomalies.has(readingKey(readings[0]))).toBe(false);
  });

  it('returns nothing during cold start', () => {
    const readings = [reading('A', 10, 1, 1), reading('A', 500, 2, 2)];
    expect(detectAnomalies(readings, 'normal').size).toBe(0);
  });

  it('keys anomalies so Dashboard and Charts can look them up', () => {
    const r = reading('A', 10, 1, 42);
    expect(readingKey(r)).toBe('A|1|42');
    expect(readingKey(reading('A', 10, 1))).toBe('A|1|');
  });
});

describe('baselinesForReadings', () => {
  it('groups readings per metric', () => {
    const readings = [1, 2, 3, 4, 5, 6].map((value, index) =>
      reading('A', value, index),
    );
    readings.push(...[7, 8, 9, 10, 11, 12].map((value, index) =>
      reading('B', value, index),
    ));

    const baselines = baselinesForReadings(readings);
    expect(baselines.get('A')?.count).toBe(6);
    expect(baselines.get('B')?.count).toBe(6);
    expect(baselines.get('C')).toBeUndefined();
  });
});
