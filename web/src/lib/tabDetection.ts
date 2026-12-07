import type { OcrCandidate, ScreenTab } from '../types';
import { bestMatchingMetric } from './parse';

export interface TabScores {
  scores: Record<ScreenTab, number>;
  tab: ScreenTab | null;
}

export function scoreTabs(candidates: OcrCandidate[], tabMetrics: Record<ScreenTab, string[]>): TabScores {
  const scores: Record<ScreenTab, number> = { 1: 0, 2: 0, 3: 0 };
  const tabs: ScreenTab[] = [1, 2, 3];
  
  for (const tab of tabs) {
    const matched = new Set<string>();
    for (const candidate of candidates) {
      const name = bestMatchingMetric(candidate.label, tabMetrics[tab]);
      if (name) matched.add(name);
    }
    scores[tab] = matched.size;
  }

  const sortedTabs = [...tabs].sort((a, b) => scores[b] - scores[a] || a - b);
  const first = sortedTabs[0];
  const second = sortedTabs[1];
  const tab = scores[first] > 0 && scores[first] >= scores[second] + 1 ? first : null;

  return { scores, tab };
}