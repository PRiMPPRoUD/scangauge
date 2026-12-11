import type { DB } from '../db/database';
import type { AlertRule, Reading } from '../types';
import { addReading, baselineValue, readingsForMetric } from '../db/readings';
import { allRules, saveRule } from '../db/alertRules';
import { getSettings } from '../db/settings';
import { evaluateAlert } from './alerts';
import { assessValue, buildBaseline, type ValueAssessment } from './anomaly';

/** Boost Pressure is stored as a negative magnitude (the gauge's fixed minus). */
const SIGNED_METRIC = 'Boost Pressure';

export interface SaveResult {
  firedAlerts: Array<{ rule: AlertRule; value: number }>;
  anomaly: ValueAssessment | null;
}

/**
 * Store a reading, evaluate the metric's alert rules against the previous
 * baseline, persist any edge-trigger state change, and report what fired.
 *
 * The anomaly check only looks at earlier readings, so a point is never judged
 * against itself. It is advisory: the reading is always saved.
 */
export async function saveReadingWithAlerts(
  db: DB,
  input: Reading,
): Promise<SaveResult> {
  const reading: Reading =
    input.metric === SIGNED_METRIC
      ? { ...input, value: -Math.abs(input.value) }
      : input;

  const [baseline, priorReadings, settings] = await Promise.all([
    baselineValue(db, reading.metric),
    readingsForMetric(db, reading.metric),
    getSettings(db),
  ]);

  let anomaly: ValueAssessment | null = null;
  if (settings.anomalyDetection) {
    const assessment = assessValue(
      reading.metric,
      reading.value,
      buildBaseline(priorReadings.map((prior) => prior.value)),
      settings.anomalySensitivity,
    );
    if (assessment.level === 'warn') anomaly = assessment;
  }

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

  return { firedAlerts, anomaly };
}
