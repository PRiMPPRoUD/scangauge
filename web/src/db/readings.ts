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

/** Correct a saved reading's value in place; timestamp and metric stay put. */
export async function updateReadingValue(db: DB, id: number, value: number): Promise<void> {
  const reading = await db.get('readings', id);
  if (!reading) return;
  const stored =
    reading.metric === 'Boost Pressure' ? -Math.abs(value) : value;
  await db.put('readings', { ...reading, value: stored });
}

/**
 * Older builds could store positive Boost Pressure values (OCR dropping the
 * minus sign, manual entries). Boost is a negative magnitude, so flip any
 * positive legacy readings once at startup; safe to run on every launch.
 */
export async function normalizeBoostReadings(db: DB): Promise<void> {
  const readings = await db.getAllFromIndex('readings', 'by-metric', 'Boost Pressure');
  for (const reading of readings) {
    if (reading.value > 0 && reading.id !== undefined) {
      await db.put('readings', { ...reading, value: -reading.value });
    }
  }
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
