import type { Reading } from '../types';

export interface ChartPoint {
  x: string;
  y: number;
}

/** Last `limit` readings, oldest first, with a short local date label. */
export function chartPoints(readings: Reading[], limit = 30): ChartPoint[] {
  const sorted = [...readings].sort((a, b) => a.timestamp - b.timestamp);
  return sorted.slice(-limit).map((reading) => ({
    x: new Date(reading.timestamp).toLocaleDateString(),
    y: reading.value,
  }));
}
