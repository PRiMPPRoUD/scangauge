import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';
import { openDatabase } from './db/database';
import { seedIfNeeded } from './db/metrics';
import { updateSettings } from './db/settings';

async function makeDb(onboardingDone: boolean) {
  const db = await openDatabase(`test-${crypto.randomUUID()}`);
  await seedIfNeeded(db);
  await updateSettings(db, { onboardingDone });
  return db;
}

it('shows onboarding until it is completed', async () => {
  const db = await makeDb(false);
  render(<App db={db} />);
  expect(await screen.findByText('Welcome to ScanGauge 3')).toBeTruthy();
});

it('shows the dashboard and switches tabs', async () => {
  const db = await makeDb(true);
  render(<App db={db} />);

  expect(await screen.findByText('No readings yet')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Charts' }));
  expect(await screen.findByRole('heading', { name: 'Charts' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  expect(await screen.findByRole('heading', { name: 'Settings' })).toBeTruthy();
});

it('opens and closes the manual entry modal', async () => {
  const db = await makeDb(true);
  render(<App db={db} />);

  fireEvent.click(await screen.findByRole('button', { name: 'Manual Entry' }));
  expect(await screen.findByRole('heading', { name: 'Manual Entry' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('heading', { name: 'Manual Entry' })).toBeNull();
});
