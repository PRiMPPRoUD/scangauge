import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from './database';
import {
  addReading,
  allReadings,
  baselineValue,
  deleteAllReadings,
  latestPerMetric,
  readingsForMetric,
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

  it('deletes everything', async () => {
    await addReading(db, reading('A', 1, 1000));
    await deleteAllReadings(db);
    expect(await allReadings(db)).toEqual([]);
  });
});
