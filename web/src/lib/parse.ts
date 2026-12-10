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

/** A word is a label when it contains letters and no number of its own. */
function isLabelWord(item: OcrWord): boolean {
  return /[a-z]/i.test(item.text) && valueOfToken(item.text) === null;
}

/** A standalone minus/dash token, which OCR often splits from its number. */
function isMinusToken(item: OcrWord): boolean {
  return /^[-−–—]$/.test(item.text.trim());
}

/**
 * Tesseract often returns the minus of a negative reading (Boost/vacuum) as its
 * own token immediately left of the digits. Attach it back so "-9.4" is not
 * silently read as "+9.4".
 */
function hasLeadingMinus(valueBox: Box, minusBoxes: Box[]): boolean {
  return minusBoxes.some((minus) => {
    const overlap =
      Math.min(minus.y1, valueBox.y1) - Math.max(minus.y0, valueBox.y0);
    const shorter = Math.min(minus.y1 - minus.y0, valueBox.y1 - valueBox.y0);
    const onLeft = minus.x1 <= valueBox.x0 + 0.005;
    const close = valueBox.x0 - minus.x1 <= 0.025;
    return shorter > 0 && overlap >= 0.5 * shorter && onLeft && close;
  });
}

function horizontalGap(a: Box, b: Box): number {
  if (a.x1 < b.x0) return b.x0 - a.x1;
  if (b.x1 < a.x0) return a.x0 - b.x1;
  return 0;
}

export interface LabelGroup {
  text: string;
  box: Box;
  /** Mean OCR confidence 0..100. */
  confidence: number;
}

/** A label line is at most one gauge cell wide. */
const MAX_LABEL_WIDTH = 0.24;
/** Longest believable label (letters only), e.g. "Barometric Pres". */
const MAX_LABEL_LETTERS = 30;
/** Labels are short phrases; longer runs are OCR noise across the screen. */
const MAX_LABEL_WORDS = 4;

function isUsefulLabelGroup(group: LabelGroup): boolean {
  const letters = group.text.replace(/[^a-z]/gi, '').length;
  const words = group.text.split(/\s+/).filter(Boolean).length;
  return (
    letters >= 2 &&
    letters <= MAX_LABEL_LETTERS &&
    words <= MAX_LABEL_WORDS &&
    group.box.x1 - group.box.x0 <= MAX_LABEL_WIDTH &&
    group.confidence >= 40
  );
}

/**
 * Group the words that make up each label line. OCR splits "Manifold Pressure"
 * and "Cat Temp B1S1" into separate words; words on the same line are merged
 * only across small gaps (~2% of the image width) so neighbouring cells stay
 * separate. Returns the merged text, the union box, and the mean confidence.
 *
 * A row of garbage characters can span several cells ("TN ERC ~N IN ..."), so
 * groups that are too wide, too long, or too low-confidence are discarded
 * before they can be mistaken for a metric name.
 */
export function labelGroups(items: OcrWord[]): LabelGroup[] {
  const labels = items.filter(
    (item) => isLabelWord(item) && (item.confidence ?? 100) >= 40,
  );
  const parents = labels.map((_, index) => index);
  const find = (index: number): number => {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]];
      index = parents[index];
    }
    return index;
  };
  const union = (a: number, b: number) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parents[rootB] = rootA;
  };

  for (let i = 0; i < labels.length; i += 1) {
    for (let j = i + 1; j < labels.length; j += 1) {
      if (
        sameLine(labels[i].box, labels[j].box) &&
        horizontalGap(labels[i].box, labels[j].box) <= 0.02
      ) {
        union(i, j);
      }
    }
  }

  const grouped = new Map<number, OcrWord[]>();
  labels.forEach((item, index) => {
    const root = find(index);
    const group = grouped.get(root);
    if (group) group.push(item);
    else grouped.set(root, [item]);
  });

  return [...grouped.values()]
    .map((group) => {
      const sorted = [...group].sort((a, b) => a.box.x0 - b.box.x0);
      const confidence =
        sorted.reduce((sum, item) => sum + (item.confidence ?? 100), 0) /
        sorted.length;
      return {
        text: sorted
          .map((item) => item.text.trim())
          .filter(Boolean)
          .join(' '),
        box: {
          x0: Math.min(...sorted.map((item) => item.box.x0)),
          y0: Math.min(...sorted.map((item) => item.box.y0)),
          x1: Math.max(...sorted.map((item) => item.box.x1)),
          y1: Math.max(...sorted.map((item) => item.box.y1)),
        },
        confidence,
      };
    })
    .filter(isUsefulLabelGroup);
}

/**
 * The vertical distance a label may sit from its number. Neighbouring rows are
 * roughly 10% of the image apart, so anything further than ~6% belongs to a
 * different row and must not be inherited (this is what used to attach the
 * "Fuel Level" label to the Ignition Timing number one row below it).
 */
const MAX_LABEL_GAP = 0.06;

function isEngineLoadGroup(text: string): boolean {
  return text
    .split(/[^a-zA-Z]+/)
    .some((token) => isEngineLoadLabel(token));
}

/**
 * Find the nearest label block that belongs to `valueBox` and overlaps it
 * horizontally. Labels normally sit above the number (y grows downward),
 * except for Engine Load, which may sit below.
 */
export function nearestLabel(valueBox: Box, items: OcrWord[]): string | null {
  let best: { text: string; distance: number } | null = null;

  for (const group of labelGroups(items)) {
    const above =
      group.box.y1 <= valueBox.y0 + 0.02 &&
      valueBox.y0 - group.box.y1 <= MAX_LABEL_GAP;
    const below =
      isEngineLoadGroup(group.text) &&
      group.box.y0 >= valueBox.y1 - 0.02 &&
      group.box.y0 - valueBox.y1 <= MAX_LABEL_GAP;
    const overlapsX =
      group.box.x1 > valueBox.x0 && group.box.x0 < valueBox.x1;
    if ((!above && !below) || !overlapsX) continue;

    const distance = above
      ? Math.abs(group.box.y1 - valueBox.y0)
      : Math.abs(group.box.y0 - valueBox.y1);
    if (best === null || distance < best.distance) {
      best = { text: group.text, distance };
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
  const minusBoxes = words.filter(isMinusToken).map((word) => word.box);

  for (const word of words) {
    const parsed = valueOfToken(word.text);
    if (parsed === null) continue;
    if (word.box.y0 >= 0.88) continue; // bottom tab strip
    const value = hasLeadingMinus(word.box, minusBoxes) ? -Math.abs(parsed) : parsed;

    candidates.push({
      id: crypto.randomUUID(),
      label: nearestLabel(word.box, words) ?? '',
      value,
      bbox: word.box,
      screenTab,
      confidence: word.confidence,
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
