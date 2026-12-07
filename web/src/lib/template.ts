import { bestMatchingMetric } from './parse';
import { TAB_METRICS } from '../db/metrics';
import type { OcrCandidate, ScreenTab, Box } from '../types';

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

/**
 * Match each reading to one metric of the tab. Labels are preferred; a reading
 * whose label could not be read (or was already used by a better match) falls
 * back to the cell it occupies on screen. Every metric is used at most once.
 */
export function assignCandidates(
  candidates: OcrCandidate[],
  tab: ScreenTab,
): Record<string, string> {
  const metrics = TAB_METRICS[tab];
  const mapping: Record<string, string> = {};
  const taken = new Set<string>();
  const pending: OcrCandidate[] = [];

  for (const candidate of candidates) {
    const metric = bestMatchingMetric(candidate.label, metrics);
    if (metric !== '' && !taken.has(metric)) {
      mapping[candidate.id] = metric;
      taken.add(metric);
    } else {
      pending.push(candidate);
    }
  }

  if (pending.length === 0) return mapping;

  const positions = cellIndexes(candidates, tab);
  const leftover: OcrCandidate[] = [];

  for (const candidate of pending) {
    const index = positions.get(candidate.id);
    const metric = index === undefined ? undefined : metrics[index];
    if (metric && !taken.has(metric)) {
      mapping[candidate.id] = metric;
      taken.add(metric);
    } else {
      leftover.push(candidate);
    }
  }

  for (const candidate of leftover) {
    const metric = metrics.find((name) => !taken.has(name));
    if (!metric) break;
    mapping[candidate.id] = metric;
    taken.add(metric);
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
 * Rough row/column index of each reading, used only when its label is missing.
 * Readings on the same line share a row; clusters are found from the detected
 * boxes rather than assuming the photo is cropped to the display.
 */
function cellIndexes(
  candidates: OcrCandidate[],
  tab: ScreenTab,
): Map<string, number> {
  const rows = Math.ceil(TAB_METRICS[tab].length / COLUMNS);
  const xCenters = candidates.map((item) => centerX(item.bbox));
  const yCenters = candidates.map((item) => centerY(item.bbox));
  const widths = candidates.map((item) => item.bbox.x1 - item.bbox.x0);
  const heights = candidates.map((item) => item.bbox.y1 - item.bbox.y0);

  const columns = clusterCenters(xCenters, median(widths) * 0.75);
  const lines = clusterCenters(yCenters, median(heights) * 0.75);

  const indexes = new Map<string, number>();
  candidates.forEach((candidate, index) => {
    const column = nearestCenter(columns, xCenters[index]);
    const row = nearestCenter(lines, yCenters[index]);
    if (column < 0 || row < 0 || row >= rows) return;
    indexes.set(candidate.id, row * COLUMNS + column);
  });
  return indexes;
}

function clusterCenters(values: number[], tolerance: number): number[] {
  const centers: number[] = [];
  for (const value of [...values].sort((a, b) => a - b)) {
    const last = centers[centers.length - 1];
    if (last === undefined || value - last > tolerance) centers.push(value);
  }
  return centers;
}

function nearestCenter(centers: number[], value: number): number {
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

function centerX(box: Box): number {
  return (box.x0 + box.x1) / 2;
}

function centerY(box: Box): number {
  return (box.y0 + box.y1) / 2;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}
