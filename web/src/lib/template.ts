import { bestMatchingMetric, labelGroups } from './parse';
import { correctValueForMetric } from './metricRange';
import { TAB_METRICS } from '../db/metrics';
import type { OcrCandidate, OcrWord, ScreenTab, Box } from '../types';

/** A single slot of the ScanGauge screen. */
export interface TemplateCell {
  metric: string;
  candidate: OcrCandidate | null;
}

const COLUMNS = 3;

/** The metric names of one tab, grouped into the rows the device shows. */
export function templateRows(tab: ScreenTab): string[][] {
  const metrics = TAB_METRICS[tab];
  const rows: string[][] = [];
  for (let index = 0; index < metrics.length; index += COLUMNS) {
    rows.push(metrics.slice(index, index + COLUMNS));
  }
  return rows;
}

interface Grid {
  columns: number[];
  rows: number[];
  columnSpacing: number;
  rowSpacing: number;
}

/**
 * Match each reading to one metric of the tab.
 *
 * The gauge is a fixed three-column grid. A readable label is the strongest
 * signal, so it wins first. Everything else is placed by the cell it occupies:
 * columns are anchored by the label text (so a missing number never shifts the
 * grid) and rows are clustered from the numbers themselves. Values that sit
 * outside the detected grid are left unmapped instead of being forced onto a
 * metric - a missing reading is safer than a wrong one.
 *
 * `words` is optional (tests and callers that only have candidates can omit
 * it); when present its labels make column detection much more reliable.
 */
export function assignCandidates(
  candidates: OcrCandidate[],
  tab: ScreenTab,
  words: OcrWord[] = [],
): Record<string, string> {
  const metrics = TAB_METRICS[tab];
  if (candidates.length === 0) return {};

  const grid = estimateGrid(candidates, words, Math.ceil(metrics.length / COLUMNS));
  const accepted = grid === null ? candidates : candidates.filter((item) => inGrid(item, grid));
  const taken = new Map<string, OcrCandidate>();

  // 1. Labels: prefer the clearest match when two readings claim the same name.
  for (const item of accepted) {
    const metric = bestMatchingMetric(item.label, metrics);
    if (metric === '') continue;
    const previous = taken.get(metric);
    if (previous === undefined || labelScore(item) > labelScore(previous)) {
      taken.set(metric, item);
    }
  }

  // 2. Position: assign the closest remaining reading to each free cell.
  if (grid !== null) {
    const options: { item: OcrCandidate; index: number; cost: number }[] = [];
    for (const item of accepted) {
      if ([...taken.values()].includes(item)) continue;
      const column = nearestIndex(grid.columns, centerX(item.bbox));
      const row = nearestIndex(grid.rows, centerY(item.bbox));
      if (column < 0 || row < 0) continue;
      const index = row * COLUMNS + column;
      if (index >= metrics.length) continue;
      options.push({
        item,
        index,
        cost:
          Math.abs(grid.columns[column] - centerX(item.bbox)) / grid.columnSpacing +
          Math.abs(grid.rows[row] - centerY(item.bbox)) / grid.rowSpacing,
      });
    }

    options.sort((a, b) => a.cost - b.cost);
    for (const option of options) {
      const metric = metrics[option.index];
      if (taken.has(metric)) continue;
      taken.set(metric, option.item);
    }
  }

  const mapping: Record<string, string> = {};
  for (const [metric, item] of taken) {
    mapping[item.id] = metric;
    item.value = correctValueForMetric(metric, item.value);
  }
  return mapping;
}

/** Arrange the readings into every slot of the tab, in device order. */
export function buildTemplate(
  candidates: OcrCandidate[],
  mapping: Record<string, string>,
  tab: ScreenTab,
): TemplateCell[] {
  return TAB_METRICS[tab].map((metric) => ({
    metric,
    candidate: candidates.find((item) => mapping[item.id] === metric) ?? null,
  }));
}

/**
 * Build the screen grid. Columns come from the (usually reliable) label text;
 * if the labels are too sparse we fall back to the values themselves. Rows are
 * always clustered from the detected values so the two-row tab 3 layout works.
 */
function estimateGrid(
  candidates: OcrCandidate[],
  words: OcrWord[],
  rowCount: number,
): Grid | null {
  const labelColumns = clusterCenters(
    labelGroups(words).map((group) => centerX(group.box)),
    COLUMNS,
  );
  const candidateColumns = clusterCenters(
    candidates.map((item) => centerX(item.bbox)),
    COLUMNS,
  );

  const columns =
    labelColumns.length >= 2
      ? labelColumns
      : candidateColumns.length >= 2
        ? candidateColumns
        : candidates.length > 0
          ? [mean(candidates.map((item) => centerX(item.bbox)))]
          : [];

  if (columns.length === 0) return null;

  const rows = clusterCenters(
    candidates.map((item) => centerY(item.bbox)),
    rowCount,
  );
  if (rows.length === 0) return null;

  const columnSpacing = medianGap(columns, 0.16);
  const rowSpacing = medianGap(rows, 0.1);
  return { columns, rows, columnSpacing, rowSpacing };
}

function inGrid(candidate: OcrCandidate, grid: Grid): boolean {
  const column = nearestIndex(grid.columns, centerX(candidate.bbox));
  const row = nearestIndex(grid.rows, centerY(candidate.bbox));
  if (column < 0 || row < 0) return false;
  const dx = Math.abs(grid.columns[column] - centerX(candidate.bbox));
  const dy = Math.abs(grid.rows[row] - centerY(candidate.bbox));
  // Half a cell of slack in each direction; anything further is device-body
  // text or a fragment, not a reading in that cell.
  return dx <= 0.5 * grid.columnSpacing && dy <= 0.5 * grid.rowSpacing;
}

function labelScore(candidate: OcrCandidate): number {
  return candidate.label.replace(/[^a-z0-9]/gi, '').length;
}

/**
 * Split 1-D values into `count` clusters (a small, deterministic k-means).
 * Quantile seeds stop one stray token from pulling a whole row off centre.
 */
function clusterCenters(values: number[], count: number): number[] {
  if (values.length === 0 || count <= 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const limit = Math.min(count, sorted.length);
  let centers = Array.from(
    { length: limit },
    (_, index) => sorted[Math.floor(((index + 0.5) * sorted.length) / limit)],
  ).sort((a, b) => a - b);

  for (let iteration = 0; iteration < 12; iteration += 1) {
    const groups: number[][] = centers.map(() => []);
    for (const value of values) {
      const index = nearestIndex(centers, value);
      groups[index].push(value);
    }
    const next = centers.map((center, index) =>
      groups[index].length > 0 ? mean(groups[index]) : center,
    );
    if (next.every((center, index) => Math.abs(center - centers[index]) < 1e-6)) {
      centers = next;
      break;
    }
    centers = next;
  }

  return centers.sort((a, b) => a - b);
}

function nearestIndex(centers: number[], value: number): number {
  let best = -1;
  let bestDistance = Infinity;
  centers.forEach((center, index) => {
    const distance = Math.abs(center - value);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}

function medianGap(centers: number[], fallback: number): number {
  if (centers.length < 2) return fallback;
  const gaps = centers
    .slice(1)
    .map((center, index) => center - centers[index])
    .filter((gap) => gap > 0.001);
  return gaps.length > 0 ? median(gaps) : fallback;
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function centerX(box: Box): number {
  return (box.x0 + box.x1) / 2;
}

function centerY(box: Box): number {
  return (box.y0 + box.y1) / 2;
}
