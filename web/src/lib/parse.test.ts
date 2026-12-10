import { describe, expect, it } from 'vitest';
import {
  bestMatchingMetric,
  nearestLabel,
  normalizeBox,
  parseNumber,
  wordsToCandidates,
} from './parse';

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

const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });

describe('nearestLabel', () => {
  it('picks the nearest label above the value', () => {
    const value = box(0.40, 0.50, 0.50, 0.55);
    const items = [
      { text: 'Coolant Temp', box: box(0.38, 0.42, 0.54, 0.46) },
      { text: 'Intake Temp', box: box(0.38, 0.20, 0.54, 0.24) },
    ];
    expect(nearestLabel(value, items)).toBe('Coolant Temp');
  });

  it('ignores a non-Engine-Load label below the value', () => {
    const value = box(0.40, 0.50, 0.50, 0.55);
    const items = [{ text: 'Coolant Temp', box: box(0.38, 0.60, 0.54, 0.64) }];
    expect(nearestLabel(value, items)).toBeNull();
  });

  it('picks the Engine Load label below its value', () => {
    const value = box(0.42, 0.50, 0.52, 0.55);
    const items = [
      { text: 'Speed', box: box(0.40, 0.30, 0.50, 0.34) },
      { text: 'Engine Load', box: box(0.40, 0.57, 0.58, 0.61) },
    ];
    expect(nearestLabel(value, items)).toBe('Engine Load');
  });

  it('picks Engine or Load when Tesseract splits the label', () => {
    const value = box(0.42, 0.50, 0.52, 0.55);
    const items = [{ text: 'Load', box: box(0.40, 0.57, 0.48, 0.61) }];
    expect(nearestLabel(value, items)).toBe('Load');
  });

  it('joins split words that belong to the same label line', () => {
    const value = box(0.45, 0.50, 0.55, 0.55);
    const items = [
      { text: 'Manifold', box: box(0.38, 0.42, 0.46, 0.46) },
      { text: 'Pruessure', box: box(0.465, 0.42, 0.55, 0.46) },
      { text: 'Coolant', box: box(0.60, 0.42, 0.66, 0.46) },
    ];
    expect(nearestLabel(value, items)).toBe('Manifold Pruessure');
  });

  it('skips numeric labels', () => {
    const value = box(0.40, 0.50, 0.50, 0.55);
    const items = [
      { text: '123', box: box(0.40, 0.44, 0.50, 0.48) },
      { text: 'Engine RPM', box: box(0.38, 0.40, 0.54, 0.45) },
    ];
    expect(nearestLabel(value, items)).toBe('Engine RPM');
  });

  it('requires horizontal overlap', () => {
    const value = box(0.10, 0.50, 0.20, 0.55);
    const items = [{ text: 'Far Right', box: box(0.80, 0.42, 0.96, 0.46) }];
    expect(nearestLabel(value, items)).toBeNull();
  });
});

describe('wordsToCandidates', () => {
  it('builds candidates and skips the bottom tab strip', () => {
    const words = [
      { text: 'Coolant Temp', box: box(0.38, 0.42, 0.54, 0.46) },
      { text: '105', box: box(0.40, 0.50, 0.50, 0.55) },
      { text: '1', box: box(0.10, 0.93, 0.12, 0.97) },
      { text: '2', box: box(0.50, 0.93, 0.52, 0.97) },
    ];
    const out = wordsToCandidates(words, 1);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ label: 'Coolant Temp', value: 105, screenTab: 1 });
  });

  it('does not treat sensor names like B1S1 as readings', () => {
    const words = [
      { text: 'Cat Temp B1S1', box: box(0.38, 0.42, 0.54, 0.46) },
      { text: 'B1S1', box: box(0.44, 0.46, 0.50, 0.48) },
      { text: '650', box: box(0.40, 0.50, 0.50, 0.55) },
    ];
    const out = wordsToCandidates(words, 2);
    expect(out.map((candidate) => candidate.value)).toEqual([650]);
  });

  it('returns an empty list for a blank photo', () => {
    expect(wordsToCandidates([], 2)).toEqual([]);
  });
});

describe('bestMatchingMetric', () => {
  const names = [
    'Engine RPM',
    'Coolant Temp',
    'Fuel Rail Pres',
    'Manifold Pressure',
    'Fuel Level',
    'Cat Temp B1S1',
    'Cat Temp B1S2',
    'A/F B1S1',
    'Engine Load',
  ];

  it('matches exact and partial labels', () => {
    expect(bestMatchingMetric('Coolant Temp', names)).toBe('Coolant Temp');
    expect(bestMatchingMetric('RPM', names)).toBe('Engine RPM');
    expect(bestMatchingMetric('', names)).toBe('');
    expect(bestMatchingMetric('Unknown', names)).toBe('');
  });

  it('matches the gauge spellings and OCR variants', () => {
    expect(bestMatchingMetric('Feul Level', names)).toBe('Fuel Level');
    expect(bestMatchingMetric('Manifold Pruessure', names)).toBe('Manifold Pressure');
    expect(bestMatchingMetric('AF B1S1', names)).toBe('A/F B1S1');
    expect(bestMatchingMetric('Cat Temp B1S2', names)).toBe('Cat Temp B1S2');
    expect(bestMatchingMetric('Load', names)).toBe('Engine Load');
  });
});

describe('normalizeBox', () => {
  it('divides pixel coordinates by image size', () => {
    expect(normalizeBox(box(10, 20, 110, 60), 200, 100)).toEqual({
      x0: 0.05,
      y0: 0.2,
      x1: 0.55,
      y1: 0.6,
    });
  });
});
