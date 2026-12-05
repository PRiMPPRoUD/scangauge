import type { Reading } from '../types';

/**
 * Given a newest-first list, return the first reading seen for each metric.
 */
export function latestPerMetricFromList(readings: Reading[]): Record<string, Reading> {
  const result: Record<string, Reading> = {};
  for (const reading of readings) {
    if (!(reading.metric in result)) {
      result[reading.metric] = reading;
    }
  }
  return result;
}
