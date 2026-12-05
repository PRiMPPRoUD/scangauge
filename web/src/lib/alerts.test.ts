import { describe, expect, it } from 'vitest';
import { evaluateAlert, isAlerted } from './alerts';
import type { AlertRule } from '../types';

const rule = (
  op: AlertRule['op'],
  threshold: number,
  alerted = false,
): AlertRule => ({
  metric: 'Coolant Temp',
  op,
  threshold,
  isEnabled: true,
  isAlerted: alerted,
});

describe('isAlerted', () => {
  it('respects strict and inclusive boundaries', () => {
    expect(isAlerted(105, rule('>', 105))).toBe(false);
    expect(isAlerted(105, rule('>=', 105))).toBe(true);
    expect(isAlerted(104, rule('<', 105))).toBe(true);
    expect(isAlerted(105, rule('<=', 105))).toBe(true);
  });
});

describe('evaluateAlert', () => {
  it('fires once, stays silent, then re-arms', () => {
    const r = rule('>', 105);
    expect(evaluateAlert({ metric: 'Coolant Temp', value: 100 }, r, 99)).toEqual({
      fired: false,
      nextIsAlerted: false,
    });
    expect(evaluateAlert({ metric: 'Coolant Temp', value: 110 }, r, 100)).toEqual({
      fired: true,
      nextIsAlerted: true,
    });
    expect(
      evaluateAlert({ metric: 'Coolant Temp', value: 112 }, rule('>', 105, true), 110),
    ).toEqual({ fired: false, nextIsAlerted: true });
    expect(
      evaluateAlert({ metric: 'Coolant Temp', value: 100 }, rule('>', 105, true), 112),
    ).toEqual({ fired: false, nextIsAlerted: false });
  });

  it('does not fire without a baseline or when disabled', () => {
    expect(evaluateAlert({ metric: 'X', value: 9 }, rule('>', 1), null).fired).toBe(false);
    expect(
      evaluateAlert({ metric: 'X', value: 9 }, { ...rule('>', 1), isEnabled: false }, 0).fired,
    ).toBe(false);
  });
});
