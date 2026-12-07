import { createWorker, type Worker } from 'tesseract.js';
import { detectGaugeRegion, filterWordsToRegion, layoutForTab } from './gauge';
import { scoreTabs } from './tabDetection';
import { normalizeBox, wordsToCandidates } from './parse';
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
): Promise<OcrWord[]> {
  const worker = await getWorker();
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

export async function scanGauge(
  input: OcrInput,
  screenTab: ScreenTab,
  onProgress?: (progress: number) => void,
): Promise<GaugeScan> {
  const words = await recognizeWords(input, onProgress);
  const region = detectGaugeRegion(
    words,
    input.width,
    input.height,
    layoutForTab(screenTab),
  );

  if (region) {
    const scoped = filterWordsToRegion(words, region);
    const candidates = wordsToCandidates(scoped, screenTab);
    if (candidates.length > 0) return { candidates, region };
  }

  // No reliable gauge area (or nothing survived the filter): scan everything,
  // exactly like the old behaviour, so a hard photo still produces something.
  return { candidates: wordsToCandidates(words, screenTab), region: null };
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
  const words = await recognizeWords(input, onProgress);

  // Probe with the tab 1 layout so shared readings are found even if the
  // right tab never gets guessed.
  const probe = candidatesForTab(words, input.width, input.height, 1);
  const { tab } = scoreTabs(probe.candidates, tabMetrics);

  if (tab === null) {
    return { candidates: probe.candidates, region: probe.region, words, width: input.width, height: input.height, tab: null };
  }

  const applied = candidatesForTab(words, input.width, input.height, tab);
  if (applied.candidates.length === 0) {
    return { candidates: probe.candidates, region: probe.region, words, width: input.width, height: input.height, tab };
  }
  return { candidates: applied.candidates, region: applied.region, words, width: input.width, height: input.height, tab };
}

export async function terminateWorker(): Promise<void> {
  if (!workerPromise) return;
  const worker = await workerPromise;
  await worker.terminate();
  workerPromise = null;
}
