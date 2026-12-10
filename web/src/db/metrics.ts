import type { DB } from './database';
import type { MetricDef, ScreenTab } from '../types';

/**
 * The readings shown on each ScanGauge 3 screen, in the order they appear on
 * the device. Some metrics (Boost Pressure, Engine Load) appear on more than
 * one tab; the canonical metric list below keeps one definition each.
 */
export const TAB_METRICS: Record<ScreenTab, string[]> = {
  1: [
    'Boost Pressure',
    'Manifold Pressure',
    'Coolant Temp',
    'Fuel Rail Pres',
    'Ambient Temp',
    'Barometric Pres',
    'Engine RPM',
    'Intake Temp',
    'Fuel Flow',
  ],
  2: [
    'Fuel Level',
    'Speed',
    'Battery Voltage',
    'Ignition Timing',
    'Engine Load',
    'A/F B1S1',
    'Cat Temp B1S1',
    'Cat Temp B1S2',
    'Trip Distance',
  ],
  3: ['Boost Pressure', 'Instant KPL', 'TFT', 'Engine Load', 'Trip KPL'],
};

const METRIC_UNITS: Record<string, string> = {
  'Boost Pressure': 'psi',
  'Manifold Pressure': 'psi',
  'Coolant Temp': '°C',
  'Fuel Rail Pres': 'psi',
  'Ambient Temp': '°C',
  'Barometric Pres': 'psi',
  'Engine RPM': 'RPM',
  'Intake Temp': '°C',
  'Fuel Flow': 'L/h',
  'Fuel Level': '%',
  Speed: 'km/h',
  'Battery Voltage': 'V',
  'Ignition Timing': '°',
  'Engine Load': '%',
  'A/F B1S1': 'AFR',
  'Cat Temp B1S1': '°C',
  'Cat Temp B1S2': '°C',
  'Trip Distance': 'km',
  TFT: '°C',
  'Instant KPL': 'km/L',
  'Trip KPL': 'km/L',
};

function buildDefaultMetrics(): MetricDef[] {
  const seen = new Set<string>();
  const metrics: MetricDef[] = [];

  for (const tab of [1, 2, 3] as ScreenTab[]) {
    for (const name of TAB_METRICS[tab]) {
      if (seen.has(name)) continue;
      seen.add(name);
      metrics.push({ name, unit: METRIC_UNITS[name] ?? '', order: metrics.length });
    }
  }

  return metrics;
}

export const DEFAULT_METRICS: MetricDef[] = buildDefaultMetrics();

const SAMPLE_RULES = [
  { metric: 'Coolant Temp', op: '>' as const, threshold: 105 },
  { metric: 'Boost Pressure', op: '>' as const, threshold: 20 },
  { metric: 'Engine RPM', op: '>' as const, threshold: 6500 },
];

export async function seedIfNeeded(db: DB): Promise<void> {
  const existing = await db.getAll('metricDefs');
  const existingNames = new Set(existing.map((metric) => metric.name));
  const missing = DEFAULT_METRICS.filter((metric) => !existingNames.has(metric.name));
  const fresh = existing.length === 0;

  if (missing.length === 0 && !fresh) return;

  const ruleCount = await db.count('alertRules');
  const tx = db.transaction(['metricDefs', 'alertRules'], 'readwrite');
  const metrics = tx.objectStore('metricDefs');
  const rules = tx.objectStore('alertRules');

  let nextOrder = existing.reduce((max, metric) => Math.max(max, metric.order), -1) + 1;
  const writes: Promise<unknown>[] = [];

  for (const metric of missing) {
    writes.push(metrics.add(fresh ? metric : { ...metric, order: nextOrder++ }));
  }

  // Only seed the example alerts on a brand-new store, so upgrading an
  // existing install never brings back rules the user may have deleted.
  if (fresh && ruleCount === 0) {
    for (const rule of SAMPLE_RULES) {
      writes.push(rules.add({ ...rule, isEnabled: true, isAlerted: false }));
    }
  }

  await Promise.all(writes);
  await tx.done;
}

export async function allMetrics(db: DB): Promise<MetricDef[]> {
  return db.getAllFromIndex('metricDefs', 'by-order');
}
