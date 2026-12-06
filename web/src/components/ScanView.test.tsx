import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ScanView } from './ScanView';
import { renderWithApp } from '../test/renderWithApp';
import { allReadings } from '../db/readings';

vi.mock('../lib/image', () => ({
  downscaleImage: vi.fn(async () => ({
    blob: new Blob(),
    width: 100,
    height: 100,
    previewUrl: 'blob:preview',
  })),
}));

vi.mock('../lib/ocr', () => ({
  scanGauge: vi.fn(async () => ({
    candidates: [
      {
        id: 'c1',
        label: 'Coolant Temp',
        value: 105,
        bbox: { x0: 0.4, y0: 0.5, x1: 0.5, y1: 0.55 },
        screenTab: 1,
      },
    ],
    region: { x0: 0.3, y0: 0.3, x1: 0.7, y1: 0.7 },
  })),
}));

it('reads a photo, maps the value, and saves it', async () => {
  const { db } = await renderWithApp(<ScanView />);
  const file = new File(['x'], 'gauge.jpg', { type: 'image/jpeg' });

  fireEvent.change(screen.getByLabelText('Gauge photo'), { target: { files: [file] } });

  expect(await screen.findByText('105')).toBeTruthy();
  expect(screen.getByTestId('gauge-region')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));

  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toHaveLength(1);
    expect(readings[0]).toMatchObject({ metric: 'Coolant Temp', value: 105, screenTab: 1 });
  });
});

it('shows a fallback when nothing is detected', async () => {
  vi.mocked((await import('../lib/ocr')).scanGauge).mockResolvedValueOnce({
    candidates: [],
    region: null,
  });
  await renderWithApp(<ScanView />);
  const file = new File(['x'], 'blank.jpg', { type: 'image/jpeg' });

  fireEvent.change(screen.getByLabelText('Gauge photo'), { target: { files: [file] } });

  expect(await screen.findByText('No values found')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Enter manually' })).toBeTruthy();
  expect(screen.queryByTestId('gauge-region')).toBeNull();
});

it('allows picking from the photo library instead of forcing the camera', async () => {
  await renderWithApp(<ScanView />);
  const input = screen.getByLabelText('Gauge photo');

  expect(input.getAttribute('capture')).toBeNull();
});
