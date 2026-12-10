import type { DB } from './database';
import type { AppSettings } from '../types';

const DEFAULT_SETTINGS: AppSettings = {
  id: 'app',
  onboardingDone: false,
  theme: 'dark',
  anomalyDetection: true,
  anomalySensitivity: 'normal',
};

export async function getSettings(db: DB): Promise<AppSettings> {
  const existing = await db.get('settings', 'app');
  if (!existing) {
    await db.put('settings', DEFAULT_SETTINGS);
    return DEFAULT_SETTINGS;
  }

  // Merge defaults so installs created before a setting existed get it filled.
  const merged: AppSettings = { ...DEFAULT_SETTINGS, ...existing, id: 'app' };
  if (
    existing.anomalyDetection === undefined ||
    existing.anomalySensitivity === undefined
  ) {
    await db.put('settings', merged);
  }
  return merged;
}

export async function updateSettings(
  db: DB,
  patch: Partial<Omit<AppSettings, 'id'>>,
): Promise<AppSettings> {
  const current = await getSettings(db);
  const next: AppSettings = { ...current, ...patch, id: 'app' };
  await db.put('settings', next);
  return next;
}
