import type { DB } from './database';
import type { AppSettings } from '../types';

const DEFAULT_SETTINGS: AppSettings = {
  id: 'app',
  onboardingDone: false,
  theme: 'dark',
};

export async function getSettings(db: DB): Promise<AppSettings> {
  const existing = await db.get('settings', 'app');
  if (existing) return existing;
  await db.put('settings', DEFAULT_SETTINGS);
  return DEFAULT_SETTINGS;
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
