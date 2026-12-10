# ScanGauge 3 — On-Device Anomaly Detection Design

- **Date**: 2026-12-10
- **Status**: Draft for approval
- **Scope**: Web PWA (`web/`)

## Intent

Scanned readings can be wrong for two different reasons: OCR misread a digit, or
the car is actually behaving unusually. The user wants both caught, but never
wants the app to silently change or block a reading. Detection must work
offline, stay on the device, and explain why it flagged something.

This is deliberately a small statistical model, not a cloud LLM or a large
neural network. With a handful of readings per drive and no labelled faults,
robust statistics are more reliable, faster, and auditable than a deep model.
The same data can support a richer model later.

## Goals

- Warn inline when a scanned value looks implausible, while still allowing it to
  be saved.
- Learn each metric's normal range from the user's own confirmed readings.
- Surface unusual saved readings on the Dashboard and on Charts.
- Show an in-app banner when a newly saved reading is unusual.
- Let the user turn anomaly detection off or choose its sensitivity.
- Keep everything on-device (IndexedDB) and usable offline.

## Non-goals (v1)

- No automatic correction of suspicious values.
- No blocking of saves.
- No mechanical diagnosis ("your head gasket is failing"); only "this reading
  is unusual for this car".
- No cloud training, server calls, or LLM.
- No background monitoring; detection runs when a reading is saved or a screen
  is opened.
- No new IndexedDB store or schema version.

## Anti-goals

- Flagging normal driving conditions as faults.
- Sending readings or photos off the device.
- Making the user dismiss a warning before saving a value they trust.
- Presenting a guess as certainty.

## Decisions

| Area | Decision | Why |
|---|---|---|
| Model | Robust per-metric baseline: median + MAD, plus hard plausible ranges | Small data, no labels, explainable, cheap |
| Cold start | Hard ranges only until a metric has 6 readings | Avoid noisy baselines |
| OCR behavior | Inline warning; Save still allowed | User asked to warn but not block |
| Engine behavior | Recompute anomalies from stored readings; no extra flag column | Deterministic, no schema change |
| Sensitivity | `low` = 5.0, `normal` = 3.5, `high` = 2.5 robust z | User-tunable trade-off |
| Volatile metrics | Higher threshold (+1.5 z) and softer wording | RPM/Speed/Boost depend on driving |
| Banner | In-app banner; OS notification only for existing threshold rules | Avoid notification spam |
| Settings | `anomalyDetection` on/off and `anomalySensitivity` | User control |

These are the builder's calls; the user can override any of them.

## Definitions

- **Confirmed reading**: any `Reading` already stored in IndexedDB, from a photo
  or manual entry.
- **Baseline**: robust summary of a metric's confirmed readings: count, median,
  median absolute deviation (MAD), 5th and 95th percentiles.
- **Robust z**: `0.6745 * (value - median) / MAD`. Using MAD instead of standard
  deviation stops one bad reading from widening the normal range.
- **Suspect (OCR)**: a value outside the metric's hard plausible range, or far
  outside its learned baseline when enough history exists.
- **Unusual (engine)**: a saved value whose robust z exceeds the active
  threshold. The UI says "unusual", never "fault".

## Hard plausible ranges

Reuse the ranges already in `web/src/lib/metricRange.ts`, which exist for
decimal-point recovery. Export `METRIC_RANGES` and a `withinRange` helper so the
anomaly code and the OCR correction code share one table. Do not create a second
range table.

A value outside the hard range is always suspect, regardless of history.

## Baseline math

Given values `v[0..n-1]` for one metric:

1. If `n < 6`, return `null` (learning).
2. `median = median(v)`.
3. `deviations = v.map(x => Math.abs(x - median))`.
4. `mad = median(deviations)`.
5. `p05`/`p95` from the sorted values.
6. If `mad === 0`, use `fallbackScale = max(1, 0.05 * Math.abs(median))` as the
   denominator. If the value equals the median, z is 0; otherwise it is finite.
7. Return `{ count: n, median, mad, p05, p95 }`.

Robust z for a new value uses the same fallback scale when MAD is zero.

## Thresholds

`zThreshold(metric, sensitivity)`:

| Sensitivity | Stable metrics | Volatile metrics |
|---|---|---|
| low | 5.0 | 6.5 |
| normal | 3.5 | 5.0 |
| high | 2.5 | 4.0 |

Volatile metrics (context-dependent): `Boost Pressure`, `Manifold Pressure`,
`Fuel Rail Pres`, `Engine RPM`, `Fuel Flow`, `Speed`, `Engine Load`,
`Instant KPL`.

Stable metrics: everything else.

OCR warnings use the same threshold table. This keeps the user's sensitivity
choice consistent across both features.

## Feature 1 — OCR plausibility warning

Where: `web/src/components/ScanView.tsx`, in each fixed template cell.

Behavior:

1. On mount, load all readings and build a baseline per metric.
2. For each cell with a value (OCR or edited), call
   `assessValue(metric, value, baseline, sensitivity)`.
3. If the assessment is `warn`:
   - Add `template-cell--suspect` to the cell.
   - Show a small warning line under the value: `⚠ Check value`.
   - Put the full reason in the element's `title` and `aria-label`, e.g.
     `Outside the usual range for this car (90–110)`.
4. If the user edits the value into the normal range, the warning disappears.
5. Save remains enabled. The value is saved exactly as shown.
6. Empty cells never warn.

The warning is advisory only; no `Reading` field changes and no extra DB write.

Reason strings (English, matching the rest of the app):

- Hard range: `Outside the gauge's possible range (min–max)`.
- Learned range: `Outside the usual range for this car (p05–p95)`.

## Feature 2 — Engine anomaly detection

Where: a pure module `web/src/lib/anomaly.ts`, used by save, Dashboard, and
Charts.

### On save

Before inserting a reading, load that metric's prior readings. Compute the
baseline from them only (no look-ahead). If the new value exceeds the threshold,
return an assessment with `level: 'warn'` and a reason. The reading is still
saved. The previous readings become part of the baseline for future saves.

`saveReadingWithAlerts` returns `{ firedAlerts, anomaly }`. Callers
(`ScanView`, `ManualEntry`) show an in-app anomaly banner when `anomaly` is a
warning. Threshold alerts take precedence over anomaly banners; anomalies always
remain visible on the Dashboard and Charts.

### On Dashboard

Add an **Anomaly watch** card below the existing reading list:

- If detection is off: hidden.
- If no metric has 6 readings yet: `Learning normal ranges…` with the number of
  metrics ready, e.g. `3 of 21 metrics ready`.
- If ready and no unusual readings in the last 30 days:
  `No unusual readings.`
- If there are unusual readings: list up to 5, newest first:
  `Coolant Temp 120 °C — outside the usual range (85–105) · today`.
- Each existing reading row whose value is unusual gets a small `Unusual` badge.

Anomalies are recomputed from the full reading list whenever it changes, so a
point can stop being unusual as more history arrives. That is acceptable for a
"relative to your history" signal and avoids a schema change.

### On Charts

`chartPoints` accepts the anomaly set for the selected metric. Anomalous points:

- red (`--danger`) instead of the accent blue,
- larger point radius,
- tooltip text includes the reason.

A short caption under the chart: `Red dots are unusual readings.`

### Banner

Extend `web/src/lib/notifications.ts` to a discriminated union:

```ts
export type InAppAlert =
  | { kind: 'rule'; metric: string; value: number; rule: AlertRule }
  | { kind: 'anomaly'; metric: string; value: number; reason: string };
```

`showAlertNotification` keeps its signature and emits `kind: 'rule'`.
`showAnomalyNotification(metric, value, reason)` emits `kind: 'anomaly'`.
`AlertBanner` renders both, with copy such as
`Unusual: Coolant Temp = 120 (outside the usual range)`.

OS notifications stay rule-only in v1.

## Settings

Add to `AppSettings`:

```ts
anomalyDetection: boolean;            // default true
anomalySensitivity: 'low' | 'normal' | 'high'; // default 'normal'
```

`getSettings` must merge defaults into existing stored settings so upgrades do
not leave fields undefined.

Settings screen gains an **Anomaly detection** section:

- checkbox: `Detect unusual readings`
- select: `Sensitivity` with `Low`, `Normal`, `High`
- helper text: `Uses this device's own reading history. Nothing leaves the phone.`

## Data flow

```
ScanView
  ├─ load all readings → build baselines → inline OCR warnings
  └─ save each cell
        └─ saveReadingWithAlerts
              ├─ history = readings for metric before this save
              ├─ anomaly = assessValue(history)
              ├─ addReading
              └─ return { firedAlerts, anomaly }

Dashboard / Charts
  └─ all readings → detectAnomalies(expanding window) → badges / red points / card
```

## Edge cases

- **Averaged Boost/Engine Load**: anomaly detection runs on the single averaged
  value after averaging, not on the two source readings.
- **Edited cells**: OCR warning and engine detection both use the final edited
  value, because `cellValues` already resolves edits before save.
- **Cleared cells**: omitted from save and never assessed.
- **Manual entries**: same engine detection as photo readings.
- **Duplicate metrics across tabs**: the existing average rule still applies.
- **MAD zero**: use the fallback scale; never divide by zero.
- **Very old readings**: v1 uses all history; v2 may add a recency window.
- **Detection disabled**: no OCR warnings, no anomaly banners, no Dashboard card;
  Charts keep normal styling.
- **Threshold rule and anomaly on the same reading**: the rule banner wins; both
  are recorded on the Dashboard/Charts as appropriate.

## Test plan

Unit (`web/src/lib/anomaly.test.ts`):

- baseline returns null below 6 samples.
- median/MAD/p05/p95 for a known list.
- hard-range violation is suspect even with no history.
- value near the median is normal.
- high value beyond threshold is unusual.
- MAD-zero fallback works.
- volatile metrics use the wider threshold.
- sensitivity changes the threshold.
- expanding-window detection does not use the current reading.
- detection disabled returns no anomalies.

`saveReadingWithAlerts`:

- returns an anomaly for a clear outlier with enough history.
- returns none during cold start.
- still saves the reading and still fires threshold rules.

Components:

- `ScanView`: normal scan has no warning; an out-of-range value shows the
  warning; editing it into range removes it; Save still works.
- `Dashboard`: learning state, no-anomaly state, and a list of anomalies.
- `Charts`: anomalous point is marked.
- `AlertBanner`: renders both rule and anomaly alerts.
- `SettingsView`: toggle and sensitivity persist and reload.

Full verification: `npx tsc --noEmit`, `npx vitest run`, `npm run build`, then the
three-photo Playwright run to confirm no regression in scanning/saving.

## Risks / limitations

- A global baseline is blunt for driving-dependent metrics. Mitigated by the
  wider volatile threshold, soft wording, and the sensitivity setting. A
  context-aware model (conditioned on RPM/Engine Load) is the natural v2.
- Six readings is a small baseline; early alerts may be noisy. The UI labels
  them as unusual, not faults.
- Recomputing historical anomalies can change old points as data grows.
- OCR warning could be a false alarm for a genuinely extreme reading. It does not
  block the save.
- The app cannot distinguish a sensor fault from an OCR misread when both look
  extreme; the Dashboard shows the reason and source so the user can judge.

## What is left to the builder

- Warning icon/line layout and exact styling.
- Anomaly card layout and wording details.
- Chart.js point styling and tooltip callback details.
- Whether to exclude any additional metric from engine detection after testing
  against real data.
- v2 context-aware design (RPM/Engine Load conditioned baselines, or a
  multivariate model) once enough sessions exist.
