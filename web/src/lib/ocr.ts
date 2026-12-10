import { createWorker, PSM, type Worker } from 'tesseract.js';
import { detectGaugeRegion, filterWordsToRegion, layoutForTab } from './gauge';
import { scoreTabs } from './tabDetection';
import { normalizeBox, wordsToCandidates } from './parse';
import {
  applyCellReads,
  mergeMetricCells,
  metricCells,
  parseCellText,
  selectMetricValues,
  type CellRead,
  type MetricCell,
} from './cells';
import { correctValueForMetric } from './metricRange';
import { enhanceCellCrop, enhanceGaugeCrop } from './image';
import type { Box, OcrCandidate, OcrWord, ScreenTab } from '../types';

export interface OcrInput {
  blob: Blob;
  width: number;
  height: number;
}

export interface GaugeScan {
  candidates: OcrCandidate[];
  /** Auto-detected gauge area, or null when the whole photo was scanned. */
  region: Box | null;
}

export interface RecognizeOptions {
  psm?: PSM;
  whitelist?: string;
}

let workerPromise: Promise<Worker> | null = null;

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = createWorker('eng');
  }
  return workerPromise;
}

export async function recognizeWords(
  input: OcrInput,
  onProgress?: (progress: number) => void,
  options: RecognizeOptions = {},
): Promise<OcrWord[]> {
  const worker = await getWorker();
  await worker.setParameters({
    tessedit_pageseg_mode: options.psm ?? PSM.AUTO,
    tessedit_char_whitelist: options.whitelist ?? '',
  });
  onProgress?.(0.05);

  const { data } = await worker.recognize(input.blob);
  const words = (data.words ?? []).map((word) => ({
    text: word.text,
    confidence: word.confidence,
    box: normalizeBox(
      {
        x0: word.bbox.x0,
        y0: word.bbox.y0,
        x1: word.bbox.x1,
        y1: word.bbox.y1,
      },
      input.width,
      input.height,
    ),
  }));

  onProgress?.(1);
  return words;
}

/**
 * A generous box around where the display normally sits. It is only used when
 * region detection cannot find a grid (a blurry tab-3 photo, for example) so
 * the sharper second pass still has a sensible crop to work with.
 */
const FALLBACK_REGION: Box = { x0: 0.12, y0: 0.2, x1: 0.88, y1: 0.8 };

/**
 * The zoomed display is read several times with different thresholds and page
 * segmentation modes. Each variant loses a different glyph ("5" becomes "2",
 * a minus disappears, "522" becomes "222"), but they rarely lose the same one;
 * `selectMetricValues` then votes per gauge cell. The order matters: the
 * gentlest pass is first and wins ties because it preserves the most stroke
 * detail.
 */
const ENHANCED_PASSES: { percentile: number; psm: PSM }[] = [
  { percentile: 0.88, psm: PSM.AUTO },
  { percentile: 0.86, psm: PSM.SPARSE_TEXT },
  { percentile: 0.92, psm: PSM.AUTO },
  { percentile: 0.92, psm: PSM.SPARSE_TEXT },
];

async function recognizeEnhancedCrop(
  input: OcrInput,
  region: Box,
  pass: { percentile: number; psm: PSM },
  onProgress?: (progress: number) => void,
): Promise<OcrWord[]> {
  const enhanced = await enhanceGaugeCrop(input.blob, region, pass.percentile);
  if (!enhanced) return [];

  const words = await recognizeWords(
    {
      blob: enhanced.blob,
      width: enhanced.width,
      height: enhanced.height,
    },
    onProgress,
    { psm: pass.psm },
  );
  return words.map((word) => ({
    ...word,
    box: {
      x0: enhanced.region.x0 + word.box.x0 * (enhanced.region.x1 - enhanced.region.x0),
      y0: enhanced.region.y0 + word.box.y0 * (enhanced.region.y1 - enhanced.region.y0),
      x1: enhanced.region.x0 + word.box.x1 * (enhanced.region.x1 - enhanced.region.x0),
      y1: enhanced.region.y0 + word.box.y1 * (enhanced.region.y1 - enhanced.region.y0),
    },
  }));
}

/** Run every enhanced pass and return their candidate passes plus a flat word list. */
async function readEnhancedPasses(
  input: OcrInput,
  region: Box,
  screenTab: ScreenTab,
  onProgress?: (progress: number) => void,
): Promise<{ passes: OcrCandidate[][]; words: OcrWord[]; wordPasses: OcrWord[][] }> {
  const passes: OcrCandidate[][] = [];
  const words: OcrWord[] = [];
  const wordPasses: OcrWord[][] = [];

  for (let index = 0; index < ENHANCED_PASSES.length; index += 1) {
    const pass = ENHANCED_PASSES[index];
    const passWords = await recognizeEnhancedCrop(input, region, pass, (progress) =>
      onProgress?.((index + progress) / ENHANCED_PASSES.length),
    );
    words.push(...passWords);
    wordPasses.push(passWords);
    passes.push(wordsToCandidates(passWords, screenTab));
  }

  return { passes, words, wordPasses };
}

function expandBox(box: Box, dx: number, dy: number): Box {
  return {
    x0: Math.max(0, box.x0 - dx),
    y0: Math.max(0, box.y0 - dy),
    x1: Math.min(1, box.x1 + dx),
    y1: Math.min(1, box.y1 + dy),
  };
}

/** Read one magnified cell as a single numeric line. */
async function recognizeLine(
  input: { blob: Blob; width: number; height: number },
): Promise<{ text: string; confidence: number }> {
  const worker = await getWorker();
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
    tessedit_char_whitelist: '',
  });
  const { data } = await worker.recognize(input.blob);
  const words = data.words ?? [];
  const confidence =
    words.length > 0
      ? words.reduce((sum, word) => sum + word.confidence, 0) / words.length
      : data.confidence ?? 0;
  return { text: data.text ?? '', confidence };
}

/** Thresholds tried on a close-up cell; each keeps a different faint stroke. */
const CELL_FRACTIONS = [0.65, 0.75];

/**
 * Turn the full-display passes into one candidate per metric. Cells are
 * located from the labels (with a grid fallback), the passes vote inside each
 * cell, and any cell without a majority gets a magnified close-up read at two
 * thresholds — that is what recovers a minus sign or decimal point the
 * whole-display threshold erased.
 */
async function readGaugeCells(
  input: OcrInput,
  region: Box,
  tab: ScreenTab,
  passes: OcrCandidate[][],
  labelPasses: OcrWord[][],
  onProgress?: (progress: number) => void,
): Promise<OcrCandidate[]> {
  const scopedRegion = expandBox(region, 0.03, 0.03);
  const cellSets = labelPasses.map((words) =>
    metricCells(filterWordsToRegion(words, scopedRegion), tab),
  );
  const cells = mergeMetricCells(cellSets, tab);
  const selection = selectMetricValues(cells, passes, tab);
  const reads = new Map<string, CellRead[]>();

  for (let index = 0; index < selection.refine.length; index += 1) {
    const cell: MetricCell = selection.refine[index];
    // Centre the close-up on the glyphs themselves when a pass saw them, and
    // keep the crop about one value wide: a wider crop catches the labels of
    // neighbouring cells and the single-line reader garbles the result.
    const anchor = selection.fallbackBoxes.get(cell.metric) ?? cell.box;
    const anchorCx = (anchor.x0 + anchor.x1) / 2;
    const anchorCy = (anchor.y0 + anchor.y1) / 2;
    const cropWidth = Math.min(0.16, Math.max(0.13, (anchor.x1 - anchor.x0) * 1.8));
    const cropHeight = Math.min(0.09, Math.max(0.062, (anchor.y1 - anchor.y0) * 1.9));
    const cropBox: Box = {
      x0: Math.max(0, anchorCx - cropWidth / 2),
      y0: Math.max(0, anchorCy - cropHeight / 2),
      x1: Math.min(1, anchorCx + cropWidth / 2),
      y1: Math.min(1, anchorCy + cropHeight / 2),
    };
    // A wide crop can split one glyph into two ("27" read as "217" at high
    // confidence), so when a pass actually saw narrow glyphs, also read a
    // tight crop hugging them and let the votes compete.
    const cropBoxes: Box[] = [cropBox];
    const anchorWidth = anchor.x1 - anchor.x0;
    const anchorHeight = anchor.y1 - anchor.y0;
    if (selection.fallbackBoxes.has(cell.metric) && anchorWidth <= 0.045) {
      const tightWidth = Math.min(0.13, Math.max(0.045, anchorWidth * 1.9));
      const tightHeight = Math.min(0.09, Math.max(0.05, anchorHeight * 1.9));
      cropBoxes.push({
        x0: Math.max(0, anchorCx - tightWidth / 2),
        y0: Math.max(0, anchorCy - tightHeight / 2),
        x1: Math.min(1, anchorCx + tightWidth / 2),
        y1: Math.min(1, anchorCy + tightHeight / 2),
      });
    }
    const cellReads: CellRead[] = [];
    for (const box of cropBoxes) {
      for (const fraction of CELL_FRACTIONS) {
        const crop = await enhanceCellCrop(input.blob, box, fraction);
        if (!crop) continue;
        const { text, confidence } = await recognizeLine(crop);
        const value = parseCellText(text);
        if (value !== null) {
          cellReads.push({
            value: correctValueForMetric(cell.metric, value),
            confidence,
          });
        }
      }
    }
    if (cellReads.length > 0) reads.set(cell.metric, cellReads);
    onProgress?.(0.9 + 0.1 * ((index + 1) / Math.max(1, selection.refine.length)));
  }

  const values = applyCellReads(selection, reads);
  const candidates: OcrCandidate[] = [];
  for (const cell of cells) {
    const read = values.get(cell.metric);
    if (!read) continue;
    candidates.push({
      id: crypto.randomUUID(),
      label: cell.metric,
      value: read.value,
      bbox: cell.box,
      screenTab: tab,
      confidence: read.confidence,
    });
  }
  void onProgress;
  return candidates;
}

export async function scanGauge(
  input: OcrInput,
  screenTab: ScreenTab,
  onProgress?: (progress: number) => void,
): Promise<GaugeScan> {
  const whole = await recognizeWords(input, (progress) => onProgress?.(progress * 0.2));
  const region =
    detectGaugeRegion(whole, input.width, input.height, layoutForTab(screenTab)) ??
    FALLBACK_REGION;

  const enhanced = await readEnhancedPasses(
    input,
    region,
    screenTab,
    (progress) => onProgress?.(0.2 + progress * 0.75),
  );

  // The low-resolution whole-photo pass is the last voter: it can still read a
  // value that the crop missed, but it never overrules the sharper passes.
  const wholeScoped = filterWordsToRegion(whole, region);
  const wholeCandidates = wordsToCandidates(wholeScoped, screenTab);
  const candidates = await readGaugeCells(
    input,
    region,
    screenTab,
    [...enhanced.passes, wholeCandidates],
    [wholeScoped, ...enhanced.wordPasses],
    (progress) => onProgress?.(0.2 + progress * 0.75),
  );
  onProgress?.(1);

  if (candidates.length > 0) return { candidates, region };

  // Nothing survived: fall back to every word so a hard photo still produces
  // something the user can map by hand.
  return { candidates: wordsToCandidates(whole, screenTab), region: null };
}

export type TabMetrics = Record<ScreenTab, string[]>;

/**
 * Extract readings for a fixed tab: detect the gauge area using that tab's
 * layout and keep only the words inside it.
 */
export function candidatesForTab(
  words: OcrWord[],
  width: number,
  height: number,
  tab: ScreenTab,
): GaugeScan {
  const region = detectGaugeRegion(words, width, height, layoutForTab(tab));
  if (region) {
    const scoped = filterWordsToRegion(words, region);
    const candidates = wordsToCandidates(scoped, tab);
    if (candidates.length > 0) return { candidates, region };
  }
  return { candidates: wordsToCandidates(words, tab), region: null };
}

export interface AnyTabScan extends GaugeScan {
  words: OcrWord[];
  width: number;
  height: number;
  tab: ScreenTab | null;
}

/**
 * OCR a photo, guess which tab it belongs to, then extract readings with the
 * region layout of that tab. `tabMetrics` is the per-tab metric name lists.
 */
export async function scanGaugeAnyTab(
  input: OcrInput,
  tabMetrics: TabMetrics,
  onProgress?: (progress: number) => void,
): Promise<AnyTabScan> {
  const whole = await recognizeWords(input, (progress) => onProgress?.(progress * 0.2));

  // Probe with the tab 1 layout so shared readings are found even if the
  // right tab never gets guessed.
  const probe = candidatesForTab(whole, input.width, input.height, 1);
  const { tab: guess } = scoreTabs(probe.candidates, tabMetrics);
  const region =
    detectGaugeRegion(whole, input.width, input.height, layoutForTab(guess ?? 1)) ??
    FALLBACK_REGION;

  const tabForCells = guess ?? 1;
  const enhanced = await readEnhancedPasses(
    input,
    region,
    tabForCells,
    (progress) => onProgress?.(0.2 + progress * 0.7),
  );
  const wholeScoped = filterWordsToRegion(whole, region);
  const wholeCandidates = wordsToCandidates(wholeScoped, tabForCells);
  const candidates = await readGaugeCells(
    input,
    region,
    tabForCells,
    [...enhanced.passes, wholeCandidates],
    [wholeScoped, ...enhanced.wordPasses],
    (progress) => onProgress?.(progress),
  );
  onProgress?.(1);

  // Re-run tab detection now that the display has been read at full size.
  const { tab } = scoreTabs(candidates, tabMetrics);

  return {
    candidates,
    region,
    words: enhanced.words,
    width: input.width,
    height: input.height,
    tab,
  };
}

export async function terminateWorker(): Promise<void> {
  if (!workerPromise) return;
  const worker = await workerPromise;
  await worker.terminate();
  workerPromise = null;
}
