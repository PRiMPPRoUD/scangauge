export type ScreenTab = 1 | 2 | 3;
export type ReadingSource = 'photo' | 'manual';
export type AlertOp = '>' | '<' | '>=' | '<=';
export type AnomalySensitivity = 'low' | 'normal' | 'high';

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Reading {
  id?: number;
  metric: string;
  value: number;
  timestamp: number;
  source: ReadingSource;
  screenTab: ScreenTab;
  notes?: string;
}

export interface MetricDef {
  id?: number;
  name: string;
  unit: string;
  order: number;
}

export interface AlertRule {
  id?: number;
  metric: string;
  op: AlertOp;
  threshold: number;
  isEnabled: boolean;
  isAlerted: boolean;
}

export interface AppSettings {
  id: 'app';
  onboardingDone: boolean;
  theme: 'dark';
  anomalyDetection: boolean;
  anomalySensitivity: AnomalySensitivity;
}

export interface OcrWord {
  text: string;
  box: Box;
  /** Tesseract confidence 0..100. Optional for fixtures and tests. */
  confidence?: number;
}

export interface OcrCandidate {
  id: string;
  label: string;
  value: number;
  bbox: Box;
  screenTab: ScreenTab;
  /** Tesseract confidence 0..100. Optional for fixtures and tests. */
  confidence?: number;
}
