import { describe, expect, it } from 'vitest';
import samples from './__fixtures__/gauge-samples.json';
import { TAB_VALUE_COUNT, detectGaugeRegion, filterWordsToRegion, layoutForTab } from './gauge';
import { wordsToCandidates } from './parse';
import type { OcrWord } from '../types';

const sampleData = samples as Record<
  string,
  { width: number; height: number; words: OcrWord[] }
>;

// Pixel boxes of the values that really appear on the gauge display in each
// sample photo, measured on a 1200x900 version of the image.
const TRUE_VALUES: Record<string, number[][]> = {
  '6248': [
    [558, 328, 602, 355],
    [745, 327, 799, 354],
    [563, 420, 598, 446],
    [723, 419, 805, 444],
    [372, 508, 424, 533],
    [561, 506, 595, 531],
    [726, 504, 787, 529],
  ],
  '6249': [
    [311, 383, 318, 403],
    [601, 385, 617, 411],
    [760, 385, 823, 411],
    [590, 472, 620, 497],
    [744, 473, 823, 497],
    [579, 556, 629, 579],
    [737, 554, 815, 579],
  ],
  '6250': [
    [783, 406, 815, 432],
    [578, 457, 641, 483],
    [569, 521, 648, 546],
    [378, 409, 431, 435],
  ],
};

function normalizedCenter(box: number[], width: number, height: number) {
  return {
    x: (box[0] + box[2]) / 2 / width,
    y: (box[1] + box[3]) / 2 / height,
  };
}

function inside(point: { x: number; y: number }, region: { x0: number; y0: number; x1: number; y1: number }) {
  return point.x >= region.x0 && point.x <= region.x1 && point.y >= region.y0 && point.y <= region.y1;
}

function makeWord(
  text: string,
  cx: number,
  cy: number,
  width = 0.03,
  height = 0.022,
  confidence = 95,
): OcrWord {
  return {
    text,
    confidence,
    box: {
      x0: cx - width / 2,
      y0: cy - height / 2,
      x1: cx + width / 2,
      y1: cy + height / 2,
    },
  };
}

function makeCell(label: string, value: string, cx: number, cy: number): OcrWord[] {
  return [
    makeWord(label, cx, cy - 0.035, 0.05, 0.012, 90),
    makeWord(value, cx, cy, 0.03, 0.022, 96),
  ];
}

describe('detectGaugeRegion on real samples', () => {
  for (const [name, data] of Object.entries(sampleData)) {
    it(`finds a region containing every gauge value in ${name}`, () => {
      const region = detectGaugeRegion(data.words, data.width, data.height);

      expect(region).not.toBeNull();
      if (!region) return;

      for (const box of TRUE_VALUES[name]) {
        const center = normalizedCenter(box, data.width, data.height);
        expect(inside(center, region), `${name} value at ${JSON.stringify(box)}`).toBe(true);
      }

      // It must be a crop, not the whole photo.
      const area = (region.x1 - region.x0) * (region.y1 - region.y0);
      expect(region.x0).toBeGreaterThan(0.1);
      expect(area).toBeLessThan(0.75);
    });
  }

  it('keeps labels above the top row so values are still named', () => {
    const data = sampleData['6248'];
    const region = detectGaugeRegion(data.words, data.width, data.height, layoutForTab(1));
    expect(region).not.toBeNull();
    if (!region) return;

    const candidates = wordsToCandidates(filterWordsToRegion(data.words, region), 1);
    expect(candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ value: 105, label: 'Coolant Temp' }),
        expect.objectContaining({ value: 748, label: 'Engine RPM' }),
      ]),
    );
  });

  it('labels tab 2 values with their own row, not the row above', () => {
    const data = sampleData['6249'];
    const region = detectGaugeRegion(data.words, data.width, data.height, layoutForTab(2));
    expect(region).not.toBeNull();
    if (!region) return;

    const candidates = wordsToCandidates(filterWordsToRegion(data.words, region), 2);
    expect(candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ value: 12.7, label: 'Battery Voltage' }),
        expect.objectContaining({ value: 31, label: 'Engine Load' }),
      ]),
    );
    // The whole-photo pass cannot read the faint Fuel Level digits; the
    // "11" fragment belongs to the Ignition row and must not inherit the
    // Fuel Level label from two rows up.
    expect(
      candidates.some(
        (candidate) => candidate.value === 11 && candidate.label === 'Fuel Level',
      ),
    ).toBe(false);
  });

  it('ignores numbers on the device body to the left of the gauge', () => {
    const data = sampleData['6248'];
    const region = detectGaugeRegion(data.words, data.width, data.height);
    expect(region).not.toBeNull();
    if (!region) return;

    // Two "1" tokens that whole-image OCR picked up far left of the screen.
    for (const box of [
      [111, 360, 188, 379],
      [120, 424, 197, 456],
    ]) {
      const center = normalizedCenter(box, data.width, data.height);
      expect(inside(center, region)).toBe(false);
    }
  });
});

describe('detectGaugeRegion on synthetic layouts', () => {
  it('finds a 3x3 gauge grid and rejects distant noise', () => {
    const words: OcrWord[] = [];
    const columns = [0.35, 0.5, 0.65];
    const rows = [0.4, 0.5, 0.6];
    let count = 0;
    for (const y of rows) {
      for (const x of columns) {
        count += 1;
        words.push(...makeCell(`Metric ${count}`, `${count * 10}`, x, y));
      }
    }
    // Noise elsewhere on the photo.
    words.push(...makeCell('Status Bar', '42', 0.06, 0.5));
    words.push(...makeCell('Corner', '99', 0.95, 0.1));

    const region = detectGaugeRegion(words, 1200, 900);

    expect(region).not.toBeNull();
    if (!region) return;
    for (const x of columns) {
      for (const y of rows) {
        expect(inside({ x, y }, region)).toBe(true);
      }
    }
    expect(inside({ x: 0.06, y: 0.5 }, region)).toBe(false);
    expect(inside({ x: 0.95, y: 0.1 }, region)).toBe(false);
  });

  it('returns null when there is not enough of a grid to trust', () => {
    expect(detectGaugeRegion([], 1200, 900)).toBeNull();
    expect(
      detectGaugeRegion([makeWord('105', 0.4, 0.4), makeWord('46', 0.6, 0.4)], 1200, 900),
    ).toBeNull();
  });

  it('does not treat alphanumeric sensor names as readings', () => {
    const words: OcrWord[] = [
      makeWord('105', 0.4, 0.4),
      makeWord('46', 0.6, 0.4),
      makeWord('B1S1', 0.4, 0.6, 0.05, 0.02, 90),
      makeWord('B1S2', 0.6, 0.6, 0.05, 0.02, 90),
    ];
    // Only two real readings; if B1S1/B1S2 were counted as 11/12 there would
    // be enough for a grid, so null proves they are treated as labels.
    expect(detectGaugeRegion(words, 1200, 900)).toBeNull();
  });
});

describe('tab layouts', () => {
  it('expects 9 readings on tabs 1-2 and 5 on tab 3', () => {
    expect(TAB_VALUE_COUNT).toEqual({ 1: 9, 2: 9, 3: 5 });
    expect(layoutForTab(1)).toEqual({ columns: 3, rows: 3 });
    expect(layoutForTab(2)).toEqual({ columns: 3, rows: 3 });
    expect(layoutForTab(3)).toEqual({ columns: 3, rows: 2 });
  });

  it('does not grow a fully detected tab-3 grid down to a third row', () => {
    const words: OcrWord[] = [];
    const columns = [0.35, 0.5, 0.65];
    let count = 0;
    for (const x of columns) {
      count += 1;
      words.push(...makeCell(`Top ${count}`, `${count * 10}`, x, 0.4));
    }
    // Five readings total: 3 on top, 2 on the second row in the same columns.
    for (const x of [0.35, 0.5]) {
      count += 1;
      words.push(...makeCell(`Bottom ${count}`, `${count * 10}`, x, 0.52));
    }

    const tab3 = detectGaugeRegion(words, 1200, 900, layoutForTab(3));
    const tab1 = detectGaugeRegion(words, 1200, 900, layoutForTab(1));

    expect(tab3).not.toBeNull();
    expect(tab1).not.toBeNull();
    if (!tab3 || !tab1) return;
    expect(tab3.y1).toBeLessThan(tab1.y1);
    expect(inside({ x: 0.9, y: 0.5 }, tab3)).toBe(false);
  });
});

describe('filterWordsToRegion', () => {
  it('keeps only words whose centre is inside the region', () => {
    const region = { x0: 0.3, y0: 0.3, x1: 0.7, y1: 0.7 };
    const words = [
      makeWord('inside', 0.5, 0.5),
      makeWord('left', 0.1, 0.5),
      makeWord('bottom', 0.5, 0.9),
    ];

    expect(filterWordsToRegion(words, region).map((word) => word.text)).toEqual(['inside']);
  });
});
