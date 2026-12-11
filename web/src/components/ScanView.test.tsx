import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ScanView } from './ScanView';
import { renderWithApp } from '../test/renderWithApp';
import { addReading, allReadings } from '../db/readings';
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
};

const valueInput = (metric: string) =>
  screen.getByLabelText(`Value for ${metric}`) as HTMLInputElement;

const findValueInput = async (metric: string) =>
  (await screen.findByLabelText(`Value for ${metric}`)) as HTMLInputElement;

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

  expect((await findValueInput('Coolant Temp')).value).toBe('105');
  expect((await findValueInput('Fuel Level')).value).toBe('60.0');
  expect((await findValueInput('TFT')).value).toBe('40');

  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));

  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toHaveLength(3);
    expect(readings.map((r) => r.metric).sort()).toEqual(['Coolant Temp', 'Fuel Level', 'TFT']);
  });
});

it('saves one averaged reading when a metric appears on several tabs', async () => {
  const results = [
    { tab: 1 as const, candidates: [candidate('b1', 'Boost Pressure', -9.6, 0.2, 0.2)] },
    { tab: 2 as const, candidates: [candidate('e2', 'Engine Load', 28, 0.5, 0.2)] },
    {
      tab: 3 as const,
      candidates: [
        candidate('b3', 'Boost Pressure', -9.4, 0.2, 0.2),
        candidate('e3', 'Engine Load', 27, 0.5, 0.8),
      ],
    },
  ];
  let call = 0;
  vi.mocked(scanGaugeAnyTab).mockImplementation(async () => {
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

  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Save Readings' })).not.toBeDisabled();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));

  await waitFor(async () => {
    const readings = await allReadings(db);
    const boost = readings.filter((reading) => reading.metric === 'Boost Pressure');
    const load = readings.filter((reading) => reading.metric === 'Engine Load');
    expect(boost).toHaveLength(1);
    expect(boost[0]).toMatchObject({ value: -9.5, screenTab: 1 });
    expect(load).toHaveLength(1);
    expect(load[0]).toMatchObject({ value: 27.5, screenTab: 2 });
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
    const inputs = screen.getAllByLabelText('Value for Coolant Temp') as HTMLInputElement[];
    expect(inputs).toHaveLength(2);
    expect(inputs.every((input) => input.value === '105')).toBe(true);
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
  expect((within(cells[2]).getByLabelText('Value for Coolant Temp') as HTMLInputElement).value).toBe('105');
  expect((within(cells[8]).getByLabelText('Value for Fuel Flow') as HTMLInputElement).value).toBe('2.10');
  expect((within(cells[0]).getByLabelText('Value for Boost Pressure') as HTMLInputElement).value).toBe('');
});

it('keeps the fixed template slots and has no parameter dropdowns', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValueOnce({
    candidates: [candidate('a', 'Coolant Temp', 105, 0.8, 0.2)],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: 1,
  });

  await renderWithApp(<ScanView />);
  changeFiles(1);

  const grid = await screen.findByTestId('template-grid');
  expect(within(grid).getAllByTestId('template-cell')).toHaveLength(9);
  expect(within(grid).queryAllByRole('combobox')).toHaveLength(0);
});

it('lets the user correct a scanned value before saving', async () => {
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

  const input = await findValueInput('Coolant Temp');
  expect(input.value).toBe('105');
  fireEvent.change(input, { target: { value: '107' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));

  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toEqual([
      expect.objectContaining({ metric: 'Coolant Temp', value: 107, screenTab: 1 }),
    ]);
  });
});

it('skips a cell whose scanned value was cleared', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValueOnce({
    candidates: [
      candidate('a', 'Coolant Temp', 105, 0.8, 0.2),
      candidate('b', 'Fuel Flow', 1.29, 0.8, 0.8),
    ],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: 1,
  });

  const { db } = await renderWithApp(<ScanView />);
  changeFiles(1);

  const input = await findValueInput('Coolant Temp');
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));

  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toEqual([
      expect.objectContaining({ metric: 'Fuel Flow', value: 1.29, screenTab: 1 }),
    ]);
  });
});

it('starts editing with an empty field and restores the value when left blank', async () => {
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

  const input = await findValueInput('Coolant Temp');
  expect(input.value).toBe('105');

  fireEvent.focus(input);
  expect(valueInput('Coolant Temp').value).toBe('');

  fireEvent.blur(valueInput('Coolant Temp'));
  expect(valueInput('Coolant Temp').value).toBe('105');

  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));
  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toEqual([
      expect.objectContaining({ metric: 'Coolant Temp', value: 105, screenTab: 1 }),
    ]);
  });
});

it('saves an unedited Boost Pressure reading as negative even when OCR drops the minus', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValueOnce({
    candidates: [candidate('a', 'Boost Pressure', 9.6, 0.2, 0.2)],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: 1,
  });

  const { db } = await renderWithApp(<ScanView />);
  changeFiles(1);

  const input = await findValueInput('Boost Pressure');
  expect(input.value).toBe('9.6');

  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));
  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toEqual([
      expect.objectContaining({ metric: 'Boost Pressure', value: -9.6, screenTab: 1 }),
    ]);
  });
});

it('shows a fixed minus sign on Boost Pressure and saves the value as negative', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValueOnce({
    candidates: [candidate('a', 'Boost Pressure', -9.6, 0.2, 0.2)],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: 1,
  });

  const { db } = await renderWithApp(<ScanView />);
  changeFiles(1);

  const input = await findValueInput('Boost Pressure');
  expect(input.value).toBe('9.6');
  const cell = input.closest('.template-cell') as HTMLElement;
  expect(within(cell).getByText('−')).toBeTruthy();
  expect(screen.queryByLabelText('Toggle minus for Boost Pressure')).toBeNull();

  fireEvent.focus(input);
  expect(valueInput('Boost Pressure').value).toBe('');

  fireEvent.change(valueInput('Boost Pressure'), { target: { value: '-8.2' } });
  expect(valueInput('Boost Pressure').value).toBe('8.2');
  fireEvent.blur(valueInput('Boost Pressure'));
  expect(valueInput('Boost Pressure').value).toBe('8.2');

  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));
  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toEqual([
      expect.objectContaining({ metric: 'Boost Pressure', value: -8.2, screenTab: 1 }),
    ]);
  });
});

it('does not allow a minus sign on other metrics', async () => {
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

  const input = await findValueInput('Coolant Temp');
  const cell = input.closest('.template-cell') as HTMLElement;
  expect(within(cell).queryByText('−')).toBeNull();

  fireEvent.focus(input);
  fireEvent.change(valueInput('Coolant Temp'), { target: { value: '-5' } });
  expect(valueInput('Coolant Temp').value).toBe('5');

  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));
  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toEqual([
      expect.objectContaining({ metric: 'Coolant Temp', value: 5, screenTab: 1 }),
    ]);
  });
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

  const input = await findValueInput('Fuel Flow');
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

  await screen.findByTestId('template-grid');
  expect((await findValueInput('Battery Voltage')).value).toBe('14.0');
  expect((await findValueInput('Fuel Level')).value).toBe('65.1');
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

  const input = await findValueInput('Fuel Level');
  fireEvent.change(input, { target: { value: '55' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));

  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toEqual([
      expect.objectContaining({ metric: 'Fuel Level', value: 55, screenTab: 2 }),
    ]);
  });
});

it('warns about a suspicious scanned value and clears the warning when edited', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValueOnce({
    candidates: [candidate('a', 'Coolant Temp', 140, 0.8, 0.2)],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: 1,
  });

  await renderWithApp(<ScanView />, {
    seed: async (db) => {
      for (const [index, value] of [98, 99, 100, 101, 102, 100].entries()) {
        await addReading(db, {
          metric: 'Coolant Temp',
          value,
          timestamp: index + 1,
          source: 'photo',
          screenTab: 1,
        });
      }
    },
  });
  changeFiles(1);

  const input = await findValueInput('Coolant Temp');
  const cell = input.closest('.template-cell') as HTMLElement;
  expect(within(cell).getByText('⚠ Check value')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Save Readings' })).not.toBeDisabled();

  fireEvent.focus(input);
  fireEvent.change(valueInput('Coolant Temp'), { target: { value: '100' } });

  const editedCell = valueInput('Coolant Temp').closest('.template-cell') as HTMLElement;
  expect(within(editedCell).queryByText('⚠ Check value')).toBeNull();
});

it('does not warn about an ordinary scan', async () => {
  vi.mocked(scanGaugeAnyTab).mockResolvedValueOnce({
    candidates: [candidate('a', 'Coolant Temp', 105, 0.8, 0.2)],
    region: null,
    words: [],
    width: 100,
    height: 100,
    tab: 1,
  });

  await renderWithApp(<ScanView />);
  changeFiles(1);

  await findValueInput('Coolant Temp');
  expect(screen.queryByText('⚠ Check value')).toBeNull();
});

it('allows picking from the photo library instead of forcing the camera', async () => {
  await renderWithApp(<ScanView />);
  const input = screen.getByLabelText('Gauge photos');
  expect(input.getAttribute('multiple')).not.toBeNull();
  expect(input.getAttribute('capture')).toBeNull();
});
