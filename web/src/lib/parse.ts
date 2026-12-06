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
 * A token is a reading only when it contains no letters. Sensor labels such as
 * "B1S1" contain digits but are names, not measurements.
 */
function valueOfToken(text: string): number | null {
  if (/[a-z]/i.test(text)) return null;
  return parseNumber(text);
}

/**
 * Engine Load is the one reading whose number sits above its label. Tesseract
 * may return the label as one word or split it, so accept either half.
 */
function isEngineLoadLabel(text: string): boolean {
  const compact = text.toLowerCase().replace(/[^a-z]/g, '');
  return compact === 'engineload' || compact === 'engine' || compact === 'load';
}

function sameLine(a: Box, b: Box): boolean {
  const overlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  const shorter = Math.min(a.y1 - a.y0, b.y1 - b.y0);
  return shorter > 0 && overlap >= 0.5 * shorter;
}

/**
 * Join the words that make up the anchor's label line. OCR splits "Manifold
 * Pressure" and "Cat Temp B1S1" into separate words; only merge across small
 * gaps (about 2.5% of the image width) so neighbouring cells stay separate.
 */
function mergeLabelWords(anchor: OcrWord, items: OcrWord[]): string {
  const line = items.filter(
    (item) =>
      /[a-z]/i.test(item.text) &&
      valueOfToken(item.text) === null &&
      sameLine(anchor.box, item.box),
  );
  const selected = [anchor];
  let changed = true;

  while (changed) {
    changed = false;
    let minX = Math.min(...selected.map((item) => item.box.x0));
    let maxX = Math.max(...selected.map((item) => item.box.x1));

    for (const item of line) {
      if (selected.includes(item)) continue;
      const gap =
        item.box.x1 < minX
          ? minX - item.box.x1
          : item.box.x0 > maxX
            ? item.box.x0 - maxX
            : 0;
      if (gap > 0.02) continue;

      selected.push(item);
      minX = Math.min(minX, item.box.x0);
      maxX = Math.max(maxX, item.box.x1);
      changed = true;
    }
  }

  return selected
    .sort((a, b) => a.box.x0 - b.box.x0)
    .map((item) => item.text.trim())
    .filter(Boolean)
    .join(' ');
}

/**
 * Find the nearest non-numeric text block that belongs to `valueBox` and
 * overlaps it horizontally. Labels normally sit above the number (y grows
 * downward), except for Engine Load, where the label is below.
 */
export function nearestLabel(valueBox: Box, items: OcrWord[]): string | null {
  let best: { word: OcrWord; distance: number } | null = null;

  for (const item of items) {
    if (!/[a-z]/i.test(item.text)) continue;

    const above = item.box.y1 <= valueBox.y0 + 0.02;
    const below =
      isEngineLoadLabel(item.text) &&
      item.box.y0 >= valueBox.y1 - 0.02 &&
      item.box.y0 - valueBox.y1 <= 0.06;
    const overlapsX = item.box.x1 > valueBox.x0 && item.box.x0 < valueBox.x1;
    if ((!above && !below) || !overlapsX) continue;

    const distance = above
      ? Math.abs(item.box.y1 - valueBox.y0)
      : Math.abs(item.box.y0 - valueBox.y1);
    if (best === null || distance < best.distance) {
      best = { word: item, distance };
    }
  }

  return best ? mergeLabelWords(best.word, items) : null;
}

/**
 * Turn recognized words into numeric candidates, skipping the small tab
 * numbers along the bottom edge of the screen.
 */
export function wordsToCandidates(words: OcrWord[], screenTab: ScreenTab): OcrCandidate[] {
  const candidates: OcrCandidate[] = [];

  for (const word of words) {
    const value = valueOfToken(word.text);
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

/** Lowercase and strip punctuation/spaces so OCR variants compare cleanly. */
function compactLabel(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Spellings that appear on the device (or that OCR commonly produces). */
const GAUGE_ALIASES: Record<string, string> = {
  feullevel: 'Fuel Level',
  manifoldpruessure: 'Manifold Pressure',
  fuellvl: 'Fuel Level',
  battervvoltage: 'Battery Voltage',
};

function editDistance(a: string, b: string): number {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  const current = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + cost,
      );
    }
    for (let j = 0; j <= b.length; j += 1) previous[j] = current[j];
  }

  return previous[b.length];
}

function matchMetric(needle: string, metricNames: string[]): string {
  if (needle === '') return '';

  const exact = metricNames.find((name) => compactLabel(name) === needle);
  if (exact) return exact;

  const alias = GAUGE_ALIASES[needle];
  if (alias) {
    const aliasMatch = metricNames.find(
      (name) => compactLabel(name) === compactLabel(alias),
    );
    if (aliasMatch) return aliasMatch;
  }

  const partial = metricNames.find((name) => {
    const candidate = compactLabel(name);
    return candidate.includes(needle) || needle.includes(candidate);
  });
  if (partial) return partial;

  // One or two OCR mistakes are common ("Manifold Pruessure"). Only accept a
  // fuzzy match when nothing else matched, and prefer the closest name.
  let fuzzy: { name: string; distance: number } | null = null;
  for (const name of metricNames) {
    const distance = editDistance(needle, compactLabel(name));
    const limit = Math.min(
      2,
      Math.max(1, Math.floor(Math.min(needle.length, name.length) * 0.2)),
    );
    if (distance <= limit && (fuzzy === null || distance < fuzzy.distance)) {
      fuzzy = { name, distance };
    }
  }

  return fuzzy?.name ?? '';
}

/** Suggest a metric name from a detected label. */
export function bestMatchingMetric(label: string, metricNames: string[]): string {
  const needle = compactLabel(label);
  if (needle === '') return '';

  const direct = matchMetric(needle, metricNames);
  if (direct) return direct;

  // When OCR truncates one word of a multi-word label, try the remaining
  // words individually ("...ail Pres" -> "Pres" -> Fuel Rail Pres).
  for (const token of label.split(/[^a-zA-Z0-9]+/)) {
    const compact = compactLabel(token);
    if (compact === '' || compact === needle) continue;
    const match = matchMetric(compact, metricNames);
    if (match) return match;
  }

  return '';
}
