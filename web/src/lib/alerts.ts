import type { AlertRule, Reading } from '../types';

export function isAlerted(
  value: number,
  rule: Pick<AlertRule, 'op' | 'threshold'>,
): boolean {
  switch (rule.op) {
    case '>':
      return value > rule.threshold;
    case '<':
      return value < rule.threshold;
    case '>=':
      return value >= rule.threshold;
    case '<=':
      return value <= rule.threshold;
    default:
      return false;
  }
}

export interface AlertDecision {
  fired: boolean;
  nextIsAlerted: boolean;
}

/**
 * Edge-triggered evaluation. Fires only when a metric newly enters its alert
 * state; the caller persists `nextIsAlerted` on the rule.
 */
export function evaluateAlert(
  reading: Pick<Reading, 'metric' | 'value'>,
  rule: AlertRule,
  baseline: number | null,
): AlertDecision {
  if (!rule.isEnabled || baseline === null) {
    return { fired: false, nextIsAlerted: rule.isAlerted };
  }

  const now = isAlerted(reading.value, rule);

  if (now && !rule.isAlerted) {
    return { fired: true, nextIsAlerted: true };
  }
  if (!now && rule.isAlerted) {
    return { fired: false, nextIsAlerted: false };
  }
  return { fired: false, nextIsAlerted: rule.isAlerted };
}
