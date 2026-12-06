import type { Box, OcrWord, ScreenTab } from '../types';
import { parseNumber } from './parse';

/**
 * Shape of the gauge grid for a screen tab. The device is always three columns
 * wide; tab 3 shows five readings (3 + 2), so it only needs two rows.
 */
export interface GaugeLayout {
  columns: number;
  rows: number;
}

/** How many readings each ScanGauge screen shows. */
export const TAB_VALUE_COUNT: Record<ScreenTab, number> = { 1: 9, 2: 9, 3: 5 };

export function layoutForTab(tab: ScreenTab): GaugeLayout {
  return { columns: 3, rows: Math.ceil(TAB_VALUE_COUNT[tab] / 3) };
}

const DEFAULT_LAYOUT: GaugeLayout = { columns: 3, rows: 3 };

/**
 * Auto-detect the ScanGauge display area from words produced by a whole-image
 * OCR pass. We look for a grid of numeric values (the readings) that each have
 * a text label sitting above them, then expand the grid to the layout the gauge
 * uses. Everything outside that box is ignored by the scan flow.
 *
 * All `words` coordinates are normalized 0..1; `width`/`height` are the source
 * pixel dimensions and are only used to reason about aspect ratios and text
 * sizes. Returns a normalized box, or null when no reliable grid is found.
 */
export function detectGaugeRegion(
  words: OcrWord[],
  width: number,
  height: number,
  layout: GaugeLayout = DEFAULT_LAYOUT,
): Box | null {
  if (width <= 0 || height <= 0) return null;

  const candidates = collectValues(words, width, height);
  if (candidates.length < 3) return null;

  const trusted = candidates
    .filter(
      ({ word, height: h }) =>
        (word.confidence ?? 100) >= 60 && h >= 0.017 * height && h <= 0.06 * height,
    )
    .map(({ height: h }) => h);
  const fallbackScale = median(candidates.map(({ height: h }) => h));
  const scale = Math.max(trusted.length > 0 ? median(trusted) : fallbackScale, 0.014 * height);

  const groups = groupByGrid(candidates, scale);
  if (groups.length === 0) return null;

  const labels = collectLabels(words, width, height);

  const scored = groups
    .map((group) => {
      const bounds = unionBox(group.map(({ box }) => box));
      if (!bounds) return null;
      const aspect = boxWidth(bounds) / Math.max(1, boxHeight(bounds));
      if (aspect < 0.8 || aspect > 7) return null;

      let withLabel = 0;
      for (const { box } of group) {
        if (labelAbove(box, labels, scale)) withLabel += 1;
      }
      const score = group.length + 2 * (withLabel / group.length);
      return { group, score };
    })
    .filter((entry): entry is { group: PixelValue[]; score: number } => entry !== null);

  if (scored.length === 0) return null;
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0].group;

  const valuesBox = unionBox(best.map(({ box }) => box));
  if (!valuesBox) return null;

  const xCenters = splitAxis(best.map(({ box }) => centerX(box)), scale);
  const yCenters = splitAxis(best.map(({ box }) => centerY(box)), scale);
  const columnSpacing = spacing(xCenters, 0.16 * width);
  const rowSpacing = spacing(yCenters, 3 * scale);

  let { x0, y0, x1, y1 } = valuesBox;

  // The gauge is three columns wide. If OCR missed a column, grow toward the
  // side nearest the image centre so the cropped region still covers it.
  if (xCenters.length < layout.columns) {
    const need = layout.columns - xCenters.length;
    const midX = (x0 + x1) / 2;
    if (midX < width / 2) {
      x1 = Math.min(width, x1 + need * columnSpacing * 1.15);
    } else if (midX > width / 2) {
      x0 = Math.max(0, x0 - need * columnSpacing * 1.15);
    } else {
      x0 = Math.max(0, x0 - need * columnSpacing * 0.575);
      x1 = Math.min(width, x1 + need * columnSpacing * 0.575);
    }
  }

  // Tab 3 only has two rows (five readings); expanding it to three would pull
  // in whatever sits below the display.
  if (yCenters.length < layout.rows) {
    const need = layout.rows - yCenters.length;
    const midY = (y0 + y1) / 2;
    if (midY < height / 2) {
      y1 = Math.min(height, y1 + need * rowSpacing * 1.1);
    } else {
      y0 = Math.max(0, y0 - need * rowSpacing * 1.1);
    }
  }

  // Pull in the labels for each cell so the final box covers whole readings.
  const boxes: Box[] = [{ x0, y0, x1, y1 }];
  for (const { box } of labels) {
    const cy = centerY(box);
    if (
      cy >= y0 - 2.6 * scale &&
      cy <= y1 + 0.5 * scale &&
      box.x1 >= x0 - 0.35 * columnSpacing &&
      box.x0 <= x1 + 0.35 * columnSpacing
    ) {
      boxes.push(box);
    }
  }

  const pad = 0.9 * scale;
  const merged = unionBox(boxes);
  if (!merged) return null;

  return {
    x0: clamp01((merged.x0 - pad) / width),
    y0: clamp01((merged.y0 - pad) / height),
    x1: clamp01((merged.x1 + pad) / width),
    y1: clamp01((merged.y1 + pad) / height),
  };
}

/** Keep only the words whose centre sits inside `region`. */
export function filterWordsToRegion(words: OcrWord[], region: Box): OcrWord[] {
  return words.filter((word) => {
    const cx = (word.box.x0 + word.box.x1) / 2;
    const cy = (word.box.y0 + word.box.y1) / 2;
    return cx >= region.x0 && cx <= region.x1 && cy >= region.y0 && cy <= region.y1;
  });
}

interface PixelValue {
  word: OcrWord;
  box: Box;
  height: number;
  width: number;
}

/** A token is a value only if it has digits and no letters ("B1S1" is a label). */
function numericValue(text: string): number | null {
  if (/[a-z]/i.test(text)) return null;
  return parseNumber(text);
}

function collectValues(words: OcrWord[], width: number, height: number): PixelValue[] {
  const out: PixelValue[] = [];
  for (const word of words) {
    if (numericValue(word.text) === null) continue;
    if ((word.confidence ?? 100) < 25) continue;

    const box = toPixels(word.box, width, height);
    const h = boxHeight(box);
    const w = boxWidth(box);
    if (h < 0.012 * height || h > 0.08 * height) continue;
    if (w > 0.22 * width) continue;
    if (box.y0 >= 0.88 * height) continue;

    out.push({ word, box, height: h, width: w });
  }
  return out;
}

function collectLabels(
  words: OcrWord[],
  width: number,
  height: number,
): { box: Box; text: string }[] {
  return words
    .filter(
      (word) =>
        numericValue(word.text) === null &&
        (word.confidence ?? 100) >= 40 &&
        word.text.trim().length >= 2,
    )
    .map((word) => ({ box: toPixels(word.box, width, height), text: word.text }))
    .filter(({ box }) => boxHeight(box) >= 0.01 * height);
}

function groupByGrid(values: PixelValue[], scale: number): PixelValue[][] {
  const parent = values.map((_, index) => index);
  const find = (index: number): number => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  };
  const union = (a: number, b: number) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[rootB] = rootA;
  };

  for (let i = 0; i < values.length; i += 1) {
    for (let j = i + 1; j < values.length; j += 1) {
      const dx = Math.abs(centerX(values[i].box) - centerX(values[j].box));
      const dy = Math.abs(centerY(values[i].box) - centerY(values[j].box));
      const sameRow = dy < scale && dx < 10.5 * scale;
      const sameColumn = dx < 2.5 * scale && dy < 6 * scale;
      if (sameRow || sameColumn) union(i, j);
    }
  }

  const groups = new Map<number, PixelValue[]>();
  values.forEach((value, index) => {
    const root = find(index);
    const group = groups.get(root);
    if (group) group.push(value);
    else groups.set(root, [value]);
  });

  return [...groups.values()].filter((group) => group.length >= 3);
}

function isEngineLoadLabel(text: string): boolean {
  const compact = text.toLowerCase().replace(/[^a-z]/g, '');
  return compact === 'engineload' || compact === 'engine' || compact === 'load';
}

function labelAbove(
  value: Box,
  labels: { box: Box; text: string }[],
  scale: number,
): boolean {
  return labels.some(({ box, text }) => {
    const above = box.y1 <= value.y0 + 4;
    const below =
      isEngineLoadLabel(text) &&
      box.y0 >= value.y1 - 4 &&
      box.y0 - value.y1 < Math.max(2 * scale, 40);
    const overlapX = box.x1 > value.x0 && box.x0 < value.x1;
    const close = value.y0 - box.y1 < Math.max(3 * scale, 60);
    return overlapX && (above ? close : below);
  });
}

function splitAxis(centers: number[], scale: number): number[] {
  const groups: number[][] = [];
  for (const center of [...centers].sort((a, b) => a - b)) {
    const last = groups[groups.length - 1];
    if (!last || Math.abs(center - last[last.length - 1]) > 2.2 * scale) {
      groups.push([center]);
    } else {
      last.push(center);
    }
  }
  return groups.map((group) => group.reduce((sum, value) => sum + value, 0) / group.length);
}

function spacing(centers: number[], fallback: number): number {
  if (centers.length < 2) return fallback;
  const gaps = centers.slice(1).map((center, index) => center - centers[index]);
  return median(gaps);
}

function toPixels(box: Box, width: number, height: number): Box {
  return {
    x0: box.x0 * width,
    y0: box.y0 * height,
    x1: box.x1 * width,
    y1: box.y1 * height,
  };
}

function unionBox(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null;
  return {
    x0: Math.min(...boxes.map((box) => box.x0)),
    y0: Math.min(...boxes.map((box) => box.y0)),
    x1: Math.max(...boxes.map((box) => box.x1)),
    y1: Math.max(...boxes.map((box) => box.y1)),
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function boxWidth(box: Box): number {
  return box.x1 - box.x0;
}

function boxHeight(box: Box): number {
  return box.y1 - box.y0;
}

function centerX(box: Box): number {
  return (box.x0 + box.x1) / 2;
}

function centerY(box: Box): number {
  return (box.y0 + box.y1) / 2;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
