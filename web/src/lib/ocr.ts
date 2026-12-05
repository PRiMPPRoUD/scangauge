import { createWorker, type Worker } from 'tesseract.js';
import { normalizeBox, wordsToCandidates } from './parse';
import type { OcrCandidate, OcrWord, ScreenTab } from '../types';

export interface OcrInput {
  blob: Blob;
  width: number;
  height: number;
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

export async function extractCandidates(
  input: OcrInput,
  screenTab: ScreenTab,
  onProgress?: (progress: number) => void,
): Promise<OcrCandidate[]> {
  const words = await recognizeWords(input, onProgress);
  return wordsToCandidates(words, screenTab);
}

export async function terminateWorker(): Promise<void> {
  if (!workerPromise) return;
  const worker = await workerPromise;
  await worker.terminate();
  workerPromise = null;
}
