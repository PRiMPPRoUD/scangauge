import { describe, expect, it } from 'vitest';
import pct from './__fixtures__/gauge-pct.json';
import samples from './__fixtures__/gauge-samples.json';
import newPct from './__fixtures__/gauge-new.json';
import newSamples from './__fixtures__/gauge-new-samples.json';
import { wordsToCandidates } from './parse';
import {
  applyCellReads,
  chooseCellValue,
  mergeMetricCells,
  metricCells,
  parseCellText,
  selectMetricValues,
  type CellRead,
  type MetricCell,
} from './cells';
import { detectGaugeRegion, filterWordsToRegion, layoutForTab } from './gauge';
import { formatMetricValue } from './format';
import type { OcrCandidate, OcrWord, ScreenTab } from '../types';

const passData = pct as Record<string, OcrWord[]>;
const sampleData = samples as Record<
  string,
  { width: number; height: number; words: OcrWord[] }
>;
const newPassData = newPct as Record<string, OcrWord[]>;
const newSampleData = newSamples as Record<
  string,
  { width: number; height: number; words: OcrWord[] }
>;

/** Region the app falls back to when detection fails (mirrors ocr.ts). */
const FALLBACK_REGION = { x0: 0.12, y0: 0.2, x1: 0.88, y1: 0.8 };

/** What a magnified close-up read returns for the cells the full-display
 * passes could not agree on (measured on the real photos). */
const CLOSEUP_READS: Record<string, CellRead[]> = {
  'Boost Pressure': [
    { value: -9.4, confidence: 90 },
    { value: -9.4, confidence: 87 },
  ],
  'Fuel Level': [
    { value: 7.5, confidence: 82 },
    { value: 7.5, confidence: 88 },
  ],
  'A/F B1S1': [
    { value: 14.69, confidence: 96 },
    { value: 14.69, confidence: 96 },
  ],
  'Engine Load': [
    { value: 31, confidence: 63 },
    { value: 31, confidence: 71 },
  ],
};

function readPhoto(name: string, tab: ScreenTab): Map<string, number> {
  const sample = sampleData[name];
  const region = detectGaugeRegion(
    sample.words,
    sample.width,
    sample.height,
    layoutForTab(tab),
  );
  expect(region, name).not.toBeNull();
  if (!region) return new Map();

  const wholeScoped = filterWordsToRegion(sample.words, region);
  const wordPasses: OcrWord[][] = [
    passData[`${name}_88_3`] ?? [],
    passData[`${name}_88_11`] ?? [],
    passData[`${name}_92_3`] ?? [],
    passData[`${name}_92_11`] ?? [],
    wholeScoped,
  ];
  const passes = wordPasses.map((words) => wordsToCandidates(words, tab));
  const cells = mergeMetricCells(
    wordPasses.map((words) => metricCells(words, tab)),
    tab,
  );
  const selection = selectMetricValues(cells, passes, tab);

  const reads = new Map<string, CellRead[]>();
  for (const cell of selection.refine) {
    // Boost Pressure differs per tab; use the photo's expected close-up.
    const expected = readsFor(name, cell.metric);
    if (expected) reads.set(cell.metric, expected);
  }

  const values = applyCellReads(selection, reads);
  return new Map(
    [...values.entries()].map(([metric, read]) => [metric, read.value]),
  );
}

function readsFor(photo: string, metric: string): CellRead[] | null {
  if (metric === 'Boost Pressure') {
    const value = photo === '6250' ? -9.1 : -9.4;
    return [
      { value, confidence: 89 },
      { value, confidence: 90 },
    ];
  }
  return CLOSEUP_READS[metric] ?? null;
}

describe('per-cell voting on the real photos', () => {
  it('reads tab 1 (6248) against the README ground truth', () => {
    const values = readPhoto('6248', 1);
    expect(values.get('Boost Pressure')).toBe(-9.4);
    expect(values.get('Manifold Pressure')).toBe(5.1);
    expect(values.get('Coolant Temp')).toBe(105);
    expect(values.get('Fuel Rail Pres')).toBe(880);
    expect(values.get('Ambient Temp')).toBe(30);
    expect(values.get('Barometric Pres')).toBe(14.5);
    expect(values.get('Engine RPM')).toBe(748);
    expect(values.get('Intake Temp')).toBe(46);
    expect(values.get('Fuel Flow')).toBe(1.37);
  });

  it('reads tab 2 (6249) including the faint Fuel Level and Ignition cells', () => {
    const values = readPhoto('6249', 2);
    expect(values.get('Fuel Level')).toBe(7.5);
    expect(values.get('Speed')).toBe(0);
    expect(values.get('Battery Voltage')).toBe(12.7);
    expect(values.get('Ignition Timing')).toBe(8.5);
    expect(values.get('Engine Load')).toBe(31);
    expect(values.get('A/F B1S1')).toBe(14.69);
    expect(values.get('Cat Temp B1S1')).toBe(378);
    expect(values.get('Cat Temp B1S2')).toBe(522);
    expect(values.get('Trip Distance')).toBe(42.53);
  });

  it('reads tab 3 (6250) with Boost above its label row', () => {
    const values = readPhoto('6250', 3);
    expect(values.get('Boost Pressure')).toBe(-9.1);
    expect(values.get('Instant KPL')).toBe(0);
    expect(values.get('TFT')).toBe(75);
    expect(values.get('Engine Load')).toBe(31);
    expect(values.get('Trip KPL')).toBe(12.13);
  });

  it('places tab 3 Engine Load above its label', () => {
    const cells = metricCells(sampleData['6250'].words, 3);
    const engineLoad = cells.find((cell) => cell.metric === 'Engine Load');
    expect(engineLoad?.labelBox).not.toBeNull();
    if (!engineLoad?.labelBox) return;
    expect(engineLoad.box.y1).toBeLessThan(engineLoad.labelBox.y0);
  });
});

describe('parseCellText', () => {
  it('parses signed and decimal close-up lines', () => {
    expect(parseCellText('-9.4')).toBe(-9.4);
    expect(parseCellText('14.69')).toBe(14.69);
    expect(parseCellText('© 522')).toBe(522);
  });

  it('joins digits Tesseract split across tokens', () => {
    expect(parseCellText('3 1')).toBe(31);
    expect(parseCellText('-9 4')).toBe(-94);
  });

  it('rejects lines without numbers', () => {
    expect(parseCellText('no digits')).toBeNull();
    expect(parseCellText('')).toBeNull();
  });
});

describe('chooseCellValue', () => {
  it('drops a one-off low-confidence read', () => {
    expect(chooseCellValue([{ value: 42, confidence: 10 }])).toBeNull();
  });

  it('keeps a confident single read', () => {
    expect(chooseCellValue([{ value: -9.4, confidence: 90 }])?.value).toBe(-9.4);
  });
});

describe('close-up override guard', () => {
  const refineCell = (metric: string): MetricCell => ({
    metric,
    labelBox: null,
    box: { x0: 0.3, y0: 0.4, x1: 0.45, y1: 0.47 },
  });

  const refineSelection = (fallback: CellRead) => {
    return {
      values: new Map<string, CellRead>(),
      refine: [refineCell('Engine Load')],
      fallbacks: new Map([['Engine Load', fallback]]),
      fallbackBoxes: new Map(),
    };
  };

  it('ignores a lone low-confidence close-up when there was no fallback', () => {
    const selection = {
      values: new Map<string, CellRead>(),
      refine: [refineCell('Engine RPM')],
      fallbacks: new Map<string, CellRead>(),
      fallbackBoxes: new Map(),
    };
    const values = applyCellReads(
      selection,
      new Map([['Engine RPM', [{ value: 0, confidence: 40 }]]]),
    );
    expect(values.has('Engine RPM')).toBe(false);
  });

  it('accepts two agreeing close-ups when there was no fallback', () => {
    const selection = {
      values: new Map<string, CellRead>(),
      refine: [refineCell('Engine RPM')],
      fallbacks: new Map<string, CellRead>(),
      fallbackBoxes: new Map(),
    };
    const values = applyCellReads(
      selection,
      new Map([
        ['Engine RPM', [
          { value: 756, confidence: 55 },
          { value: 756, confidence: 58 },
        ]],
      ]),
    );
    expect(values.get('Engine RPM')?.value).toBe(756);
  });

  it('keeps the fallback when a lone close-up read disagrees', () => {
    const values = applyCellReads(refineSelection({ value: 27, confidence: 97 }), new Map([
      ['Engine Load', [{ value: 21.7, confidence: 90 }]],
    ]));
    expect(values.get('Engine Load')?.value).toBe(27);
  });

  it('accepts a lone close-up that only restores the minus sign', () => {
    const selection = refineSelection({ value: 9.4, confidence: 80 });
    selection.refine = [{ ...selection.refine[0], metric: 'Boost Pressure' }];
    selection.fallbacks = new Map([['Boost Pressure', { value: 9.4, confidence: 80 }]]);
    const values = applyCellReads(selection, new Map([
      ['Boost Pressure', [{ value: -9.4, confidence: 87 }]],
    ]));
    expect(values.get('Boost Pressure')?.value).toBe(-9.4);
  });

  it('accepts an overriding value backed by two close-up variants', () => {
    const values = applyCellReads(refineSelection({ value: 27, confidence: 97 }), new Map([
      ['Engine Load', [
        { value: 28, confidence: 85 },
        { value: 28, confidence: 88 },
      ]],
    ]));
    expect(values.get('Engine Load')?.value).toBe(28);
  });
});

/** Per-cell voting with no injected close-up reads (full-display passes only). */
function readNewPhoto(name: string, tab: ScreenTab): Map<string, number> {
  const sample = newSampleData[name];
  const region =
    detectGaugeRegion(sample.words, sample.width, sample.height, layoutForTab(tab)) ??
    FALLBACK_REGION;
  const wholeScoped = filterWordsToRegion(sample.words, region);
  const wordPasses: OcrWord[][] = [
    newPassData[`${name}_88_3`] ?? [],
    newPassData[`${name}_88_11`] ?? [],
    newPassData[`${name}_92_3`] ?? [],
    newPassData[`${name}_92_11`] ?? [],
    wholeScoped,
  ];
  const passes = wordPasses.map((words) => wordsToCandidates(words, tab));
  const cells = mergeMetricCells(
    wordPasses.map((words) => metricCells(words, tab)),
    tab,
  );
  const selection = selectMetricValues(cells, passes, tab);
  const values = applyCellReads(selection, new Map());
  return new Map(
    [...values.entries()].map(([metric, read]) => [metric, read.value]),
  );
}

describe('per-cell voting on the new photos (7953-7955)', () => {
  it('reads tab 1 (7953)', () => {
    const values = readNewPhoto('7953', 1);
    expect(values.get('Boost Pressure')).toBe(-9.6);
    expect(values.get('Manifold Pressure')).toBe(4.9);
    expect(values.get('Coolant Temp')).toBe(102);
    expect(values.get('Fuel Rail Pres')).toBe(882);
    expect(values.get('Ambient Temp')).toBe(30);
    expect(values.get('Barometric Pres')).toBe(14.5);
    expect(values.get('Engine RPM')).toBe(756);
    expect(values.get('Intake Temp')).toBe(48);
    expect(values.get('Fuel Flow')).toBe(1.29);
  });

  it('reads tab 2 (7954)', () => {
    const values = readNewPhoto('7954', 2);
    expect(values.get('Fuel Level')).toBe(65.1);
    expect(values.get('Speed')).toBe(0);
    expect(values.get('Battery Voltage')).toBe(14);
    expect(formatMetricValue('Battery Voltage', values.get('Battery Voltage') ?? 0)).toBe('14.0');
    expect(values.get('Ignition Timing')).toBe(8.5);
    expect(values.get('Engine Load')).toBe(28);
    expect(values.get('A/F B1S1')).toBe(14.54);
    expect(values.get('Cat Temp B1S1')).toBe(364);
    expect(values.get('Cat Temp B1S2')).toBe(507);
    expect(values.get('Trip Distance')).toBe(41.63);
  });

  it('reads tab 3 (7955) via the fallback region', () => {
    const values = readNewPhoto('7955', 3);
    expect(values.get('Boost Pressure')).toBe(-9.6);
    expect(values.get('Instant KPL')).toBe(0);
    expect(formatMetricValue('Instant KPL', values.get('Instant KPL') ?? 0)).toBe('0.00');
    expect(values.get('TFT')).toBe(75);
    expect(values.get('Engine Load')).toBe(27);
    expect(values.get('Trip KPL')).toBe(12.55);
  });
});

describe('whole-photo tie-break', () => {
  const cell = {
    metric: 'Cat Temp B1S2',
    labelBox: null,
    box: { x0: 0.4, y0: 0.4, x1: 0.6, y1: 0.5 },
  };
  const reading = (value: number, confidence: number): OcrCandidate => ({
    id: crypto.randomUUID(),
    label: '',
    value,
    bbox: { x0: 0.45, y0: 0.42, x1: 0.55, y1: 0.48 },
    screenTab: 2,
    confidence,
  });

  it('prefers a confident whole-photo read over two shaky threshold votes', () => {
    const selection = selectMetricValues(
      [cell],
      [
        [reading(907, 60)],
        [reading(207, 65)],
        [reading(907, 48)],
        [reading(507, 96)],
      ],
      2,
    );
    expect(selection.values.get('Cat Temp B1S2')?.value).toBe(507);
  });

  it('keeps the threshold majority when it has three agreeing passes', () => {
    const selection = selectMetricValues(
      [cell],
      [
        [reading(907, 60)],
        [reading(907, 65)],
        [reading(507, 96)],
        [reading(907, 80)],
      ],
      2,
    );
    expect(selection.values.get('Cat Temp B1S2')?.value).toBe(907);
  });
});
