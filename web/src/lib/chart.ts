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

export interface ChartSeriesPoint {
  /** Reading timestamp (ms) — each series keeps its own, no alignment needed. */
  x: number;
  /** Plotted value: normalized 0–100 when requested, otherwise the raw value. */
  y: number;
  /** Real reading value, used for tooltips. */
  raw: number;
  anomaly: boolean;
  reason: string | null;
}

export interface ChartSeries {
  metric: string;
  color: string;
  points: ChartSeriesPoint[];
}

export interface MultiChartData {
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
 * Collect several metrics as timestamped points on one shared time axis.
 * Scans save readings tab by tab, so different metrics rarely share an
 * exact timestamp — aligning everything onto one label grid left most
 * series as isolated dots. Instead each point keeps its real timestamp
 * and the chart connects them along actual time.
 *
 * `limit` counts distinct timestamps across all selected metrics, so
 * every series shows the same recent window.
 *
 * With `normalize`, each series is scaled to 0–100 by its own min/max in
 * the window (a flat series sits at 50) so unlike units can be compared;
 * `raw` keeps the real values for tooltips either way.
 */
export function multiChartData(
  readings: Reading[],
  metricNames: string[],
  limit = 30,
  anomalies: Map<string, ValueAssessment> = new Map(),
  normalize = false,
): MultiChartData {
  const selected = readings.filter((reading) => metricNames.includes(reading.metric));
  const timestamps = [...new Set(selected.map((reading) => reading.timestamp))].sort(
    (a, b) => a - b,
  );
  const windowStart =
    timestamps.length > 0 ? timestamps[Math.max(0, timestamps.length - limit)] : Infinity;

  const series = metricNames.map((metric, seriesIndex) => {
    const own = selected
      .filter((reading) => reading.metric === metric && reading.timestamp >= windowStart)
      .sort((a, b) => a.timestamp - b.timestamp);

    const values = own.map((reading) => reading.value);
    const min = values.length > 0 ? Math.min(...values) : 0;
    const max = values.length > 0 ? Math.max(...values) : 0;

    const points = own.map((reading) => {
      const assessment = anomalies.get(readingKey(reading));
      let y = reading.value;
      if (normalize) {
        y = max === min ? 50 : ((reading.value - min) / (max - min)) * 100;
      }
      return {
        x: reading.timestamp,
        y,
        raw: reading.value,
        anomaly: assessment !== undefined,
        reason: assessment?.reason ?? null,
      };
    });

    return {
      metric,
      color: CHART_COLORS[seriesIndex % CHART_COLORS.length],
      points,
    };
  });

  return { series };
}
