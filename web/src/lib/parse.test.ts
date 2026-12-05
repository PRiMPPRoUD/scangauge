import { describe, expect, it } from 'vitest';
import { parseNumber } from './parse';

describe('parseNumber', () => {
  it('parses integers and decimals', () => {
    expect(parseNumber('105')).toBe(105);
    expect(parseNumber('-9.4')).toBe(-9.4);
    expect(parseNumber('14.50')).toBe(14.5);
    expect(parseNumber('RPM 748')).toBe(748);
    expect(parseNumber('1,234')).toBe(1234);
  });

  it('rejects text without numbers', () => {
    expect(parseNumber('Coolant Temp')).toBeNull();
    expect(parseNumber('ScanGauge III')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });
});
