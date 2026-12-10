import { describe, expect, it } from 'vitest';
import { formatMetricValue, formatValue } from './format';

describe('formatMetricValue', () => {
  it('restores the decimal places the gauge prints', () => {
    expect(formatMetricValue('Battery Voltage', 14)).toBe('14.0');
    expect(formatMetricValue('Instant KPL', 0)).toBe('0.00');
    expect(formatMetricValue('Barometric Pres', 14.5)).toBe('14.50');
    expect(formatMetricValue('Fuel Flow', 1.29)).toBe('1.29');
  });

  it('keeps whole-number readings whole', () => {
    expect(formatMetricValue('Engine RPM', 756)).toBe('756');
    expect(formatMetricValue('Engine Load', 28)).toBe('28');
    expect(formatMetricValue('TFT', 75)).toBe('75');
  });

  it('falls back to the generic formatter for unknown metrics', () => {
    expect(formatMetricValue('Unknown', 2.5)).toBe('2.5');
    expect(formatMetricValue('', 9)).toBe('9');
  });
});

describe('formatValue', () => {
  it('drops trailing zeros', () => {
    expect(formatValue(14)).toBe('14');
    expect(formatValue(2.5)).toBe('2.5');
    expect(formatValue(1.29)).toBe('1.29');
  });
});
