# On-Device Anomaly Detection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Flag likely OCR misreads inline and surface unusual engine readings using an on-device robust statistical baseline.

**Architecture:** A pure `web/src/lib/anomaly.ts` module computes median/MAD baselines and expanding-window anomaly scores. Scan cells use it for advisory warnings; save, Dashboard, Charts, and the in-app banner use it for engine anomalies. No new database store or reading schema field.

**Tech Stack:** Vite, React, TypeScript, IndexedDB (`idb`), Chart.js, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-10-anomaly-detection-design.md`

## Global Constraints

- App UI copy stays English.
- Detection runs fully on-device; no network, no LLM, no cloud.
- Never block a save or auto-correct a suspicious value.
- Minimum baseline is 6 readings per metric.
- Sensitivity thresholds: stable `low 5.0 / normal 3.5 / high 2.5`; volatile adds `+1.5`.
- Volatile metrics: `Boost Pressure`, `Manifold Pressure`, `Fuel Rail Pres`, `Engine RPM`, `Fuel Flow`, `Speed`, `Engine Load`, `Instant KPL`.
- Reuse `METRIC_RANGES` from `web/src/lib/metricRange.ts`; do not add a second range table.
- Keep the existing fixed 9/9/5 scan layout, inline editing, minus-only-on-Boost behavior, and Boost/Engine Load averaging.
- Follow TDD: failing test, run red, implement, run green, commit.

## Review Focus

- A reading exactly on a hard-range boundary must not warn.
- A metric with fewer than 6 readings must not produce a learned warning.
- A metric with MAD 0 must not divide by zero or flag its median.
- Editing a suspicious value back to normal must clear the warning immediately.
- A threshold alert and an anomaly on the same save must not hide the reading from Dashboard/Charts.

---

### Task 1: Anomaly math and assessments

**Files:**
- Create: `web/src/lib/anomaly.ts`
- Create: `web/src/lib/anomaly.test.ts`
- Modify: `web/src/lib/metricRange.ts:1-40`
- Modify: `web/src/types.ts:1-30`

**Interfaces:**
- Consumes: `Reading`, `AnomalySensitivity` from `../types`; `METRIC_RANGES`, `withinRange` from `./metricRange`.
- Produces:
  - `MIN_BASELINE_SAMPLES = 6`
  - `interface MetricBaseline { count: number; median: number; mad: number; p05: number; p95: number }`
  - `interface ValueAssessment { level: 'ok' | 'warn'; reason: string | null; z: number | null }`
  - `buildBaseline(values: number[]): MetricBaseline | null`
  - `robustZ(value: number, baseline: MetricBaseline): number`
  - `thresholdFor(metric: string, sensitivity: AnomalySensitivity): number`
  - `assessValue(metric: string, value: number, baseline: MetricBaseline | null, sensitivity: AnomalySensitivity): ValueAssessment`
  - `baselinesForReadings(readings: Reading[]): Map<string, MetricBaseline>`
  - `readingKey(reading: Pick<Reading, 'metric' | 'timestamp' | 'id'>): string`
  - `detectAnomalies(readings: Reading[], sensitivity: AnomalySensitivity): Map<string, ValueAssessment>`

- [ ] **Step 1: Add the shared types**

In `web/src/types.ts` add:

```ts
export type AnomalySensitivity = 'low' | 'normal' | 'high';
```

- [ ] **Step 2: Export the existing range table**

In `web/src/lib/metricRange.ts`, export `METRIC_RANGES` and rename the private `within` helper to an exported `withinRange` used by `correctValueForMetric`.

- [ ] **Step 3: Write failing tests for the baseline math**

Create `web/src/lib/anomaly.test.ts` with tests covering:

```ts
it('needs six readings before a baseline exists', () => {
  expect(buildBaseline([1, 2, 3, 4, 5])).toBeNull();
  expect(buildBaseline([1, 2, 3, 4, 5, 6])).not.toBeNull();
});

it('computes median, MAD, and percentiles', () => {
  const baseline = buildBaseline([10, 11, 12, 13, 14, 15])!;
  expect(baseline.count).toBe(6);
  expect(baseline.median).toBe(12.5);
  expect(baseline.mad).toBe(1.5);
});

it('flags a hard-range violation even without history', () => {
  const result = assessValue('Coolant Temp', 999, null, 'normal');
  expect(result.level).toBe('warn');
  expect(result.reason).toMatch(/possible range/);
});

it('does not warn at the hard-range boundary', () => {
  expect(assessValue('Coolant Temp', 150, null, 'normal').level).toBe('ok');
});
```

- [ ] **Step 4: Run the tests to verify they fail**

Run: `cd web && npx vitest run src/lib/anomaly.test.ts`
Expected: FAIL because `anomaly.ts` does not exist.

- [ ] **Step 5: Implement the baseline and assessment functions**

Implement the existing design math exactly: median, MAD, p05/p95, `MAD === 0` fallback scale `max(1, abs(median) * 0.05)`, hard-range check first, learned check only when a baseline exists, reason strings from the spec, and the sensitivity table.

`detectAnomalies` groups readings by metric, sorts each group by timestamp then id, and assesses each reading against a baseline built from the readings before it. It returns only warnings keyed by `readingKey`.

Add tests for: learned-range warning, normal value, MAD-zero median, volatile threshold, sensitivity change, and no look-ahead in `detectAnomalies`.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `cd web && npx vitest run src/lib/anomaly.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add web/src/lib/anomaly.ts web/src/lib/anomaly.test.ts web/src/lib/metricRange.ts web/src/types.ts
git commit -m "feat: add on-device anomaly baseline math"
```

---

### Task 2: Anomaly settings

**Files:**
- Modify: `web/src/types.ts:22-28`
- Modify: `web/src/db/settings.ts:1-30`
- Modify: `web/src/components/SettingsView.tsx`
- Modify: `web/src/components/SettingsView.test.tsx`

**Interfaces:**
- Consumes: `AnomalySensitivity` from Task 1.
- Produces: `AppSettings.anomalyDetection: boolean`, `AppSettings.anomalySensitivity: AnomalySensitivity`.

- [ ] **Step 1: Write the failing settings test**

Add to `SettingsView.test.tsx`:

```ts
it('saves anomaly detection preferences', async () => {
  await renderWithApp(<SettingsView />);
  const toggle = await screen.findByLabelText('Detect unusual readings');
  fireEvent.click(toggle);
  const sensitivity = await screen.findByLabelText('Sensitivity');
  fireEvent.change(sensitivity, { target: { value: 'high' } });
  // re-render or query the db to assert persistence
});
```

Prefer asserting through `getSettings(db)` from the render result.

- [ ] **Step 2: Run it to verify it fails**

Run: `cd web && npx vitest run src/components/SettingsView.test.tsx`
Expected: FAIL because the controls do not exist.

- [ ] **Step 3: Add settings fields and defaults**

Extend `AppSettings` with `anomalyDetection: boolean` and `anomalySensitivity: AnomalySensitivity`. Set defaults `true` and `'normal'` in `DEFAULT_SETTINGS`. Make `getSettings` merge `DEFAULT_SETTINGS` into an existing stored object so upgrades fill missing fields.

- [ ] **Step 4: Add the Settings section**

Render an **Anomaly detection** section with:

- checkbox `Detect unusual readings`, default checked
- select `Sensitivity` with `Low`, `Normal`, `High`
- helper text `Uses this device's own reading history. Nothing leaves the phone.`

Persist with `updateSettings`.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cd web && npx vitest run src/db/settings.test.ts src/components/SettingsView.test.tsx`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add web/src/types.ts web/src/db/settings.ts web/src/components/SettingsView.tsx web/src/components/SettingsView.test.tsx
git commit -m "feat: add anomaly detection settings"
```

---

### Task 3: Save-time anomaly and banner

**Files:**
- Modify: `web/src/lib/notifications.ts`
- Modify: `web/src/components/AlertBanner.tsx`
- Modify: `web/src/components/AlertBanner.test.tsx`
- Modify: `web/src/lib/saveReading.ts`
- Modify: `web/src/lib/saveReading.test.ts`
- Modify: `web/src/components/ScanView.tsx`
- Modify: `web/src/components/ManualEntry.tsx`

**Interfaces:**
- Consumes: `assessValue`, `buildBaseline`, `ValueAssessment` from Task 1; settings from Task 2.
- Produces:
  - `type InAppAlert = { kind: 'rule'; metric: string; value: number; rule: AlertRule } | { kind: 'anomaly'; metric: string; value: number; reason: string }`
  - `showAnomalyNotification(metric: string, value: number, reason: string): void`
  - `SaveResult = { firedAlerts: Array<{ rule: AlertRule; value: number }>; anomaly: ValueAssessment | null }`

- [ ] **Step 1: Write failing notification and save tests**

In `AlertBanner.test.tsx`, render the banner, call `showAnomalyNotification('Coolant Temp', 120, 'outside the usual range')`, and expect the text `/Unusual/` and a dismiss button.

In `saveReading.test.ts`, seed six `Coolant Temp` readings around 100, save `140`, and expect `anomaly?.level === 'warn'`. Add a cold-start case expecting `anomaly` to be `null`.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd web && npx vitest run src/components/AlertBanner.test.tsx src/lib/saveReading.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the notification union and banner**

`showAlertNotification` emits `{ kind: 'rule', ... }`. Add `showAnomalyNotification` emitting `{ kind: 'anomaly', ... }` with no OS notification. Render anomaly alerts as `Unusual: Metric = value (reason)`.

- [ ] **Step 4: Implement save-time assessment**

Before `addReading`, load the metric's prior readings and settings. Build the baseline from the prior values and call `assessValue`. Return the warning assessment as `anomaly`. Keep the threshold-rule logic unchanged.

- [ ] **Step 5: Wire callers**

In `ScanView` and `ManualEntry`, after `saveReadingWithAlerts`, call `showAnomalyNotification` when `anomaly?.level === 'warn'`, then fire the existing threshold alerts so rule banners take precedence.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `cd web && npx vitest run src/components/AlertBanner.test.tsx src/lib/saveReading.test.ts src/components/ScanView.test.tsx src/components/ManualEntry.test.tsx`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add web/src/lib/notifications.ts web/src/components/AlertBanner.tsx web/src/components/AlertBanner.test.tsx web/src/lib/saveReading.ts web/src/lib/saveReading.test.ts web/src/components/ScanView.tsx web/src/components/ManualEntry.tsx
git commit -m "feat: detect and announce unusual saved readings"
```

---

### Task 4: Inline OCR warnings

**Files:**
- Modify: `web/src/components/ScanView.tsx`
- Modify: `web/src/components/ScanView.test.tsx`
- Modify: `web/src/styles.css`

**Interfaces:**
- Consumes: `baselinesForReadings`, `assessValue` from Task 1; `settings` from `useApp`.
- Produces: no new exported API.

- [ ] **Step 1: Write failing ScanView tests**

Add tests that seed six `Coolant Temp` readings around 100, scan a photo returning `Coolant Temp = 140`, and expect `⚠ Check value` in that cell. Add a test that fires a draft change to `100` and expects the warning to disappear. Assert the Save button stays enabled.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd web && npx vitest run src/components/ScanView.test.tsx`
Expected: FAIL because no warning renders.

- [ ] **Step 3: Load history and compute baselines**

In `ScanView`, load `allReadings(db)` on mount and when `revision` changes. Build `baselinesForReadings` in a `useMemo`. Read `settings` from `useApp`.

- [ ] **Step 4: Assess each cell and render the warning**

For each cell, resolve the current numeric value the same way `cellValues` does (draft wins, then manual, then candidate; apply the Boost sign). When detection is enabled, call `assessValue`. If it warns, add `template-cell--suspect`, render `<div className="template-warning" title={reason} aria-label={...}>⚠ Check value</div>`, and keep the save path unchanged.

- [ ] **Step 5: Style the warning**

Add a `--warn` color token and styles for `.template-cell--suspect` and `.template-warning` in `web/src/styles.css`. Keep the cells readable on a narrow phone.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `cd web && npx vitest run src/components/ScanView.test.tsx`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add web/src/components/ScanView.tsx web/src/components/ScanView.test.tsx web/src/styles.css
git commit -m "feat: warn about suspicious scanned values inline"
```

---

### Task 5: Dashboard anomaly watch

**Files:**
- Create: `web/src/components/AnomalyCard.tsx`
- Modify: `web/src/components/Dashboard.tsx`
- Modify: `web/src/components/Dashboard.test.tsx`
- Modify: `web/src/styles.css`

**Interfaces:**
- Consumes: `detectAnomalies`, `readingKey`, `MIN_BASELINE_SAMPLES` from Task 1; `settings` from `useApp`.
- Produces: `<AnomalyCard readings={readings} />` component.

- [ ] **Step 1: Write failing Dashboard tests**

Seed six readings around 100 plus a latest `Coolant Temp = 140`. Expect the Anomaly watch card to show the metric and `/outside the usual range/`. Add a cold-start test expecting `Learning normal ranges…`, and a disabled test expecting no card.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd web && npx vitest run src/components/Dashboard.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement AnomalyCard**

Compute anomaly warnings with `detectAnomalies`. Count metrics ready with at least `MIN_BASELINE_SAMPLES` readings. Render the three states from the spec: learning, no unusual readings, or up to five newest anomalies. Return `null` when detection is disabled.

- [ ] **Step 4: Add badges to reading rows**

In `Dashboard`, mark a row with `<span className="badge warn">Unusual</span>` when its latest reading key is in the anomaly map.

- [ ] **Step 5: Style the card and badge**

Add `.anomaly-card`, `.anomaly-list`, and `.badge.warn` styles.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `cd web && npx vitest run src/components/Dashboard.test.tsx`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add web/src/components/AnomalyCard.tsx web/src/components/Dashboard.tsx web/src/components/Dashboard.test.tsx web/src/styles.css
git commit -m "feat: show anomaly watch on the dashboard"
```

---

### Task 6: Chart anomaly markers

**Files:**
- Modify: `web/src/lib/chart.ts`
- Modify: `web/src/lib/chart.test.ts`
- Modify: `web/src/components/ChartsView.tsx`
- Modify: `web/src/components/ChartsView.test.tsx`
- Modify: `web/src/styles.css`

**Interfaces:**
- Consumes: `detectAnomalies`, `readingKey`, `ValueAssessment` from Task 1.
- Produces:
  - `interface ChartPoint { x: string; y: number; anomaly: boolean; reason: string | null }`
  - `chartPoints(readings: Reading[], limit = 30, anomalies: Map<string, ValueAssessment> = new Map()): ChartPoint[]`

- [ ] **Step 1: Write failing chart tests**

Extend `chart.test.ts` to pass an anomaly map for a reading and expect `points[0].anomaly === true` and the reason on the point. In `ChartsView.test`, seed an anomaly and expect the caption `Red dots are unusual readings.`

- [ ] **Step 2: Run them to verify they fail**

Run: `cd web && npx vitest run src/lib/chart.test.ts src/components/ChartsView.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Extend chartPoints**

Look up each reading's key in the anomaly map and copy `anomaly`/`reason` onto the chart point. Keep the existing `limit` behavior.

- [ ] **Step 4: Style anomalous points and add the caption**

In `ChartsView`, compute the anomaly map with settings. Use per-point red color and a larger radius. Add a tooltip callback that appends the reason. Show the caption when at least one selected point is anomalous.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cd web && npx vitest run src/lib/chart.test.ts src/components/ChartsView.test.tsx`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add web/src/lib/chart.ts web/src/lib/chart.test.ts web/src/components/ChartsView.tsx web/src/components/ChartsView.test.tsx web/src/styles.css
git commit -m "feat: mark unusual readings on charts"
```

---

### Task 7: Full verification

- [ ] **Step 1: Typecheck and unit tests**

Run: `cd web && npx tsc --noEmit && npx vitest run`
Expected: no type errors; all tests pass.

- [ ] **Step 2: Production build**

Run: `cd web && npm run build`
Expected: build succeeds.

- [ ] **Step 3: End-to-end scan check**

Run the existing three-photo Playwright pipeline against the local dev server. Confirm the 9/9/5 values, inline editing, Boost minus sign, and Boost/Engine Load averaging are unchanged. Confirm a deliberately extreme saved value produces the anomaly card/banner.

- [ ] **Step 4: Commit any fixes**

```bash
git add -A
git commit -m "test: verify anomaly detection end to end"
```

Only commit if Step 3 required changes.
