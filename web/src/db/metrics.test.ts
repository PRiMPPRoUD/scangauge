import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from './database';
import { allMetrics, DEFAULT_METRICS, seedIfNeeded } from './metrics';

let db: DB;
beforeEach(async () => {
  db = await openDatabase(`test-${crypto.randomUUID()}`);
});

it('seeds nine metrics exactly once', async () => {
  await seedIfNeeded(db);
  await seedIfNeeded(db);
  const metrics = await allMetrics(db);
  expect(metrics).toHaveLength(9);
  expect(metrics.map((m) => m.name)).toContain('Engine RPM');
});

it('seeds the three sample alert rules', async () => {
  await seedIfNeeded(db);
  const rules = await db.getAll('alertRules');
  expect(rules.map((r) => `${r.metric}${r.op}${r.threshold}`)).toEqual([
    'Coolant Temp>105',
    'Boost Pressure>20',
    'Engine RPM>6500',
  ]);
});

it('exposes the default metric list with units', () => {
  expect(DEFAULT_METRICS.find((m) => m.name === 'Coolant Temp')?.unit).toBe('°C');
  expect(DEFAULT_METRICS.find((m) => m.name === 'Fuel Flow')?.unit).toBe('L/h');
});
