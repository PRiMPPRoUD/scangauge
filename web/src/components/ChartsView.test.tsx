import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { ChartsView } from './ChartsView';
import { renderWithApp } from '../test/renderWithApp';
import { addReading } from '../db/readings';
import type { DB } from '../db/database';

const chartConfigs = vi.hoisted(() => [] as Array<Record<string, any>>);

vi.mock('chart.js/auto', () => ({
  default: class {
    constructor(_canvas: unknown, config: Record<string, any>) {
      chartConfigs.push(config);
    }
    destroy() {}
  },
}));

beforeEach(() => {
  localStorage.clear();
  chartConfigs.length = 0;
});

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

it('offers a normalize toggle, off by default', async () => {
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
  expect(toggle.checked).toBe(false);
});

it('passes one dataset per selected metric to the chart', async () => {
  await renderWithApp(<ChartsView />, {
    seed: async (db) => {
      await addReading(db, {
        metric: 'Engine RPM',
        value: 750,
        timestamp: 1000,
        source: 'photo',
        screenTab: 1,
      });
      await addReading(db, {
        metric: 'Coolant Temp',
        value: 100,
        timestamp: 2000,
        source: 'photo',
        screenTab: 1,
      });
    },
  });

  await screen.findByRole('img', { name: /chart/i });
  // Coolant Temp is the default (first with data); add Engine RPM beside it.
  fireEvent.click(screen.getByRole('button', { name: 'Engine RPM' }));

  const chart = await screen.findByRole('img', { name: /Engine RPM.*Coolant Temp|Coolant Temp.*Engine RPM/i });
  expect(chart).toBeTruthy();

  const lastConfig = chartConfigs[chartConfigs.length - 1];
  const labels = lastConfig.data.datasets.map((d: any) => d.label);
  expect(labels).toHaveLength(2);
  expect(labels).toEqual(
    expect.arrayContaining([
      expect.stringContaining('Engine RPM'),
      expect.stringContaining('Coolant Temp'),
    ]),
  );
  // Timestamps differ per metric, yet every dataset must carry its points.
  for (const dataset of lastConfig.data.datasets) {
    expect(dataset.data.length).toBeGreaterThan(0);
    expect(dataset.data[0]).toMatchObject({ y: expect.any(Number) });
  }
});

it('restores the multi-metric selection after leaving and returning', async () => {
  const seed = async (db: DB) => {
    await addReading(db, {
      metric: 'Engine RPM',
      value: 750,
      timestamp: 1000,
      source: 'photo',
      screenTab: 1,
    });
    await addReading(db, {
      metric: 'Coolant Temp',
      value: 100,
      timestamp: 2000,
      source: 'photo',
      screenTab: 1,
    });
  };

  const first = await renderWithApp(<ChartsView />, { seed });
  await screen.findByRole('img', { name: /chart/i });
  // Coolant Temp is the default (first with data); add Engine RPM beside it.
  fireEvent.click(screen.getByRole('button', { name: 'Engine RPM' }));
  await screen.findByRole('img', { name: /Engine RPM.*Coolant Temp|Coolant Temp.*Engine RPM/i });
  first.unmount();

  await renderWithApp(<ChartsView />, { seed });
  expect(
    await screen.findByRole('img', { name: /Engine RPM.*Coolant Temp|Coolant Temp.*Engine RPM/i }),
  ).toBeTruthy();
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
