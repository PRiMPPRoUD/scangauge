import { describe, expect, it } from 'vitest';
import samples from './__fixtures__/gauge-samples.json';
import { scoreTabs } from './tabDetection';
import { wordsToCandidates } from './parse';
import { TAB_METRICS } from '../db/metrics';
import type { OcrCandidate, OcrWord } from '../types';

const sampleData = samples as Record<
  string,
  { width: number; height: number; words: OcrWord[] }
>;

function candidate(label: string): OcrCandidate {
  return {
    id: label,
    label,
    value: 1,
    bbox: { x0: 0, y0: 0, x1: 0.1, y1: 0.1 },
    screenTab: 1,
  };
}

describe('scoreTabs', () => {
  it('picks tab 1 from the tab 1 readings', () => {
    const candidates = TAB_METRICS[1].map(candidate);
    expect(scoreTabs(candidates, TAB_METRICS).tab).toBe(1);
  });

  it('picks tab 2 from the tab 2 readings', () => {
    const candidates = TAB_METRICS[2].map(candidate);
    expect(scoreTabs(candidates, TAB_METRICS).tab).toBe(2);
  });

  it('picks tab 3 from the tab 3 readings', () => {
    const candidates = TAB_METRICS[3].map(candidate);
    expect(scoreTabs(candidates, TAB_METRICS).tab).toBe(3);
  });

  it('refuses to guess when there are no readings', () => {
    expect(scoreTabs([], TAB_METRICS).tab).toBeNull();
  });

  it('refuses to guess when no tab matches anything', () => {
    expect(scoreTabs([candidate('Totally Unknown')], TAB_METRICS).tab).toBeNull();
  });

  it('maps the real sample photos to their tab', () => {
    const expected: Record<string, number | null> = { '6248': 1, '6249': 2, '6250': null };
    for (const [name, data] of Object.entries(sampleData)) {
      const candidates = wordsToCandidates(data.words, 1);
      expect(scoreTabs(candidates, TAB_METRICS).tab, name).toBe(expected[name]);
    }
  });
});
