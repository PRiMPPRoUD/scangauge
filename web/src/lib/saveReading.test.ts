import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from '../db/database';
import { seedIfNeeded } from '../db/metrics';
import { allRules } from '../db/alertRules';
import { saveReadingWithAlerts } from './saveReading';
import { allReadings } from '../db/readings';
import type { Reading } from '../types';

let db: DB;
beforeEach(async () => {
  db = await openDatabase(`test-${crypto.randomUUID()}`);
  await seedIfNeeded(db);
});

const reading = (value: number): Reading => ({
  metric: 'Coolant Temp',
  value,
  timestamp: Date.now(),
  source: 'manual',
  screenTab: 1,
});

it('fires once, persists state, and re-arms after returning to normal', async () => {
  expect((await saveReadingWithAlerts(db, reading(100))).firedAlerts).toHaveLength(0);
  expect((await saveReadingWithAlerts(db, reading(110))).firedAlerts).toHaveLength(1);
  expect((await saveReadingWithAlerts(db, reading(112))).firedAlerts).toHaveLength(0);
  expect((await saveReadingWithAlerts(db, reading(100))).firedAlerts).toHaveLength(0);
  expect((await saveReadingWithAlerts(db, reading(111))).firedAlerts).toHaveLength(1);

  const rule = (await allRules(db)).find((r) => r.metric === 'Coolant Temp')!;
  expect(rule.isAlerted).toBe(true);
});

it('flags a clear outlier once a baseline exists, and still saves it', async () => {
  for (const value of [98, 99, 100, 101, 102, 100]) {
    await saveReadingWithAlerts(db, reading(value));
  }

  const result = await saveReadingWithAlerts(db, reading(140));
  expect(result.anomaly?.level).toBe('warn');
  expect(result.anomaly?.reason).toMatch(/usual range/);
  expect(await allReadings(db)).toHaveLength(7);
});

it('stores Boost Pressure as a negative magnitude', async () => {
  const boost = (value: number): Reading => ({
    metric: 'Boost Pressure',
    value,
    timestamp: Date.now(),
    source: 'photo',
    screenTab: 1,
  });

  await saveReadingWithAlerts(db, boost(9.6));
  await saveReadingWithAlerts(db, boost(-9.4));

  const stored = (await allReadings(db)).map((r) => r.value).sort((a, b) => a - b);
  expect(stored).toEqual([-9.6, -9.4]);
});

it('does not flag during cold start', async () => {
  const result = await saveReadingWithAlerts(db, reading(140));
  expect(result.anomaly).toBeNull();
});
