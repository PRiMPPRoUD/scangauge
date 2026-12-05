import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from '../db/database';
import { seedIfNeeded } from '../db/metrics';
import { allRules } from '../db/alertRules';
import { saveReadingWithAlerts } from './saveReading';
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
