import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { openDatabase, type DB } from '../db/database';
import { seedIfNeeded } from '../db/metrics';
import { getSettings } from '../db/settings';
import { AppProvider } from '../state/AppProvider';

export async function renderWithApp(
  ui: ReactNode,
  opts: { seed?: (db: DB) => Promise<void>; dbName?: string } = {},
) {
  const db = await openDatabase(opts.dbName ?? crypto.randomUUID());
  await seedIfNeeded(db);
  if (opts.seed) await opts.seed(db);
  const settings = await getSettings(db);
  const result = render(
    <AppProvider db={db} initialSettings={settings}>
      {ui}
    </AppProvider>,
  );
  return { ...result, db };
}
