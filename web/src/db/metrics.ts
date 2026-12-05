import type { DB } from './database';
import type { MetricDef } from '../types';

export const DEFAULT_METRICS: MetricDef[] = [
  { name: 'Engine RPM', unit: 'RPM', order: 0 },
  { name: 'Coolant Temp', unit: '°C', order: 1 },
  { name: 'Boost Pressure', unit: 'psi', order: 2 },
  { name: 'Manifold Pressure', unit: 'psi', order: 3 },
  { name: 'Fuel Rail Pres', unit: 'psi', order: 4 },
  { name: 'Ambient Temp', unit: '°C', order: 5 },
  { name: 'Barometric Pres', unit: 'psi', order: 6 },
  { name: 'Intake Temp', unit: '°C', order: 7 },
  { name: 'Fuel Flow', unit: 'L/h', order: 8 },
];

const SAMPLE_RULES = [
  { metric: 'Coolant Temp', op: '>' as const, threshold: 105 },
  { metric: 'Boost Pressure', op: '>' as const, threshold: 20 },
  { metric: 'Engine RPM', op: '>' as const, threshold: 6500 },
];

export async function seedIfNeeded(db: DB): Promise<void> {
  if ((await db.count('metricDefs')) > 0) return;

  const tx = db.transaction(['metricDefs', 'alertRules'], 'readwrite');
  const metrics = tx.objectStore('metricDefs');
  const rules = tx.objectStore('alertRules');

  await Promise.all([
    ...DEFAULT_METRICS.map((metric) => metrics.add(metric)),
    ...SAMPLE_RULES.map((rule) =>
      rules.add({ ...rule, isEnabled: true, isAlerted: false }),
    ),
  ]);
  await tx.done;
}

export async function allMetrics(db: DB): Promise<MetricDef[]> {
  return db.getAllFromIndex('metricDefs', 'by-order');
}
