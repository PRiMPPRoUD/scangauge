import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from './database';
import {
  addReading,
  allReadings,
  baselineValue,
  deleteAllReadings,
  latestPerMetric,
  normalizeBoostReadings,
  readingsForMetric,
  updateReadingValue,
} from './readings';
import type { Reading } from '../types';

const reading = (metric: string, value: number, timestamp: number): Reading => ({
  metric,
  value,
  timestamp,
  source: 'manual',
  screenTab: 1,
});

let db: DB;
beforeEach(async () => {
  db = await openDatabase(`test-${crypto.randomUUID()}`);
});

describe('readings store', () => {
  it('returns all readings newest first', async () => {
    await addReading(db, reading('A', 1, 1000));
    await addReading(db, reading('A', 2, 2000));
    await addReading(db, reading('B', 9, 1500));

    const all = await allReadings(db);
    expect(all.map((r) => r.value)).toEqual([2, 9, 1]);
  });

  it('filters by metric and computes the baseline', async () => {
    await addReading(db, reading('A', 1, 1000));
    await addReading(db, reading('A', 2, 2000));
    await addReading(db, reading('B', 9, 1500));

    expect((await readingsForMetric(db, 'A')).map((r) => r.value)).toEqual([2, 1]);
    expect(await baselineValue(db, 'A')).toBe(2);
    expect(await baselineValue(db, 'C')).toBeNull();
  });

  it('returns the latest reading per metric', async () => {
    await addReading(db, reading('A', 1, 1000));
    await addReading(db, reading('A', 2, 2000));
    await addReading(db, reading('B', 9, 1500));

    const latest = await latestPerMetric(db);
    expect(latest.A.value).toBe(2);
    expect(latest.B.value).toBe(9);
  });

  it('updates a reading value in place, keeping the rest untouched', async () => {
    const firstId = await addReading(db, reading('A', 1, 1000));
    await addReading(db, reading('A', 2, 2000));

    await updateReadingValue(db, firstId, 42);

    const all = await allReadings(db);
    expect(all.map((r) => [r.timestamp, r.value])).toEqual([
      [2000, 2],
      [1000, 42],
    ]);
  });

  it('flips legacy positive Boost Pressure readings to negative, once', async () => {
    await addReading(db, reading('Boost Pressure', 9.6, 1000));
    await addReading(db, reading('Boost Pressure', -9.4, 2000));
    await addReading(db, reading('Coolant Temp', 100, 3000));

    await normalizeBoostReadings(db);
    await normalizeBoostReadings(db);

    const all = await allReadings(db);
    expect(all.map((r) => [r.metric, r.value])).toEqual([
      ['Coolant Temp', 100],
      ['Boost Pressure', -9.4],
      ['Boost Pressure', -9.6],
    ]);
  });

  it('deletes everything', async () => {
    await addReading(db, reading('A', 1, 1000));
    await deleteAllReadings(db);
    expect(await allReadings(db)).toEqual([]);
  });
});
