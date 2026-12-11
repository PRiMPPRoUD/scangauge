import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { ChartsView } from './ChartsView';
import { renderWithApp } from '../test/renderWithApp';
import { addReading } from '../db/readings';

vi.mock('chart.js/auto', () => ({
  default: class {
    constructor() {}
    destroy() {}
  },
}));

it('lists metrics and renders a chart for the selected metric', async () => {
  await renderWithApp(<ChartsView />, {
    seed: async (db) => {
      await addReading(db, {
        metric: 'Engine RPM',
        value: 748,
        timestamp: 1000,
        source: 'photo',
        screenTab: 1,
      });
    },
  });

  expect(await screen.findByRole('heading', { name: 'Charts' })).toBeTruthy();
  expect(await screen.findByText('Engine RPM')).toBeTruthy();
  expect(await screen.findByRole('img', { name: /Engine RPM chart/i })).toBeTruthy();
});

it('marks unusual readings with a caption', async () => {
  await renderWithApp(<ChartsView />, {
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

  expect(await screen.findByText('Red dots are unusual readings.')).toBeTruthy();
});

it('shows several metrics together after selecting more than one', async () => {
  await renderWithApp(<ChartsView />, {
    seed: async (db) => {
      for (const metric of ['Engine RPM', 'Coolant Temp']) {
        await addReading(db, {
          metric,
          value: metric === 'Engine RPM' ? 750 : 100,
          timestamp: 1000,
          source: 'photo',
          screenTab: 1,
        });
      }
    },
  });

  await screen.findByRole('img', { name: /chart/i });
  fireEvent.click(screen.getByRole('button', { name: 'Engine RPM' }));

  const chart = await screen.findByRole('img', { name: /Coolant Temp/i });
  expect(chart.getAttribute('aria-label')).toMatch(/Engine RPM/);
  expect(chart.getAttribute('aria-label')).toMatch(/Coolant Temp/);
});

it('offers a normalize toggle, on by default', async () => {
  await renderWithApp(<ChartsView />, {
    seed: async (db) => {
      await addReading(db, {
        metric: 'Engine RPM',
        value: 748,
        timestamp: 1000,
        source: 'photo',
        screenTab: 1,
      });
    },
  });

  const toggle = (await screen.findByLabelText('Normalize scales')) as HTMLInputElement;
  expect(toggle.checked).toBe(true);
});

it('keeps the last selected metric selected', async () => {
  await renderWithApp(<ChartsView />, {
    seed: async (db) => {
      await addReading(db, {
        metric: 'Engine RPM',
        value: 748,
        timestamp: 1000,
        source: 'photo',
        screenTab: 1,
      });
    },
  });

  const chip = await screen.findByRole('button', { name: 'Engine RPM' });
  fireEvent.click(chip);
  expect(await screen.findByRole('img', { name: /Engine RPM chart/i })).toBeTruthy();
});
