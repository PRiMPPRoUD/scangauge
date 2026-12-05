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
