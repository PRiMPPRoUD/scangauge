import { describe, expect, it } from 'vitest';
import samples from './__fixtures__/gauge-samples.json';
import { detectGaugeRegion, filterWordsToRegion, layoutForTab } from './gauge';
import { wordsToCandidates } from './parse';
import { assignCandidates, buildTemplate, templateRows } from './template';
import type { OcrCandidate, OcrWord } from '../types';

const sampleData = samples as Record<
  string,
  { width: number; height: number; words: OcrWord[] }
>;

function realCells(sample: string, tab: 1 | 2 | 3) {
  const data = sampleData[sample];
  const region = detectGaugeRegion(data.words, data.width, data.height, layoutForTab(tab));
  const scoped = region ? filterWordsToRegion(data.words, region) : data.words;
  const candidates = wordsToCandidates(scoped, tab);
  return buildTemplate(candidates, assignCandidates(candidates, tab), tab);
}

function candidate(
  id: string,
  label: string,
  value: number,
  x: number,
  y: number,
): OcrCandidate {
  return {
    id,
    label,
    value,
    bbox: { x0: x - 0.03, y0: y - 0.02, x1: x + 0.03, y1: y + 0.02 },
    screenTab: 1,
  };
}

describe('templateRows', () => {
  it('lays tab 1 out as three rows of three in device order', () => {
    expect(templateRows(1)).toEqual([
      ['Boost Pressure', 'Manifold Pressure', 'Coolant Temp'],
      ['Fuel Rail Pres', 'Ambient Temp', 'Barometric Pres'],
      ['Engine RPM', 'Intake Temp', 'Fuel Flow'],
    ]);
  });

  it('lays tab 3 out as two rows with the last row shorter', () => {
    expect(templateRows(3)).toEqual([
      ['Boost Pressure', 'TFT', 'Instant KPL'],
      ['Trip KPL', 'Engine Load'],
    ]);
  });
});

describe('assignCandidates', () => {
  it('assigns a reading to the metric named by its label regardless of OCR order', () => {
    const mapping = assignCandidates(
      [
        candidate('a', 'Engine RPM', 3200, 0.5, 0.7),
        candidate('b', 'Coolant Temp', 105, 0.5, 0.3),
      ],
      1,
    );

    expect(mapping).toEqual({ b: 'Coolant Temp', a: 'Engine RPM' });
  });

  it('falls back to the gauge position when the label is unreadable', () => {
    const mapping = assignCandidates(
      [
        candidate('a', '', 9.4, 0.2, 0.2),
        candidate('b', '', 5.1, 0.5, 0.2),
        candidate('c', '', 105, 0.8, 0.2),
      ],
      1,
    );

    expect(mapping).toEqual({
      a: 'Boost Pressure',
      b: 'Manifold Pressure',
      c: 'Coolant Temp',
    });
  });

  it('never puts two readings on the same metric', () => {
    const mapping = assignCandidates(
      [
        candidate('a', 'Coolant Temp', 105, 0.2, 0.2),
        candidate('b', 'Coolant Temp', 106, 0.5, 0.2),
      ],
      1,
    );

    const assigned = Object.values(mapping).filter(Boolean);
    expect(new Set(assigned).size).toBe(assigned.length);
  });
});

describe('buildTemplate', () => {
  it('returns every metric in device order and leaves unread values empty', () => {
    const cells = buildTemplate(
      [candidate('a', 'Fuel Flow', 2.1, 0.8, 0.8)],
      { a: 'Fuel Flow' },
      1,
    );

    expect(cells.map((cell) => cell.metric)).toEqual([
      'Boost Pressure',
      'Manifold Pressure',
      'Coolant Temp',
      'Fuel Rail Pres',
      'Ambient Temp',
      'Barometric Pres',
      'Engine RPM',
      'Intake Temp',
      'Fuel Flow',
    ]);
    expect(cells.find((cell) => cell.metric === 'Fuel Flow')?.candidate?.value).toBe(2.1);
    expect(cells.find((cell) => cell.metric === 'Coolant Temp')?.candidate).toBeNull();
  });

  it('drops a reading the user marked as ignored', () => {
    const cells = buildTemplate(
      [candidate('a', 'Coolant Temp', 105, 0.2, 0.2)],
      { a: '' },
      1,
    );

    expect(cells.find((cell) => cell.metric === 'Coolant Temp')?.candidate).toBeNull();
  });
});

describe('real gauge photos', () => {
  it('places the tab 1 readings in their real gauge cells', () => {
    const cells = realCells('6248', 1);
    const value = (metric: string) =>
      cells.find((cell) => cell.metric === metric)?.candidate?.value;

    expect(value('Coolant Temp')).toBe(105);
    expect(value('Engine RPM')).toBe(748);
  });

  it('places the tab 2 readings in their real gauge cells', () => {
    const cells = realCells('6249', 2);
    const value = (metric: string) =>
      cells.find((cell) => cell.metric === metric)?.candidate?.value;

    expect(value('Fuel Level')).toBe(11);
    expect(value('Battery Voltage')).toBe(12.7);
  });
});
