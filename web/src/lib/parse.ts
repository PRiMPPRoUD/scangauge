import type { Box, OcrCandidate, OcrWord, ScreenTab } from '../types';

/**
 * Pull a number out of an OCR token. Mirrors the iOS parser: keep digits,
 * dots, and minus signs, then require a finite result.
 */
export function parseNumber(text: string): number | null {
  const cleaned = text.replace(/[^0-9.-]/g, '');
  if (cleaned === '') return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Convert a pixel bounding box to normalized 0..1 coordinates. */
export function normalizeBox(box: Box, width: number, height: number): Box {
  return {
    x0: box.x0 / width,
    y0: box.y0 / height,
    x1: box.x1 / width,
    y1: box.y1 / height,
  };
}

/**
 * Find the nearest non-numeric text block sitting just above `valueBox`
 * and horizontally overlapping it. Coordinates are pixel space (y grows
 * downward), so "above" means a smaller y.
 */
export function nearestLabel(valueBox: Box, items: OcrWord[]): string | null {
  let best: { text: string; distance: number } | null = null;

  for (const item of items) {
    if (parseNumber(item.text) !== null) continue;

    const above = item.box.y1 <= valueBox.y0 + 0.02;
    const overlapsX = item.box.x1 > valueBox.x0 && item.box.x0 < valueBox.x1;
    if (!above || !overlapsX) continue;

    const distance = Math.abs(item.box.y1 - valueBox.y0);
    if (best === null || distance < best.distance) {
      best = { text: item.text.trim(), distance };
    }
  }

  return best ? best.text : null;
}

/**
 * Turn recognized words into numeric candidates, skipping the small tab
 * numbers along the bottom edge of the screen.
 */
export function wordsToCandidates(words: OcrWord[], screenTab: ScreenTab): OcrCandidate[] {
  const candidates: OcrCandidate[] = [];

  for (const word of words) {
    const value = parseNumber(word.text);
    if (value === null) continue;
    if (word.box.y0 >= 0.88) continue; // bottom tab strip

    candidates.push({
      id: crypto.randomUUID(),
      label: nearestLabel(word.box, words) ?? '',
      value,
      bbox: word.box,
      screenTab,
    });
  }

  return candidates.sort((a, b) => {
    if (Math.abs(a.bbox.y0 - b.bbox.y0) > 0.02) return a.bbox.y0 - b.bbox.y0;
    return a.bbox.x0 - b.bbox.x0;
  });
}

/** Suggest a metric name from a detected label. */
export function bestMatchingMetric(label: string, metricNames: string[]): string {
  const needle = label.toLowerCase().trim();
  if (needle === '') return '';

  const exact = metricNames.find((m) => m.toLowerCase() === needle);
  if (exact) return exact;

  const partial = metricNames.find((m) => {
    const candidate = m.toLowerCase();
    return candidate.includes(needle) || needle.includes(candidate);
  });
  return partial ?? '';
}
