import { createWorker, type Worker } from 'tesseract.js';
import { detectGaugeRegion, filterWordsToRegion, layoutForTab } from './gauge';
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

export async function terminateWorker(): Promise<void> {
  if (!workerPromise) return;
  const worker = await workerPromise;
  await worker.terminate();
  workerPromise = null;
}
