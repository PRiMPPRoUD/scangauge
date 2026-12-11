import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from './database';
import { getSettings, updateSettings } from './settings';

let db: DB;
beforeEach(async () => {
  db = await openDatabase(`test-${crypto.randomUUID()}`);
});

it('defaults onboarding to false and persists updates', async () => {
  expect((await getSettings(db)).onboardingDone).toBe(false);
  await updateSettings(db, { onboardingDone: true });
  expect((await getSettings(db)).onboardingDone).toBe(true);
});

it('persists anomaly settings across reads', async () => {
  await updateSettings(db, { anomalyDetection: false, anomalySensitivity: 'high' });
  const settings = await getSettings(db);
  expect(settings.anomalyDetection).toBe(false);
  expect(settings.anomalySensitivity).toBe('high');
});

it('fills missing anomaly settings for existing installs', async () => {
  await db.put('settings', { id: 'app', onboardingDone: true, theme: 'dark' } as never);
  const settings = await getSettings(db);
  expect(settings.anomalyDetection).toBe(true);
  expect(settings.anomalySensitivity).toBe('normal');
});
