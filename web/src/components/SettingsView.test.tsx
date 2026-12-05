import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsView } from './SettingsView';
import { renderWithApp } from '../test/renderWithApp';
import { allRules } from '../db/alertRules';

vi.mock('../lib/pdf', () => ({ downloadReport: vi.fn() }));

it('adds an alert rule', async () => {
  const { db } = await renderWithApp(<SettingsView />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add rule' }));

  fireEvent.change(screen.getByLabelText('Rule metric'), { target: { value: 'Intake Temp' } });
  fireEvent.change(screen.getByLabelText('Rule operator'), { target: { value: '>' } });
  fireEvent.change(screen.getByLabelText('Rule threshold'), { target: { value: '60' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));

  await waitFor(async () => {
    const rules = await allRules(db);
    expect(rules.some((r) => r.metric === 'Intake Temp' && r.threshold === 60)).toBe(true);
  });
});

it('toggles a rule off', async () => {
  const { db } = await renderWithApp(<SettingsView />);
  const toggle = await screen.findByRole('checkbox', { name: /Coolant Temp alert enabled/i });
  fireEvent.click(toggle);
  await waitFor(async () => {
    const rule = (await allRules(db)).find((r) => r.metric === 'Coolant Temp')!;
    expect(rule.isEnabled).toBe(false);
  });
});
