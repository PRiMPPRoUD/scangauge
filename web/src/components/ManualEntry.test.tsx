import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ManualEntry } from './ManualEntry';
import { renderWithApp } from '../test/renderWithApp';
import { allReadings } from '../db/readings';

it('saves a manually entered value', async () => {
  const onClose = vi.fn();
  const { db } = await renderWithApp(<ManualEntry onClose={onClose} />);

  fireEvent.change(await screen.findByLabelText('Metric'), { target: { value: 'Engine RPM' } });
  fireEvent.change(screen.getByLabelText('Value'), { target: { value: '748' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toHaveLength(1);
    expect(readings[0]).toMatchObject({ metric: 'Engine RPM', value: 748, source: 'manual' });
  });
  expect(onClose).toHaveBeenCalled();
});

it('saves a manually entered Boost Pressure as negative', async () => {
  const onClose = vi.fn();
  const { db } = await renderWithApp(<ManualEntry onClose={onClose} />);

  fireEvent.change(await screen.findByLabelText('Metric'), {
    target: { value: 'Boost Pressure' },
  });
  fireEvent.change(screen.getByLabelText('Value'), { target: { value: '9.6' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toHaveLength(1);
    expect(readings[0]).toMatchObject({ metric: 'Boost Pressure', value: -9.6 });
  });
});

it('rejects a non-numeric value', async () => {
  await renderWithApp(<ManualEntry onClose={() => {}} />);
  fireEvent.change(await screen.findByLabelText('Value'), { target: { value: 'abc' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Enter a valid number')).toBeTruthy();
});
