import type { AnomalySensitivity, Reading } from '../types';
import { METRIC_RANGES, withinRange } from './metricRange';

/** A metric needs this many confirmed readings before it has a baseline. */
export const MIN_BASELINE_SAMPLES = 6;

export interface MetricBaseline {
  count: number;
  median: number;
  mad: number;
  p05: number;
  p95: number;
}

export interface ValueAssessment {
  level: 'ok' | 'warn';
  reason: string | null;
  z: number | null;
}

const VOLATILE_METRICS = new Set([
  'Boost Pressure',
  'Manifold Pressure',
  'Fuel Rail Pres',
  'Engine RPM',
  'Fuel Flow',
  'Speed',
  'Engine Load',
  'Instant KPL',
]);

const STABLE_THRESHOLDS: Record<AnomalySensitivity, number> = {
  low: 5.0,
  normal: 3.5,
  high: 2.5,
};

const VOLATILE_EXTRA = 1.5;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  const weight = index - lower;
  return sorted[lower] + (sorted[upper] - sorted[lower]) * weight;
}

/** Robust summary of a metric's confirmed readings, or null while learning. */
export function buildBaseline(values: number[]): MetricBaseline | null {
  const finite = values.filter((value) => Number.isFinite(value));
  if (finite.length < MIN_BASELINE_SAMPLES) return null;

  const sorted = [...finite].sort((a, b) => a - b);
  const center = median(sorted);
  const mad = median(finite.map((value) => Math.abs(value - center)));

  return {
    count: finite.length,
    median: center,
    mad,
    p05: percentile(sorted, 5),
    p95: percentile(sorted, 95),
  };
}

/**
 * Robust z-score. MAD can legitimately be zero (six identical readings); fall
 * back to a small floor so a different value still produces a finite score.
 */
export function robustZ(value: number, baseline: MetricBaseline): number {
  const scale =
    baseline.mad > 0
      ? baseline.mad
      : Math.max(1, Math.abs(baseline.median) * 0.05);
  return (0.6745 * (value - baseline.median)) / scale;
}

export function thresholdFor(
  metric: string,
  sensitivity: AnomalySensitivity,
): number {
  const base = STABLE_THRESHOLDS[sensitivity];
  return VOLATILE_METRICS.has(metric) ? base + VOLATILE_EXTRA : base;
}

function formatReasonNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  return String(Number(value.toFixed(2)));
}

export function assessValue(
  metric: string,
  value: number,
  baseline: MetricBaseline | null,
  sensitivity: AnomalySensitivity,
): ValueAssessment {
  const range = METRIC_RANGES[metric];
  if (range && !withinRange(value, range)) {
    const [min, max] = range;
    return {
      level: 'warn',
      reason: `Outside the gauge's possible range (${formatReasonNumber(min)}–${formatReasonNumber(max)})`,
      z: null,
    };
  }

  if (!baseline) return { level: 'ok', reason: null, z: null };

  const z = robustZ(value, baseline);
  if (Math.abs(z) > thresholdFor(metric, sensitivity)) {
    return {
      level: 'warn',
      reason: `Outside the usual range for this car (${formatReasonNumber(baseline.p05)}–${formatReasonNumber(baseline.p95)})`,
      z,
    };
  }

  return { level: 'ok', reason: null, z };
}

/** Build a baseline per metric from stored readings. */
export function baselinesForReadings(
  readings: Reading[],
): Map<string, MetricBaseline> {
  const valuesByMetric = new Map<string, number[]>();
  for (const reading of readings) {
    const values = valuesByMetric.get(reading.metric);
    if (values) {
      values.push(reading.value);
    } else {
      valuesByMetric.set(reading.metric, [reading.value]);
    }
  }

  const baselines = new Map<string, MetricBaseline>();
  for (const [metric, values] of valuesByMetric) {
    const baseline = buildBaseline(values);
    if (baseline) baselines.set(metric, baseline);
  }
  return baselines;
}

/** Stable lookup key so Dashboard and Charts can match a stored reading. */
export function readingKey(
  reading: Pick<Reading, 'metric' | 'timestamp' | 'id'>,
): string {
  return `${reading.metric}|${reading.timestamp}|${reading.id ?? ''}`;
}

/**
 * Assess every reading against the readings that came before it, so a point is
 * never judged using its own value. Returns only warnings, keyed by readingKey.
 */
export function detectAnomalies(
  readings: Reading[],
  sensitivity: AnomalySensitivity,
): Map<string, ValueAssessment> {
  const byMetric = new Map<string, Reading[]>();
  for (const reading of readings) {
    const group = byMetric.get(reading.metric);
    if (group) {
      group.push(reading);
    } else {
      byMetric.set(reading.metric, [reading]);
    }
  }

  const anomalies = new Map<string, ValueAssessment>();
  for (const [metric, group] of byMetric) {
    const ordered = [...group].sort(
      (a, b) => a.timestamp - b.timestamp || (a.id ?? 0) - (b.id ?? 0),
    );

    for (let index = 0; index < ordered.length; index++) {
      const baseline = buildBaseline(
        ordered.slice(0, index).map((reading) => reading.value),
      );
      const assessment = assessValue(
        metric,
        ordered[index].value,
        baseline,
        sensitivity,
      );
      if (assessment.level === 'warn') {
        anomalies.set(readingKey(ordered[index]), assessment);
      }
    }
  }
  return anomalies;
}
