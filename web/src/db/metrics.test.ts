import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from './database';
import { allMetrics, DEFAULT_METRICS, seedIfNeeded, TAB_METRICS } from './metrics';

let db: DB;
beforeEach(async () => {
  db = await openDatabase(`test-${crypto.randomUUID()}`);
});

it('covers the readings on all three gauge tabs', () => {
  expect(TAB_METRICS[1]).toHaveLength(9);
  expect(TAB_METRICS[2]).toHaveLength(9);
  expect(TAB_METRICS[3]).toHaveLength(5);
  expect(new Set(TAB_METRICS[1]).size).toBe(9);
  expect(new Set(TAB_METRICS[2]).size).toBe(9);
  expect(new Set(TAB_METRICS[3]).size).toBe(5);
  expect(TAB_METRICS[3]).toEqual([
    'Boost Pressure',
    'TFT',
    'Instant KPL',
    'Trip KPL',
    'Engine Load',
  ]);
  expect(DEFAULT_METRICS).toHaveLength(21);
  expect(DEFAULT_METRICS.map((metric) => metric.name)).toContain('Trip KPL');
});

it('seeds every metric exactly once', async () => {
  await seedIfNeeded(db);
  await seedIfNeeded(db);
  const metrics = await allMetrics(db);
  expect(metrics).toHaveLength(21);
  expect(metrics.map((m) => m.name)).toContain('Engine RPM');
  expect(metrics.map((m) => m.name)).toContain('Cat Temp B1S2');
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

it('adds missing tab metrics to an existing install without duplicating rules', async () => {
  const oldSeed = DEFAULT_METRICS.slice(0, 9);
  for (const metric of oldSeed) {
    await db.add('metricDefs', metric);
  }
  await db.add('alertRules', {
    metric: 'Coolant Temp',
    op: '>',
    threshold: 105,
    isEnabled: true,
    isAlerted: false,
  });

  await seedIfNeeded(db);

  const metrics = await allMetrics(db);
  expect(metrics).toHaveLength(21);
  expect(metrics.map((m) => m.name)).toContain('Speed');
  expect(metrics.map((m) => m.name)).toContain('TFT');
  expect(await db.count('alertRules')).toBe(1);
});

it('exposes the default metric list with units', () => {
  expect(DEFAULT_METRICS.find((m) => m.name === 'Coolant Temp')?.unit).toBe('°C');
  expect(DEFAULT_METRICS.find((m) => m.name === 'Fuel Flow')?.unit).toBe('L/h');
  expect(DEFAULT_METRICS.find((m) => m.name === 'Battery Voltage')?.unit).toBe('V');
  expect(DEFAULT_METRICS.find((m) => m.name === 'Instant KPL')?.unit).toBe('km/L');
});
