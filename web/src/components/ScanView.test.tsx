import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ScanView } from './ScanView';
import { renderWithApp } from '../test/renderWithApp';
import { allReadings } from '../db/readings';
import { scanGaugeAnyTab, candidatesForTab } from '../lib/ocr';
import type { OcrCandidate } from '../types';

vi.mock('../lib/image', () => ({
  downscaleImage: vi.fn(async () => ({
    blob: new Blob(),
    width: 100,
    height: 100,
    previewUrl: 'blob:preview',
  })),
}));

vi.mock('../lib/ocr', () => ({
  scanGaugeAnyTab: vi.fn(),
  candidatesForTab: vi.fn(() => ({
    candidates: [],
    region: null,
  })),
}));

const candidate = (
  id: string,
  label: string,
  value: number,
  x = 0.4,
  y = 0.5,
): OcrCandidate => ({
  id,
  label,
  value,
  bbox: { x0: x - 0.03, y0: y - 0.02, x1: x + 0.03, y1: y + 0.02 },
  screenTab: 1,
});

function files(count: number): File[] {
  return Array.from({ length: count }, (_, i) => new File(['x'], `gauge${i + 1}.jpg`, { type: 'image/jpeg' }));
}

const changeFiles = (count: number) => {
  const input = screen.getByLabelText('Gauge photos');
  const f = files(count);
  fireEvent.change(input, { target: { files: f } });
}

it('reads three photos, detects each tab, and saves all readings', async () => {
  let call = 0;
  vi.mocked(scanGaugeAnyTab).mockImplementation(async (_input: unknown, _tabMetrics: unknown, _onProgress: unknown) => {
    const results = [
      { tab: 1 as const, candidates: [candidate('c1', 'Coolant Temp', 105)] },
      { tab: 2 as const, candidates: [candidate('c2', 'Fuel Level', 60)] },
      { tab: 3 as const, candidates: [candidate('c3', 'TFT', 40)] },
    ];
    const result = results[Math.min(call++, results.length - 1)];
    return {
      candidates: result.candidates,
      region: null,
      words: [],
      width: 100,
      height: 100,
      tab: result.tab,
    };
  });

  const { db } = await renderWithApp(<ScanView />);
  changeFiles(3);

  expect(await screen.findByText('105')).toBeTruthy();
  expect(await screen.findByText('60.0')).toBeTruthy();
  expect(await screen.findByText('40')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));

  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toHaveLength(3);
    expect(readings.map((r) => r.metric).sort()).toEqual(['Coolant Temp', 'Fuel Level', 'TFT']);
  });
});

it('asks which tab when detection fails, then saves with the chosen tab', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValueOnce({
    candidates: [candidate('c1', 'Coolant Temp', 105)],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: null,
  });
  vi.mocked(candidatesForTab).mockResolvedValueOnce({
    candidates: [candidate('c1', 'Coolant Temp', 105)],
    region: null,
  });

  const { db } = await renderWithApp(<ScanView />);
  changeFiles(1);

  expect(await screen.findByText('105')).toBeTruthy();
  const saveButton = screen.getByRole('button', { name: 'Save Readings' });
  expect(saveButton).toBeDisabled();

  fireEvent.click(screen.getAllByRole('button', { name: '1' })[0]);

  await waitFor(async () => {
    expect(screen.getByRole('button', { name: 'Save Readings' })).not.toBeDisabled();
  });

  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));

  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toHaveLength(1);
    expect(readings[0]).toMatchObject({ metric: 'Coolant Temp', value: 105, screenTab: 1 });
  });
});

it('blocks saving when two photos share a tab, then allows it after reassignment', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValue({
    candidates: [candidate('c1', 'Coolant Temp', 105)],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: 1,
  });
  vi.mocked(candidatesForTab).mockReturnValue({
    candidates: [candidate('c1', 'Coolant Temp', 105)],
    region: null,
  });

  await renderWithApp(<ScanView />);
  changeFiles(2);

  await waitFor(() => {
    expect(screen.getAllByText('105').length).toBe(2);
  });
  expect(screen.getByRole('button', { name: 'Save Readings' })).toBeDisabled();

  fireEvent.click(screen.getAllByRole('button', { name: '2' })[1]);

  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Save Readings' })).not.toBeDisabled();
  });
});

it('does not let a blank photo block the other readings', async () => {
  let call = 0;
  vi.mocked(scanGaugeAnyTab).mockImplementation(async () => {
    call += 1;
    if (call === 1) {
      return { candidates: [], region: null, words: [], width: 100, height: 100, tab: null };
    }
    return {
      candidates: [candidate('c2', 'Speed', 60)],
      region: null,
      words: [],
      width: 100,
      height: 100,
      tab: 2,
    };
  });

  await renderWithApp(<ScanView />);
  changeFiles(2);

  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Save Readings' })).not.toBeDisabled();
  });
  expect(screen.getByText('No values found in this photo')).toBeTruthy();
});

it('lays the readings out in gauge order and leaves missed values empty', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValueOnce({
    candidates: [
      candidate('a', 'Fuel Flow', 2.1, 0.8, 0.8),
      candidate('b', 'Coolant Temp', 105, 0.8, 0.2),
    ],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: 1,
  });

  await renderWithApp(<ScanView />);
  changeFiles(1);

  const grid = await screen.findByTestId('template-grid');
  const cells = within(grid).getAllByTestId('template-cell');
  expect(cells.map((cell) => cell.getAttribute('data-metric'))).toEqual([
    'Boost Pressure',
    'Manifold Pressure',
    'Coolant Temp',
    'Fuel Rail Pres',
    'Ambient Temp',
    'Barometric Pres',
    'Engine RPM',
    'Intake Temp',
    'Fuel Flow',
  ]);
  expect(within(cells[2]).getByText('105')).toBeTruthy();
  expect(within(cells[8]).getByText('2.10')).toBeTruthy();
  expect(within(cells[0]).getByText('—')).toBeTruthy();
});

it('lets the user type a value into a cell the scan could not read', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValueOnce({
    candidates: [candidate('a', 'Coolant Temp', 105, 0.8, 0.2)],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: 1,
  });

  const { db } = await renderWithApp(<ScanView />);
  changeFiles(1);

  const input = await screen.findByLabelText('Enter value for Fuel Flow');
  fireEvent.change(input, { target: { value: '3.7' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));

  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ metric: 'Coolant Temp', value: 105, screenTab: 1 }),
        expect.objectContaining({ metric: 'Fuel Flow', value: 3.7, screenTab: 1 }),
      ]),
    );
  });
});

it('shows the Engine Load number above its label on tab 3', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValueOnce({
    candidates: [candidate('a', 'Engine Load', 33, 0.5, 0.5)],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: 3,
  });

  await renderWithApp(<ScanView />);
  changeFiles(1);

  const grid = await screen.findByTestId('template-grid');
  const cell = Array.from(
    within(grid).getAllByTestId('template-cell'),
  ).find((item) => item.getAttribute('data-metric') === 'Engine Load');
  expect(cell?.firstElementChild?.className).toBe('template-value');
});

it('keeps the Engine Load label above its value on tab 2', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValueOnce({
    candidates: [candidate('a', 'Engine Load', 28, 0.5, 0.5)],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: 2,
  });

  await renderWithApp(<ScanView />);
  changeFiles(1);

  const grid = await screen.findByTestId('template-grid');
  const cell = Array.from(
    within(grid).getAllByTestId('template-cell'),
  ).find((item) => item.getAttribute('data-metric') === 'Engine Load');
  expect(cell?.firstElementChild?.className).toBe('template-name');
});

it('prints each reading with the precision the gauge shows', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValueOnce({
    candidates: [
      candidate('a', 'Battery Voltage', 14, 0.7, 0.5),
      candidate('b', 'Fuel Level', 65.1, 0.3, 0.5),
    ],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: 2,
  });

  await renderWithApp(<ScanView />);
  changeFiles(1);

  const grid = await screen.findByTestId('template-grid');
  expect(within(grid).getByText('14.0')).toBeTruthy();
  expect(within(grid).getByText('65.1')).toBeTruthy();
});

it('offers the template for manual entry when nothing could be read', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValueOnce({
    candidates: [],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: null,
  });
  vi.mocked(candidatesForTab).mockReturnValueOnce({ candidates: [], region: null });

  const { db } = await renderWithApp(<ScanView />);
  changeFiles(1);

  expect(await screen.findByText('No values found in this photo')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '2' }));

  const input = await screen.findByLabelText('Enter value for Fuel Level');
  fireEvent.change(input, { target: { value: '55' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));

  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toEqual([
      expect.objectContaining({ metric: 'Fuel Level', value: 55, screenTab: 2 }),
    ]);
  });
});

it('allows picking from the photo library instead of forcing the camera', async () => {
  await renderWithApp(<ScanView />);
  const input = screen.getByLabelText('Gauge photos');
  expect(input.getAttribute('multiple')).not.toBeNull();
  expect(input.getAttribute('capture')).toBeNull();
});
