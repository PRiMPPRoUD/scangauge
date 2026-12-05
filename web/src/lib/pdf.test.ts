import { describe, expect, it } from 'vitest';
import { reportFileName, reportRows } from './pdf';
import type { Reading } from '../types';

const r: Reading = {
  metric: 'Coolant Temp',
  value: 105.25,
  timestamp: Date.UTC(2026, 0, 2, 12),
  source: 'photo',
  screenTab: 1,
};

it('builds a header plus one row per reading', () => {
  const rows = reportRows([r]);
  expect(rows[0]).toEqual(['Metric', 'Value', 'Timestamp']);
  expect(rows[1][0]).toBe('Coolant Temp');
  expect(rows[1][1]).toBe('105.25');
  expect(rows[1][2].length).toBeGreaterThan(0);
});

it('names the file with the timestamp', () => {
  expect(reportFileName(1767355200000)).toBe('ScanGauge-Report-1767355200.pdf');
});
