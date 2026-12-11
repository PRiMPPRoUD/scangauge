import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Dashboard } from './Dashboard';
import { renderWithApp } from '../test/renderWithApp';
import { addReading } from '../db/readings';
import { updateSettings } from '../db/settings';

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
  expect(screen.queryByText('Unusual')).toBeNull();
});

it('lists unusual readings in the anomaly watch card', async () => {
  await renderWithApp(<Dashboard onAddPhoto={() => {}} onManualEntry={() => {}} />, {
    seed: async (db) => {
      const now = Date.now();
      for (const [index, value] of [98, 99, 100, 101, 102, 100].entries()) {
        await addReading(db, {
          metric: 'Coolant Temp',
          value,
          timestamp: now - (10 - index) * 1000,
          source: 'photo',
          screenTab: 1,
        });
      }
      await addReading(db, {
        metric: 'Coolant Temp',
        value: 140,
        timestamp: now,
        source: 'photo',
        screenTab: 1,
      });
    },
  });

  expect(await screen.findByText('Anomaly watch')).toBeTruthy();
  expect(await screen.findByText(/usual range/i)).toBeTruthy();
  expect(screen.getAllByText('Unusual').length).toBeGreaterThan(0);
});

it('shows the learning state before enough readings exist', async () => {
  await renderWithApp(<Dashboard onAddPhoto={() => {}} onManualEntry={() => {}} />, {
    seed: async (db) => {
      await addReading(db, {
        metric: 'Engine RPM',
        value: 748,
        timestamp: Date.now(),
        source: 'photo',
        screenTab: 1,
      });
    },
  });

  expect(await screen.findByText('Learning normal ranges…')).toBeTruthy();
  expect(await screen.findByText('0 of 1 metrics ready')).toBeTruthy();
});

it('hides the anomaly watch when detection is disabled', async () => {
  await renderWithApp(<Dashboard onAddPhoto={() => {}} onManualEntry={() => {}} />, {
    seed: async (db) => {
      await updateSettings(db, { anomalyDetection: false });
      await addReading(db, {
        metric: 'Engine RPM',
        value: 748,
        timestamp: Date.now(),
        source: 'photo',
        screenTab: 1,
      });
    },
  });

  expect(await screen.findByText('Engine RPM')).toBeTruthy();
  expect(screen.queryByText('Anomaly watch')).toBeNull();
});
