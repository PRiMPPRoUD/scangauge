import type { DB } from '../db/database';
import type { AlertRule, Reading } from '../types';
import { addReading, baselineValue } from '../db/readings';
import { allRules, saveRule } from '../db/alertRules';
import { evaluateAlert } from './alerts';

export interface SaveResult {
  firedAlerts: Array<{ rule: AlertRule; value: number }>;
}

/**
 * Store a reading, evaluate the metric's alert rules against the previous
 * baseline, persist any edge-trigger state change, and report what fired.
 */
export async function saveReadingWithAlerts(
  db: DB,
  reading: Reading,
): Promise<SaveResult> {
  const baseline = await baselineValue(db, reading.metric);
  await addReading(db, reading);

  const rules = (await allRules(db)).filter((rule) => rule.metric === reading.metric);
  const firedAlerts: SaveResult['firedAlerts'] = [];

  for (const rule of rules) {
    const { fired, nextIsAlerted } = evaluateAlert(reading, rule, baseline);
    if (nextIsAlerted !== rule.isAlerted) {
      await saveRule(db, { ...rule, isAlerted: nextIsAlerted });
    }
    if (fired) {
      firedAlerts.push({ rule, value: reading.value });
    }
  }

  return { firedAlerts };
}
