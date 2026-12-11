import type { Reading } from '../types';
import { readingKey, type ValueAssessment } from './anomaly';

export interface ChartPoint {
  x: string;
  y: number;
  anomaly: boolean;
  reason: string | null;
}

/** Distinct, colorblind-friendlier order: blue, amber, mint, violet, rose, cyan. */
export const CHART_COLORS = [
  '#4d8dff',
  '#f5b544',
  '#34d399',
  '#c084fc',
  '#fb7185',
  '#22d3ee',
  '#facc15',
  '#94a3b8',
] as const;

export interface ChartSeries {
  metric: string;
  color: string;
  /** Plotted values (normalized 0–100 when requested), null where missing. */
  data: Array<number | null>;
  /** Real reading values, aligned with `data`. Used for tooltips. */
  raw: Array<number | null>;
  anomalies: boolean[];
  reasons: Array<string | null>;
}

export interface MultiChartData {
  labels: string[];
  series: ChartSeries[];
}

/** Last `limit` readings, oldest first, with anomaly flags when supplied. */
export function chartPoints(
  readings: Reading[],
  limit = 30,
  anomalies: Map<string, ValueAssessment> = new Map(),
): ChartPoint[] {
  const sorted = [...readings].sort((a, b) => a.timestamp - b.timestamp);
  return sorted.slice(-limit).map((reading) => {
    const assessment = anomalies.get(readingKey(reading));
    return {
      x: new Date(reading.timestamp).toLocaleDateString(),
      y: reading.value,
      anomaly: assessment !== undefined,
      reason: assessment?.reason ?? null,
    };
  });
}

/**
 * Align several metrics on one time axis. Scans save every metric with the
 * same timestamp, so exact-timestamp alignment mostly lines up; manual
 * entries leave null gaps. `limit` counts distinct timestamps across all
 * selected metrics, so every series shares the same window.
 *
 * With `normalize`, each series is scaled to 0–100 by its own min/max in the
 * window (a flat series sits at 50) so unlike units can be compared; `raw`
 * keeps the real values for tooltips either way.
 */
export function multiChartData(
  readings: Reading[],
  metricNames: string[],
  limit = 30,
  anomalies: Map<string, ValueAssessment> = new Map(),
  normalize = false,
): MultiChartData {
  const selected = readings.filter((reading) => metricNames.includes(reading.metric));
  const timestamps = [...new Set(selected.map((reading) => reading.timestamp))]
    .sort((a, b) => a - b)
    .slice(-limit);
  const labels = timestamps.map((timestamp) =>
    new Date(timestamp).toLocaleDateString(),
  );
  const indexByTimestamp = new Map(timestamps.map((ts, i) => [ts, i]));

  const series = metricNames.map((metric, seriesIndex) => {
    const raw: Array<number | null> = timestamps.map(() => null);
    const flags: boolean[] = timestamps.map(() => false);
    const reasons: Array<string | null> = timestamps.map(() => null);

    for (const reading of selected) {
      if (reading.metric !== metric) continue;
      const index = indexByTimestamp.get(reading.timestamp);
      if (index === undefined) continue;
      raw[index] = reading.value;
      const assessment = anomalies.get(readingKey(reading));
      if (assessment !== undefined) {
        flags[index] = true;
        reasons[index] = assessment.reason ?? null;
      }
    }

    let data: Array<number | null> = raw;
    if (normalize) {
      const present = raw.filter((value): value is number => value !== null);
      const min = present.length > 0 ? Math.min(...present) : 0;
      const max = present.length > 0 ? Math.max(...present) : 0;
      data = raw.map((value) => {
        if (value === null) return null;
        if (max === min) return 50;
        return ((value - min) / (max - min)) * 100;
      });
    }

    return {
      metric,
      color: CHART_COLORS[seriesIndex % CHART_COLORS.length],
      data,
      raw,
      anomalies: flags,
      reasons,
    };
  });

  return { labels, series };
}
