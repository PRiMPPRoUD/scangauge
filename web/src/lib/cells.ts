import { bestMatchingMetric, labelGroups, parseNumber } from './parse';
import { correctValueForMetric } from './metricRange';
import { TAB_METRICS } from '../db/metrics';
import type { Box, OcrCandidate, OcrWord, ScreenTab } from '../types';

/** The screen area that holds one metric's number. */
export interface MetricCell {
  metric: string;
  /** Where the number itself is expected, in normalized 0..1 photo coords. */
  box: Box;
  /** The label the box was derived from, when one was readable. */
  labelBox: Box | null;
}

/** One numeric reading of a single cell, from one OCR threshold/pass. */
export interface CellRead {
  value: number;
  confidence: number;
}

export interface MetricSelection {
  /** Cells whose readings were agreed on by at least two full-display passes. */
  values: Map<string, CellRead>;
  /** Cells with no majority; these get a targeted close-up OCR pass. */
  refine: MetricCell[];
  /** Best single full-display reading, used if the close-up cannot read a cell. */
  fallbacks: Map<string, CellRead>;
  /** Where the fallback reading was seen, to aim the close-up crop. */
  fallbackBoxes: Map<string, Box>;
}

const COLUMNS = 3;
const CELL_HALF_WIDTH = 0.06;
const VALUE_HEIGHT = 0.07;
const MATCH_PAD = 0.03;
const MAX_CELL_WIDTH = 0.17;
/** A whole-photo reading at least this confident can break a shaky 2-2 split. */
const WHOLE_PHOTO_MIN_CONFIDENCE = 90;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function centerX(box: Box): number {
  return (box.x0 + box.x1) / 2;
}

function centerY(box: Box): number {
  return (box.y0 + box.y1) / 2;
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function inside(candidate: Box, cell: Box, pad = 0): boolean {
  return (
    centerX(candidate) >= cell.x0 - pad &&
    centerX(candidate) <= cell.x1 + pad &&
    centerY(candidate) >= cell.y0 - pad &&
    centerY(candidate) <= cell.y1 + pad
  );
}

/**
 * The value of a gauge cell sits just below its label. The box is deliberately
 * a little wider than the label because numbers such as "14.50" or "-9.4" can
 * overhang the text above them.
 */
function valueBoxBelow(label: Box): Box {
  return {
    x0: clamp01(label.x0 - MATCH_PAD),
    y0: clamp01(label.y1 + 0.004),
    x1: clamp01(label.x1 + MATCH_PAD),
    y1: clamp01(label.y1 + 0.004 + VALUE_HEIGHT),
  };
}

/** On tab 3 the Engine Load number sits above its label, unlike every other cell. */
function valueBoxAbove(label: Box): Box {
  const y1 = clamp01(label.y0 - 0.004);
  return {
    x0: clamp01(label.x0 - MATCH_PAD),
    y0: clamp01(y1 - VALUE_HEIGHT),
    x1: clamp01(label.x1 + MATCH_PAD),
    y1,
  };
}

/** Merge 1-D centres into at most `count` clusters, nearest pairs first. */
function clusterColumns(values: number[], count: number): number[] {
  let clusters = [...values]
    .sort((a, b) => a - b)
    .reduce<number[][]>((groups, value) => {
      const last = groups[groups.length - 1];
      if (!last || value - last[last.length - 1] > 0.06) groups.push([value]);
      else last.push(value);
      return groups;
    }, [])
    .map(mean);

  while (clusters.length > count) {
    let closest = 0;
    for (let index = 1; index < clusters.length - 1; index += 1) {
      if (
        clusters[index + 1] - clusters[index] <
        clusters[closest + 1] - clusters[closest]
      ) {
        closest = index;
      }
    }
    clusters = [
      ...clusters.slice(0, closest),
      (clusters[closest] + clusters[closest + 1]) / 2,
      ...clusters.slice(closest + 2),
    ];
  }

  return clusters;
}

function dedupeWords(words: OcrWord[]): OcrWord[] {
  const seen = new Set<string>();
  return words.filter((word) => {
    const key = `${word.text.trim()}|${word.box.x0.toFixed(3)}|${word.box.y0.toFixed(3)}|${word.box.x1.toFixed(3)}|${word.box.y1.toFixed(3)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Work out where each metric's number should be on the tab. Labels are the
 * strongest signal, so a readable label places its own cell. When a label is
 * missing (the camera missed "Boost Pressure", for example) the cell is placed
 * on the three-column grid using the labels of the same column and row.
 */
export function metricCells(words: OcrWord[], tab: ScreenTab): MetricCell[] {
  const metrics = TAB_METRICS[tab];
  const groups = labelGroups(dedupeWords(words));

  const matched = new Map<string, { text: string; box: Box; confidence: number }>();
  for (const group of groups) {
    const metric = bestMatchingMetric(group.text, metrics);
    if (metric === '') continue;
    const previous = matched.get(metric);
    if (previous === undefined || group.confidence > previous.confidence) {
      matched.set(metric, group);
    }
  }

  const columns = clusterColumns(
    [...matched.values()].map((group) => centerX(group.box)),
    COLUMNS,
  );

  const rowBottoms = new Map<number, number[]>();
  metrics.forEach((metric, index) => {
    const group = matched.get(metric);
    if (!group) return;
    const row = Math.floor(index / COLUMNS);
    const bottoms = rowBottoms.get(row) ?? [];
    bottoms.push(group.box.y1);
    rowBottoms.set(row, bottoms);
  });

  const allBottoms = [...rowBottoms.values()].flat();
  const fallbackBottom =
    allBottoms.length > 0
      ? mean(allBottoms)
      : Math.min(...metrics.map((_, index) => 0.3 + Math.floor(index / COLUMNS) * 0.1));

  return metrics.map((metric, index) => {
    const group = matched.get(metric);
    if (group) {
      const box =
        metric === 'Engine Load' && tab === 3
          ? valueBoxAbove(group.box)
          : valueBoxBelow(group.box);
      return { metric, labelBox: group.box, box };
    }

    const column = index % COLUMNS;
    const row = Math.floor(index / COLUMNS);
    const columnCenter =
      columns[Math.min(column, columns.length - 1)] ?? 0.5;
    const bottoms = rowBottoms.get(row);
    const bottom = bottoms && bottoms.length > 0 ? mean(bottoms) : fallbackBottom;
    const y0 = clamp01(bottom + 0.004);

    return {
      metric,
      labelBox: null,
      box: {
        x0: clamp01(columnCenter - CELL_HALF_WIDTH),
        y0,
        x1: clamp01(columnCenter + CELL_HALF_WIDTH),
        y1: clamp01(y0 + VALUE_HEIGHT),
      },
    };
  });
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Combine the cell layouts derived from each OCR pass. Labels from different
 * passes are never pooled into one word list (duplicate words on a line would
 * chain neighbouring cells into a single wide group), so each pass places its
 * own cells and the median layout wins. Label-derived cells are preferred;
 * a pass whose label for a metric was garbage becomes an outlier the median
 * discards.
 */
export function mergeMetricCells(
  cellSets: MetricCell[][],
  tab: ScreenTab,
): MetricCell[] {
  const metrics = TAB_METRICS[tab];
  return metrics.map((metric, index) => {
    const candidates = cellSets
      .map((cells) => cells[index])
      .filter((cell): cell is MetricCell => cell !== undefined);
    const labeled = candidates.filter((cell) => cell.labelBox !== null);
    const pool = labeled.length > 0 ? labeled : candidates;
    if (pool.length === 0) {
      return {
        metric,
        labelBox: null,
        box: { x0: 0.45, y0: 0.4, x1: 0.55, y1: 0.47 },
      };
    }

    const cx = median(pool.map((cell) => centerX(cell.box)));
    const cy = median(pool.map((cell) => centerY(cell.box)));
    const width = Math.min(
      MAX_CELL_WIDTH,
      Math.max(...pool.map((cell) => cell.box.x1 - cell.box.x0)),
    );
    const height = median(pool.map((cell) => cell.box.y1 - cell.box.y0));
    const labelBox =
      labeled
        .map((cell) => cell.labelBox)
        .filter((box): box is Box => box !== null)
        .sort(
          (a, b) =>
            Math.abs(centerX(a) - cx) + Math.abs(centerY(a) - cy) -
            (Math.abs(centerX(b) - cx) + Math.abs(centerY(b) - cy)),
        )[0] ?? null;

    return {
      metric,
      labelBox,
      box: {
        x0: clamp01(cx - width / 2),
        y0: clamp01(cy - height / 2),
        x1: clamp01(cx + width / 2),
        y1: clamp01(cy + height / 2),
      },
    };
  });
}

interface Tally {
  value: number;
  passes: Set<number>;
  occurrences: number;
  confidenceSum: number;
}

function digitCount(value: number): number {
  return String(Math.abs(value)).replace(/[^0-9]/g, '').length;
}

function tallyFor(
  tallies: Map<number, Tally>,
  value: number,
  pass: number,
  confidence: number,
): void {
  const existing = tallies.get(value);
  if (existing) {
    existing.passes.add(pass);
    existing.occurrences += 1;
    existing.confidenceSum += confidence;
    return;
  }
  tallies.set(value, {
    value,
    passes: new Set([pass]),
    occurrences: 1,
    confidenceSum: confidence,
  });
}

function toRead(tally: Tally): CellRead {
  return {
    value: tally.value,
    confidence: tally.confidenceSum / tally.occurrences,
  };
}

function pickBest(tallies: Tally[]): Tally {
  return [...tallies].sort((a, b) => {
    if (b.passes.size !== a.passes.size) return b.passes.size - a.passes.size;
    if (digitCount(b.value) !== digitCount(a.value)) {
      return digitCount(b.value) - digitCount(a.value);
    }
    return b.confidenceSum / b.occurrences - a.confidenceSum / a.occurrences;
  })[0];
}

function averageConfidence(tally: Tally): number {
  return tally.confidenceSum / tally.occurrences;
}

/**
 * The value a single pass read for this cell. A pass that produced more than
 * one different number is ambiguous, so it cannot act as a tie-breaker.
 */
function tallyFromPass(tallies: Map<number, Tally>, pass: number): Tally | null {
  const matches = [...tallies.values()].filter((tally) => tally.passes.has(pass));
  return matches.length === 1 ? matches[0] : null;
}

/**
 * Vote on every metric cell using all full-display OCR passes.
 *
 * A reading seen by two or more passes wins outright. A cell with a single
 * pass (or a conflict between passes) is flagged for a close-up OCR pass,
 * because faint values such as a minus sign or a decimal point are exactly
 * what the full-display threshold tends to lose.
 */
export function selectMetricValues(
  cells: MetricCell[],
  passes: OcrCandidate[][],
  tab: ScreenTab,
  wholePassIndex: number = passes.length - 1,
): MetricSelection {
  const values = new Map<string, CellRead>();
  const fallbacks = new Map<string, CellRead>();
  const fallbackBoxes = new Map<string, Box>();
  const refine: MetricCell[] = [];

  for (const cell of cells) {
    const tallies = new Map<number, Tally>();
    passes.forEach((candidates, pass) => {
      for (const candidate of candidates) {
        if (!inside(candidate.bbox, cell.box)) continue;
        const value = correctValueForMetric(cell.metric, candidate.value);
        tallyFor(tallies, value, pass, candidate.confidence ?? 100);
      }
    });

    if (tallies.size === 0) {
      refine.push(cell);
      continue;
    }

    const best = pickBest([...tallies.values()]);
    // The whole-display pass is the only unthresholded view. When the
    // thresholded passes are split and their best tally is thin, a confident
    // whole-photo read is the better witness: thresholding can split a "5"
    // into something that reads as "9" or "2" (7954's Cat Temp B1S2), while
    // the untouched photo keeps the stroke intact.
    const whole = tallyFromPass(tallies, wholePassIndex);
    if (
      whole &&
      whole !== best &&
      best.passes.size <= 2 &&
      averageConfidence(whole) >= WHOLE_PHOTO_MIN_CONFIDENCE &&
      averageConfidence(whole) > averageConfidence(best)
    ) {
      values.set(cell.metric, toRead(whole));
      continue;
    }

    if (best.passes.size >= 2) {
      values.set(cell.metric, toRead(best));
      continue;
    }

    fallbacks.set(cell.metric, toRead(best));
    // Remember where that reading was seen so the close-up can be centred on
    // the actual glyphs instead of the (possibly offset) cell box.
    let bestBox: Box | null = null;
    let bestConfidence = -1;
    for (const candidates of passes) {
      for (const candidate of candidates) {
        if (!inside(candidate.bbox, cell.box)) continue;
        if (correctValueForMetric(cell.metric, candidate.value) !== best.value) continue;
        const confidence = candidate.confidence ?? 100;
        if (confidence > bestConfidence) {
          bestConfidence = confidence;
          bestBox = candidate.bbox;
        }
      }
    }
    if (bestBox) fallbackBoxes.set(cell.metric, bestBox);
    refine.push(cell);
  }

  void tab;
  return { values, refine, fallbacks, fallbackBoxes };
}

/** Pick the value that the close-up thresholds agree on most. */
export function chooseCellValue(reads: CellRead[]): CellRead | null {
  const tallies = new Map<number, Tally>();
  reads.forEach((read, index) => {
    if (!Number.isFinite(read.value)) return;
    tallyFor(tallies, read.value, index, read.confidence);
  });
  if (tallies.size === 0) return null;

  const ranked = [...tallies.values()].sort((a, b) => {
    if (b.passes.size !== a.passes.size) return b.passes.size - a.passes.size;
    return b.confidenceSum / b.occurrences - a.confidenceSum / a.occurrences;
  });
  const best = ranked[0];
  const confidence = best.confidenceSum / best.occurrences;
  // A one-off low-confidence read is worse than leaving the cell empty.
  if (best.passes.size === 1 && confidence < 35) return null;
  return toRead(best);
}

/**
 * Parse a close-up OCR line. A token carrying a decimal point is the reading.
 * Otherwise several short tokens are fragments of one number ("3 1", "-9 4")
 * and are joined, while a stray mark beside the number cannot glue digits on.
 */
export function parseCellText(text: string): number | null {
  const tokens = text.match(/-?\d+(?:[.,]\d+)?/g);
  if (!tokens || tokens.length === 0) return null;
  const withDecimal = tokens.filter((token) => /[.,]/.test(token));
  if (withDecimal.length > 0) {
    const longest = [...withDecimal].sort((a, b) => b.length - a.length)[0];
    return parseNumber(longest);
  }
  if (tokens.length === 1) return parseNumber(tokens[0]);
  if (tokens.length > 2) {
    const longest = [...tokens].sort((a, b) => b.length - a.length)[0];
    return parseNumber(longest);
  }
  const negative = tokens[0].startsWith('-') || tokens.some((t) => t.startsWith('-'));
  const joined = tokens.map((t) => t.replace(/[^0-9]/g, '')).join('');
  return parseNumber(`${negative ? '-' : ''}${joined}`);
}

/** Merge close-up readings into the selection, falling back where needed. */
export function applyCellReads(
  selection: MetricSelection,
  reads: Map<string, CellRead[]>,
): Map<string, CellRead> {
  const values = new Map(selection.values);
  for (const cell of selection.refine) {
    const corrected = (reads.get(cell.metric) ?? []).map((read) => ({
      ...read,
      value: correctValueForMetric(cell.metric, read.value),
    }));
    const read = chooseCellValue(corrected);
    const fallback = selection.fallbacks.get(cell.metric);
    const votes = read
      ? corrected.filter((candidate) => candidate.value === read.value).length
      : 0;

    if (!fallback) {
      // With no full-display reading to compare against, only a close-up that
      // agrees with itself or is genuinely confident is trustworthy; a lone
      // low-confidence token is usually a neighbouring glyph or a speck.
      if (read && (votes >= 2 || read.confidence >= 60)) {
        values.set(cell.metric, read);
      }
      continue;
    }

    // A hesitant close-up that disagrees with a full-display reading is more
    // likely to have caught a neighbouring glyph than to have found the truth.
    // Overriding a fallback therefore needs either agreement between close-up
    // variants, or a sign-only difference (the classic recovered minus sign).
    const mayOverrideFallback =
      !read ||
      read.value === fallback.value ||
      read.value === -fallback.value ||
      votes >= 2;
    if (
      read &&
      mayOverrideFallback &&
      !(read.confidence < 50 && read.value !== fallback.value)
    ) {
      values.set(cell.metric, read);
      continue;
    }
    values.set(cell.metric, fallback);
  }
  return values;
}
