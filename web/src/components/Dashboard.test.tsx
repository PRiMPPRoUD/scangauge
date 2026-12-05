import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Dashboard } from './Dashboard';
import { renderWithApp } from '../test/renderWithApp';
import { addReading } from '../db/readings';

it('shows an empty state with no readings', async () => {
  await renderWithApp(<Dashboard onAddPhoto={() => {}} onManualEntry={() => {}} />);
  expect(await screen.findByText('No readings yet')).toBeTruthy();
});

it('shows the latest value per metric', async () => {
  await renderWithApp(<Dashboard onAddPhoto={() => {}} onManualEntry={() => {}} />, {
    seed: async (db) => {
      await addReading(db, {
        metric: 'Engine RPM',
        value: 748,
        timestamp: 1000,
        source: 'photo',
        screenTab: 1,
      });
      await addReading(db, {
        metric: 'Engine RPM',
        value: 900,
        timestamp: 2000,
        source: 'photo',
        screenTab: 1,
      });
    },
  });

  expect(await screen.findByText('Engine RPM')).toBeTruthy();
  expect(await screen.findByText('900')).toBeTruthy();
});
