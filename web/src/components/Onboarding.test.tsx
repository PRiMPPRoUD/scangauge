import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Onboarding } from './Onboarding';

it('walks three pages and calls onDone', () => {
  const onDone = vi.fn();
  render(<Onboarding onDone={onDone} />);

  expect(screen.getByText('Welcome to ScanGauge 3')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('Read any tab')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('Trends and alerts')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Get Started' }));

  expect(onDone).toHaveBeenCalledOnce();
});
