import { act, fireEvent, render, screen } from '@testing-library/react';
import { AlertBanner } from './AlertBanner';
import { showAlertNotification, showAnomalyNotification } from '../lib/notifications';
import type { AlertRule } from '../types';

const rule: AlertRule = {
  metric: 'Coolant Temp',
  op: '>',
  threshold: 105,
  isEnabled: true,
  isAlerted: true,
};

it('shows an in-app banner when an alert fires and can be dismissed', async () => {
  render(<AlertBanner />);

  act(() => {
    showAlertNotification('Coolant Temp', 110, rule);
  });

  expect(await screen.findByText('Coolant Temp')).toBeTruthy();
  expect(await screen.findByText(/110\.0/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss alert' }));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('shows an anomaly banner with its reason', async () => {
  render(<AlertBanner />);

  act(() => {
    showAnomalyNotification('Coolant Temp', 120, 'outside the usual range (90–110)');
  });

  expect(await screen.findByText(/Unusual/)).toBeTruthy();
  expect(await screen.findByText(/outside the usual range/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss alert' }));
  expect(screen.queryByRole('alert')).toBeNull();
});