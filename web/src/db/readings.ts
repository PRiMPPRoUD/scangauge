import type { DB } from './database';
import type { Reading } from '../types';
import { latestPerMetricFromList } from '../lib/readings';

export async function addReading(db: DB, reading: Reading): Promise<number> {
  return db.add('readings', reading);
}

export async function allReadings(db: DB): Promise<Reading[]> {
  const readings = await db.getAll('readings');
  return readings.sort((a, b) => b.timestamp - a.timestamp);
}

export async function readingsForMetric(db: DB, metric: string): Promise<Reading[]> {
  const readings = await db.getAllFromIndex('readings', 'by-metric', metric);
  return readings.sort((a, b) => b.timestamp - a.timestamp);
}

export async function baselineValue(db: DB, metric: string): Promise<number | null> {
  const readings = await readingsForMetric(db, metric);
  return readings.length > 0 ? readings[0].value : null;
}

export async function latestPerMetric(db: DB): Promise<Record<string, Reading>> {
  return latestPerMetricFromList(await allReadings(db));
}

export async function deleteAllReadings(db: DB): Promise<void> {
  await db.clear('readings');
}
