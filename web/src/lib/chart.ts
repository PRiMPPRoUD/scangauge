import type { Reading } from '../types';
import { readingKey, type ValueAssessment } from './anomaly';

export interface ChartPoint {
  x: string;
  y: number;
  anomaly: boolean;
  reason: string | null;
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
