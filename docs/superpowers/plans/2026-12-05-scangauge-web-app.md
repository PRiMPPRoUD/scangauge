# ScanGauge 3 Web App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a mobile-first, offline-capable PWA that photographs a ScanGauge 3 screen, extracts values with client-side OCR, stores them on-device, charts trends, alerts on thresholds, and exports a PDF.

**Architecture:** A static Vite + React + TypeScript app. All state lives in IndexedDB via `idb`; OCR runs in the browser with Tesseract.js; there is no backend. `vite-plugin-pwa` precaches the app shell so it works offline after first load. GitHub Actions deploys `web/dist` to GitHub Pages.

**Tech Stack:** React 18, TypeScript, Vite 5, Vitest, Testing Library, fake-indexeddb, idb, Tesseract.js, Chart.js, jsPDF + jspdf-autotable, vite-plugin-pwa.

**Spec:** `docs/superpowers/specs/2026-12-05-scangauge-web-design.md`

## Global Constraints

- App root is `web/`; all commands run from `web/` unless stated otherwise.
- Node 22, npm 9. TypeScript `strict: true`.
- Mobile-first; target iOS 17+ Safari and modern Chrome/Android.
- Dark theme only; all UI copy in English.
- No backend, no cloud sync, no analytics; photos never leave the device.
- All persistence in IndexedDB. No `localStorage` for readings.
- No home-screen widget and no share-sheet extension (web limitations).
- OCR language is English (`eng`).
- Free hosting on GitHub Pages; `base` is `VITE_BASE` or `/`.
- TDD: write the failing test, watch it fail, implement, watch it pass, commit.
- Tests use Vitest + jsdom; DB tests rely on `fake-indexeddb/auto` in `src/test/setup.ts`.

## Review Focus

1. **Label is below or beside the number** (different screen layout): `nearestLabel` must return `null` rather than a wrong label, and the scan UI must still let the user map the value manually. Test in Task 3.
2. **Glare / low-contrast / rotated photo** yields zero candidates: the scan UI must show "No values found" and offer manual entry, never crash. Test in Task 11.
3. **Bottom tab numbers and garbage tokens** (`1`, `2`, `3`, `O2`, `1,234`): the bottom strip must be skipped, commas parsed, and no phantom readings saved. Test in Task 3.
4. **Threshold boundary**: `>` must not fire at exactly the threshold; `>=` must. Test in Task 6.
5. **Huge photo or non-image file**: downscaling must cap the long edge, and a non-image must surface an error message instead of hanging. Test in Tasks 10 and 11.

---

### Task 1: Scaffold the Vite + React + TypeScript app

**Files:**
- Create: `web/package.json`, `web/vite.config.ts`, `web/tsconfig.json`, `web/index.html`
- Create: `web/src/main.tsx`, `web/src/App.tsx`, `web/src/styles.css`, `web/src/test/setup.ts`, `web/src/App.test.tsx`
- Create: `.gitignore` entries for `web/node_modules`, `web/dist`

**Interfaces:**
- Produces: `App` default export (placeholder), `npm test`, `npm run build`.

- [ ] **Step 1: Write the failing smoke test**

`web/src/App.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('App', () => {
  it('renders the app name', () => {
    render(<App />);
    expect(screen.getByText('ScanGauge 3')).toBeTruthy();
  });
});
```

- [ ] **Step 2: Create the package and config**

`web/package.json` scripts: `dev` = `vite`, `build` = `tsc --noEmit && vite build`, `preview` = `vite preview`, `test` = `vitest run`, `test:watch` = `vitest`.

Dependencies: `react`, `react-dom`, `idb`, `chart.js`, `jspdf`, `jspdf-autotable`, `tesseract.js`.
Dev dependencies: `@vitejs/plugin-react`, `vite`, `typescript`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `fake-indexeddb`, `vite-plugin-pwa`.

`web/vite.config.ts`:

```ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true,
  },
});
```

`web/src/test/setup.ts`:

```ts
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
```

`web/tsconfig.json` includes `src`, `jsx: react-jsx`, `moduleResolution: Bundler`, `strict: true`, `noEmit: true`, `types: ["vitest/globals"]`.

- [ ] **Step 3: Run the test to verify it fails**

Run: `npm install && npm test`
Expected: FAIL because `src/App.tsx` does not exist.

- [ ] **Step 4: Add the minimal app**

`web/src/App.tsx`:

```tsx
export default function App() {
  return <h1>ScanGauge 3</h1>;
}
```

`web/src/main.tsx` mounts `App` into `#root` and imports `./styles.css`. `web/index.html` has `<div id="root"></div>` and `<script type="module" src="/src/main.tsx"></script>`.

- [ ] **Step 5: Run the test and build**

Run: `npm test && npm run build`
Expected: PASS, and `web/dist/` is produced.

- [ ] **Step 6: Initialize git and commit**

```bash
cd /home/primp/project
git init
git add web .gitignore
git commit -m "chore: scaffold ScanGauge web app"
```

---

### Task 2: Domain types and number parsing

**Files:**
- Create: `web/src/types.ts`
- Create: `web/src/lib/parse.ts`
- Test: `web/src/lib/parse.test.ts`

**Interfaces:**
- Produces: types `Box`, `Reading`, `MetricDef`, `AlertRule`, `AppSettings`, `OcrWord`, `OcrCandidate`, `ScreenTab`, `ReadingSource`, `AlertOp`; function `parseNumber(text: string): number | null`.

- [ ] **Step 1: Write the failing test**

`web/src/lib/parse.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { parseNumber } from './parse';

describe('parseNumber', () => {
  it('parses integers and decimals', () => {
    expect(parseNumber('105')).toBe(105);
    expect(parseNumber('-9.4')).toBe(-9.4);
    expect(parseNumber('14.50')).toBe(14.5);
    expect(parseNumber('RPM 748')).toBe(748);
    expect(parseNumber('1,234')).toBe(1234);
  });

  it('rejects text without numbers', () => {
    expect(parseNumber('Coolant Temp')).toBeNull();
    expect(parseNumber('ScanGauge III')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- parse.test.ts`
Expected: FAIL, `parseNumber` is not exported.

- [ ] **Step 3: Implement types and `parseNumber`**

`web/src/types.ts` defines:

```ts
export type ScreenTab = 1 | 2 | 3;
export type ReadingSource = 'photo' | 'manual';
export type AlertOp = '>' | '<' | '>=' | '<=';

export interface Box { x0: number; y0: number; x1: number; y1: number }

export interface Reading {
  id?: number;
  metric: string;
  value: number;
  timestamp: number;
  source: ReadingSource;
  screenTab: ScreenTab;
  notes?: string;
}

export interface MetricDef { id?: number; name: string; unit: string; order: number }
export interface AlertRule {
  id?: number;
  metric: string;
  op: AlertOp;
  threshold: number;
  isEnabled: boolean;
  isAlerted: boolean;
}
export interface AppSettings { id: 'app'; onboardingDone: boolean; theme: 'dark' }
export interface OcrWord { text: string; box: Box }
export interface OcrCandidate {
  id: string;
  label: string;
  value: number;
  bbox: Box;
  screenTab: ScreenTab;
}
```

`parseNumber` strips everything except digits, `.`, and `-`, then returns `Number.isFinite(Number(cleaned)) ? Number(cleaned) : null` (empty string returns `null`).

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- parse.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/types.ts web/src/lib/parse.ts web/src/lib/parse.test.ts
git commit -m "feat: add domain types and number parsing"
```

---

### Task 3: Label matching, OCR candidates, and metric auto-mapping

**Files:**
- Modify: `web/src/lib/parse.ts`
- Test: `web/src/lib/parse.test.ts`

**Interfaces:**
- Consumes: `Box`, `OcrWord`, `OcrCandidate`, `ScreenTab`, `parseNumber`.
- Produces: `nearestLabel(valueBox: Box, items: OcrWord[]): string | null`, `wordsToCandidates(words: OcrWord[], screenTab: ScreenTab): OcrCandidate[]`, `bestMatchingMetric(label: string, metricNames: string[]): string`, `normalizeBox(box: Box, width: number, height: number): Box`.

- [ ] **Step 1: Write the failing tests**

Append to `web/src/lib/parse.test.ts`:

```ts
import { bestMatchingMetric, nearestLabel, wordsToCandidates, normalizeBox } from './parse';

const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });

describe('nearestLabel', () => {
  it('picks the nearest label above the value', () => {
    const value = box(0.40, 0.50, 0.50, 0.55);
    const items = [
      { text: 'Coolant Temp', box: box(0.38, 0.42, 0.54, 0.46) },
      { text: 'Intake Temp', box: box(0.38, 0.20, 0.54, 0.24) },
    ];
    expect(nearestLabel(value, items)).toBe('Coolant Temp');
  });

  it('returns null when the label is below the value (layout fallback)', () => {
    const value = box(0.40, 0.50, 0.50, 0.55);
    const items = [{ text: 'Coolant Temp', box: box(0.38, 0.60, 0.54, 0.64) }];
    expect(nearestLabel(value, items)).toBeNull();
  });

  it('skips numeric labels', () => {
    const value = box(0.40, 0.50, 0.50, 0.55);
    const items = [
      { text: '123', box: box(0.40, 0.44, 0.50, 0.48) },
      { text: 'Engine RPM', box: box(0.38, 0.30, 0.54, 0.34) },
    ];
    expect(nearestLabel(value, items)).toBe('Engine RPM');
  });

  it('requires horizontal overlap', () => {
    const value = box(0.10, 0.50, 0.20, 0.55);
    const items = [{ text: 'Far Right', box: box(0.80, 0.42, 0.96, 0.46) }];
    expect(nearestLabel(value, items)).toBeNull();
  });
});

describe('wordsToCandidates', () => {
  it('builds candidates and skips the bottom tab strip', () => {
    const words = [
      { text: 'Coolant Temp', box: box(0.38, 0.42, 0.54, 0.46) },
      { text: '105', box: box(0.40, 0.50, 0.50, 0.55) },
      { text: '1', box: box(0.10, 0.93, 0.12, 0.97) },
      { text: '2', box: box(0.50, 0.93, 0.52, 0.97) },
    ];
    const out = wordsToCandidates(words, 1);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ label: 'Coolant Temp', value: 105, screenTab: 1 });
  });

  it('returns an empty list for a blank photo', () => {
    expect(wordsToCandidates([], 2)).toEqual([]);
  });
});

describe('bestMatchingMetric', () => {
  const names = ['Engine RPM', 'Coolant Temp', 'Fuel Rail Pres'];
  it('matches exact and partial labels', () => {
    expect(bestMatchingMetric('Coolant Temp', names)).toBe('Coolant Temp');
    expect(bestMatchingMetric('RPM', names)).toBe('Engine RPM');
    expect(bestMatchingMetric('', names)).toBe('');
    expect(bestMatchingMetric('Unknown', names)).toBe('');
  });
});

describe('normalizeBox', () => {
  it('divides pixel coordinates by image size', () => {
    expect(normalizeBox(box(10, 20, 110, 60), 200, 100)).toEqual({
      x0: 0.05, y0: 0.2, x1: 0.55, y1: 0.6,
    });
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- parse.test.ts`
Expected: FAIL, the new functions are not exported.

- [ ] **Step 3: Implement the functions**

Rules, using pixel coordinates (origin top-left, y grows downward):
- `nearestLabel`: keep items whose `parseNumber(text) === null`; require `item.box.y1 <= valueBox.y0 + 0.02` (above) and horizontal overlap `item.box.x1 > valueBox.x0 && item.box.x0 < valueBox.x1`; choose the smallest `Math.abs(item.box.y1 - valueBox.y0)`; trim the text.
- `wordsToCandidates`: for each word, skip if `parseNumber` is null; skip if `word.box.y0 >= 0.88` (bottom tab strip); set `label = nearestLabel(word.box, words) ?? ''`; `id = crypto.randomUUID()`; sort top-to-bottom (`bbox.y0` ascending), then left-to-right (`bbox.x0` ascending).
- `bestMatchingMetric`: lowercase and trim; exact match first, then the first metric where `m.includes(label) || label.includes(m)`; else `''`.
- `normalizeBox`: divide each coordinate by width/height.

- [ ] **Step 4: Run tests**

Run: `npm test -- parse.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/lib/parse.ts web/src/lib/parse.test.ts
git commit -m "feat: match OCR numbers to labels and metrics"
```

---

### Task 4: IndexedDB schema and readings store

**Files:**
- Create: `web/src/db/database.ts`, `web/src/db/readings.ts`, `web/src/lib/readings.ts`
- Test: `web/src/db/readings.test.ts`

**Interfaces:**
- Consumes: `Reading` types.
- Produces: `DB` type, `openDatabase(name?: string): Promise<DB>`, `addReading`, `allReadings`, `readingsForMetric`, `baselineValue`, `latestPerMetric`, `deleteAllReadings`; pure `latestPerMetricFromList(readings: Reading[]): Record<string, Reading>`.

- [ ] **Step 1: Write the failing test**

`web/src/db/readings.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from './database';
import {
  addReading, allReadings, baselineValue, deleteAllReadings,
  latestPerMetric, readingsForMetric,
} from './readings';
import type { Reading } from '../types';

const reading = (metric: string, value: number, timestamp: number): Reading => ({
  metric, value, timestamp, source: 'manual', screenTab: 1,
});

let db: DB;
beforeEach(async () => {
  db = await openDatabase(`test-${crypto.randomUUID()}`);
});

describe('readings store', () => {
  it('returns all readings newest first', async () => {
    await addReading(db, reading('A', 1, 1000));
    await addReading(db, reading('A', 2, 2000));
    await addReading(db, reading('B', 9, 1500));

    const all = await allReadings(db);
    expect(all.map((r) => r.value)).toEqual([2, 9, 1]);
  });

  it('filters by metric and computes the baseline', async () => {
    await addReading(db, reading('A', 1, 1000));
    await addReading(db, reading('A', 2, 2000));
    await addReading(db, reading('B', 9, 1500));

    expect((await readingsForMetric(db, 'A')).map((r) => r.value)).toEqual([2, 1]);
    expect(await baselineValue(db, 'A')).toBe(2);
    expect(await baselineValue(db, 'C')).toBeNull();
  });

  it('returns the latest reading per metric', async () => {
    await addReading(db, reading('A', 1, 1000));
    await addReading(db, reading('A', 2, 2000));
    await addReading(db, reading('B', 9, 1500));

    const latest = await latestPerMetric(db);
    expect(latest.A.value).toBe(2);
    expect(latest.B.value).toBe(9);
  });

  it('deletes everything', async () => {
    await addReading(db, reading('A', 1, 1000));
    await deleteAllReadings(db);
    expect(await allReadings(db)).toEqual([]);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- readings.test.ts`
Expected: FAIL, modules missing.

- [ ] **Step 3: Implement the schema and store**

`database.ts` defines `ScanGaugeDB extends DBSchema` with stores `readings` (key `id` autoIncrement; indexes `by-metric` on `metric`, `by-timestamp` on `timestamp`), `metricDefs` (key `id` autoIncrement; index `by-order` on `order`), `alertRules` (key `id` autoIncrement), `settings` (key `id`). `openDatabase` calls `openDB(name, 1, { upgrade })` and creates the stores/indexes.

`lib/readings.ts` exports `latestPerMetricFromList` (iterate a newest-first list, keep the first per metric).

`db/readings.ts` implements the six functions using `idb`; sort descending by `timestamp`.

- [ ] **Step 4: Run tests**

Run: `npm test -- readings.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/db/database.ts web/src/db/readings.ts web/src/lib/readings.ts web/src/db/readings.test.ts
git commit -m "feat: add IndexedDB readings store"
```

---

### Task 5: Metric definitions and app settings

**Files:**
- Create: `web/src/db/metrics.ts`, `web/src/db/settings.ts`
- Test: `web/src/db/metrics.test.ts`, `web/src/db/settings.test.ts`

**Interfaces:**
- Consumes: `DB`, `MetricDef`, `AppSettings`.
- Produces: `DEFAULT_METRICS: MetricDef[]`, `seedIfNeeded(db)`, `allMetrics(db)`, `getSettings(db)`, `updateSettings(db, patch)`.

- [ ] **Step 1: Write the failing tests**

`metrics.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from './database';
import { allMetrics, DEFAULT_METRICS, seedIfNeeded } from './metrics';

let db: DB;
beforeEach(async () => { db = await openDatabase(`test-${crypto.randomUUID()}`); });

it('seeds nine metrics exactly once', async () => {
  await seedIfNeeded(db);
  await seedIfNeeded(db);
  const metrics = await allMetrics(db);
  expect(metrics).toHaveLength(9);
  expect(metrics.map((m) => m.name)).toContain('Engine RPM');
});

it('seeds the three sample alert rules', async () => {
  await seedIfNeeded(db);
  const rules = await db.getAll('alertRules');
  expect(rules.map((r) => `${r.metric}${r.op}${r.threshold}`)).toEqual([
    'Coolant Temp>105', 'Boost Pressure>20', 'Engine RPM>6500',
  ]);
});

it('exposes the default metric list with units', () => {
  expect(DEFAULT_METRICS.find((m) => m.name === 'Coolant Temp')?.unit).toBe('°C');
  expect(DEFAULT_METRICS.find((m) => m.name === 'Fuel Flow')?.unit).toBe('L/h');
});
```

`settings.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from './database';
import { getSettings, updateSettings } from './settings';

let db: DB;
beforeEach(async () => { db = await openDatabase(`test-${crypto.randomUUID()}`); });

it('defaults onboarding to false and persists updates', async () => {
  expect((await getSettings(db)).onboardingDone).toBe(false);
  await updateSettings(db, { onboardingDone: true });
  expect((await getSettings(db)).onboardingDone).toBe(true);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- metrics.test.ts settings.test.ts`
Expected: FAIL, modules missing.

- [ ] **Step 3: Implement**

`DEFAULT_METRICS` (order 0–8, units from the iOS seed):
Engine RPM (RPM), Coolant Temp (°C), Boost Pressure (psi), Manifold Pressure (psi),
Fuel Rail Pres (psi), Ambient Temp (°C), Barometric Pres (psi), Intake Temp (°C), Fuel Flow (L/h).

`seedIfNeeded`: if `db.count('metricDefs') > 0` return; otherwise insert the 9 metrics and rules `Coolant Temp > 105`, `Boost Pressure > 20`, `Engine RPM > 6500` with `isEnabled: true, isAlerted: false`.

`allMetrics`: `db.getAllFromIndex('metricDefs', 'by-order')`.
`getSettings`: read `settings` key `'app'`; if missing, write and return `{ id: 'app', onboardingDone: false, theme: 'dark' }`.
`updateSettings`: merge the patch over the current settings, write, return.

- [ ] **Step 4: Run tests**

Run: `npm test -- metrics.test.ts settings.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/db/metrics.ts web/src/db/settings.ts web/src/db/metrics.test.ts web/src/db/settings.test.ts
git commit -m "feat: seed metrics, alert rules, and settings"
```

---

### Task 6: Edge-triggered alerts, saving with alerts, notifications

**Files:**
- Create: `web/src/lib/alerts.ts`, `web/src/db/alertRules.ts`, `web/src/lib/saveReading.ts`, `web/src/lib/notifications.ts`
- Test: `web/src/lib/alerts.test.ts`, `web/src/lib/saveReading.test.ts`

**Interfaces:**
- Consumes: `AlertRule`, `Reading`, `DB`, `addReading`, `baselineValue`.
- Produces: `isAlerted(value, rule)`, `evaluateAlert(reading, rule, baseline): { fired: boolean; nextIsAlerted: boolean }`, `allRules`, `saveRule`, `deleteRule`, `saveReadingWithAlerts(db, reading): Promise<{ firedAlerts: Array<{ rule: AlertRule; value: number }> }>`, `requestNotificationPermission()`, `showAlertNotification(metric, value, rule)`.

- [ ] **Step 1: Write the failing tests**

`alerts.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { evaluateAlert, isAlerted } from './alerts';
import type { AlertRule } from '../types';

const rule = (op: AlertRule['op'], threshold: number, isAlerted = false): AlertRule => ({
  metric: 'Coolant Temp', op, threshold, isEnabled: true, isAlerted,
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
    expect(evaluateAlert({ metric: 'Coolant Temp', value: 100 }, r, 99))
      .toEqual({ fired: false, nextIsAlerted: false });
    expect(evaluateAlert({ metric: 'Coolant Temp', value: 110 }, r, 100))
      .toEqual({ fired: true, nextIsAlerted: true });
    expect(evaluateAlert({ metric: 'Coolant Temp', value: 112 }, rule('>', 105, true), 110))
      .toEqual({ fired: false, nextIsAlerted: true });
    expect(evaluateAlert({ metric: 'Coolant Temp', value: 100 }, rule('>', 105, true), 112))
      .toEqual({ fired: false, nextIsAlerted: false });
  });

  it('does not fire without a baseline or when disabled', () => {
    expect(evaluateAlert({ metric: 'X', value: 9 }, rule('>', 1), null).fired).toBe(false);
    expect(evaluateAlert({ metric: 'X', value: 9 }, { ...rule('>', 1), isEnabled: false }, 0).fired).toBe(false);
  });
});
```

`saveReading.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from '../db/database';
import { seedIfNeeded } from '../db/metrics';
import { allRules } from '../db/alertRules';
import { saveReadingWithAlerts } from './saveReading';
import type { Reading } from '../types';

let db: DB;
beforeEach(async () => {
  db = await openDatabase(`test-${crypto.randomUUID()}`);
  await seedIfNeeded(db);
});

const reading = (value: number): Reading => ({
  metric: 'Coolant Temp', value, timestamp: Date.now(), source: 'manual', screenTab: 1,
});

it('fires once, persists state, and re-arms after returning to normal', async () => {
  expect((await saveReadingWithAlerts(db, reading(100))).firedAlerts).toHaveLength(0);
  expect((await saveReadingWithAlerts(db, reading(110))).firedAlerts).toHaveLength(1);
  expect((await saveReadingWithAlerts(db, reading(112))).firedAlerts).toHaveLength(0);
  expect((await saveReadingWithAlerts(db, reading(100))).firedAlerts).toHaveLength(0);
  expect((await saveReadingWithAlerts(db, reading(111))).firedAlerts).toHaveLength(1);

  const rule = (await allRules(db)).find((r) => r.metric === 'Coolant Temp')!;
  expect(rule.isAlerted).toBe(true);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- alerts.test.ts saveReading.test.ts`
Expected: FAIL, modules missing.

- [ ] **Step 3: Implement**

- `isAlerted`: switch on `rule.op` (`>`, `<`, `>=`, `<=`); default `false`.
- `evaluateAlert`: if `!rule.isEnabled || baseline === null` return `{ fired: false, nextIsAlerted: rule.isAlerted }`. Otherwise compute `now = isAlerted(value, rule)`; if `now && !rule.isAlerted` → `{ fired: true, nextIsAlerted: true }`; if `!now && rule.isAlerted` → `{ fired: false, nextIsAlerted: false }`; else `{ fired: false, nextIsAlerted: rule.isAlerted }`.
- `alertRules.ts`: `allRules` = `db.getAll('alertRules')`; `saveRule` = `db.put('alertRules', rule)`; `deleteRule` = `db.delete('alertRules', id)`.
- `saveReadingWithAlerts`: read `baselineValue` before inserting, `addReading`, load rules for the metric, evaluate each, persist `isAlerted` when it changed, collect fired rules.
- `notifications.ts`: `requestNotificationPermission` returns `false` if `Notification` is unavailable, otherwise requests permission and returns `Notification.permission === 'granted'`; `showAlertNotification` feature-detects and calls `new Notification(...)` inside `try/catch`.

- [ ] **Step 4: Run tests**

Run: `npm test -- alerts.test.ts saveReading.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/lib/alerts.ts web/src/db/alertRules.ts web/src/lib/saveReading.ts web/src/lib/notifications.ts web/src/lib/alerts.test.ts web/src/lib/saveReading.test.ts
git commit -m "feat: add edge-triggered alerts and alert-aware saving"
```

---

### Task 7: Onboarding

**Files:**
- Create: `web/src/components/Onboarding.tsx`, `web/src/components/Onboarding.test.tsx`

**Interfaces:**
- Produces: `Onboarding({ onDone }: { onDone: () => void })`.

- [ ] **Step 1: Write the failing test**

```tsx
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
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- Onboarding.test.tsx`
Expected: FAIL, module missing.

- [ ] **Step 3: Implement**

Three pages with titles/copy:
1. "Welcome to ScanGauge 3" — "Photograph your gauge screen and keep a history of every value."
2. "Read any tab" — "ScanGauge tabs 1, 2, and 3 are supported. OCR finds the numbers; you choose what to save."
3. "Trends and alerts" — "See how values change over time and get notified when a threshold is crossed."

Buttons: "Next" on pages 1–2, "Get Started" on page 3. Dark, centered layout.

- [ ] **Step 4: Run test**

Run: `npm test -- Onboarding.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/components/Onboarding.tsx web/src/components/Onboarding.test.tsx
git commit -m "feat: add onboarding screens"
```

---

### Task 8: App context, test helper, and dashboard

**Files:**
- Create: `web/src/state/AppContext.ts`, `web/src/state/AppProvider.tsx`
- Create: `web/src/test/renderWithApp.tsx`
- Create: `web/src/components/Dashboard.tsx`, `web/src/components/Dashboard.test.tsx`

**Interfaces:**
- Consumes: `DB`, `openDatabase`, `getSettings`, `updateSettings`, `seedIfNeeded`, `allReadings`, `allMetrics`, `latestPerMetricFromList`.
- Produces: `AppContext`, `useApp(): { db, settings, updateSettings, revision, refresh }`, `AppProvider({ db, children })`, `renderWithApp(ui, { seed?, dbName? })`, `Dashboard({ onAddPhoto, onManualEntry })`.

- [ ] **Step 1: Write the failing test**

`Dashboard.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Dashboard } from './Dashboard';
import { renderWithApp } from '../test/renderWithApp';
import { addReading } from '../db/readings';

it('shows an empty state with no readings', async () => {
  await renderWithApp(<Dashboard onAddPhoto={() => {}} onManualEntry={() => {}} />);
  expect(await screen.findByText('No readings yet')).toBeTruthy();
});

it('shows the latest value per metric', async () => {
  await renderWithApp(<Dashboard onAddPhoto={() => {}} onManualEntry={() => {}} />, {
    seed: async (db) => {
      await addReading(db, {
        metric: 'Engine RPM', value: 748, timestamp: 1000, source: 'photo', screenTab: 1,
      });
      await addReading(db, {
        metric: 'Engine RPM', value: 900, timestamp: 2000, source: 'photo', screenTab: 1,
      });
    },
  });

  expect(await screen.findByText('Engine RPM')).toBeTruthy();
  expect(await screen.findByText('900')).toBeTruthy();
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- Dashboard.test.tsx`
Expected: FAIL, modules missing.

- [ ] **Step 3: Implement**

`AppContext.ts` exports the context and `useApp` (throws outside a provider).

`AppProvider.tsx` loads settings on mount, shows `Loading…` until ready, exposes `updateSettings` (writes through `db`), and a `revision` counter bumped by `refresh()`.

`test/renderWithApp.tsx`:

```tsx
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { openDatabase, type DB } from '../db/database';
import { seedIfNeeded } from '../db/metrics';
import { AppProvider } from '../state/AppProvider';

export async function renderWithApp(
  ui: ReactNode,
  opts: { seed?: (db: DB) => Promise<void>; dbName?: string } = {},
) {
  const db = await openDatabase(opts.dbName ?? crypto.randomUUID());
  await seedIfNeeded(db);
  if (opts.seed) await opts.seed(db);
  const result = render(<AppProvider db={db}>{ui}</AppProvider>);
  return { ...result, db };
}
```

`Dashboard.tsx` loads readings + metrics on mount and when `revision` changes; computes latest per metric; renders:
- empty state "No readings yet" with "Add Photo" and "Manual Entry" buttons,
- otherwise a list of metric name + formatted value + unit, grouped by `screenTab`, plus both buttons.

- [ ] **Step 4: Run tests**

Run: `npm test -- Dashboard.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/state web/src/test/renderWithApp.tsx web/src/components/Dashboard.tsx web/src/components/Dashboard.test.tsx
git commit -m "feat: add app context and dashboard"
```

---

### Task 9: Trend charts

**Files:**
- Create: `web/src/lib/chart.ts`, `web/src/components/ChartsView.tsx`, `web/src/components/ChartsView.test.tsx`
- Test: `web/src/lib/chart.test.ts`

**Interfaces:**
- Consumes: `Reading`, `MetricDef`, `useApp`, `allReadings`, `allMetrics`.
- Produces: `chartPoints(readings: Reading[], limit?: number): Array<{ x: string; y: number }>`, `ChartsView()`.

- [ ] **Step 1: Write the failing tests**

`chart.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { chartPoints } from './chart';
import type { Reading } from '../types';

const r = (value: number, timestamp: number): Reading => ({
  metric: 'A', value, timestamp, source: 'manual', screenTab: 1,
});

it('returns the last N points in chronological order', () => {
  const points = chartPoints([r(1, 1000), r(2, 2000), r(3, 3000)], 2);
  expect(points.map((p) => p.y)).toEqual([2, 3]);
});

it('formats x labels as short local dates', () => {
  const points = chartPoints([r(5, Date.UTC(2026, 0, 2, 12))], 10);
  expect(points).toHaveLength(1);
  expect(points[0].x.length).toBeGreaterThan(0);
});
```

`ChartsView.test.tsx`:

```tsx
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { ChartsView } from './ChartsView';
import { renderWithApp } from '../test/renderWithApp';
import { addReading } from '../db/readings';

vi.mock('chart.js/auto', () => ({
  default: class { constructor() {} destroy() {} },
}));

it('lists metrics and renders a chart for the selected metric', async () => {
  await renderWithApp(<ChartsView />, {
    seed: async (db) => {
      await addReading(db, {
        metric: 'Engine RPM', value: 748, timestamp: 1000, source: 'photo', screenTab: 1,
      });
    },
  });

  expect(await screen.findByRole('heading', { name: 'Charts' })).toBeTruthy();
  expect(await screen.findByText('Engine RPM')).toBeTruthy();
  expect(await screen.findByRole('img', { name: /Engine RPM chart/i })).toBeTruthy();
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- chart.test.ts ChartsView.test.tsx`
Expected: FAIL, modules missing.

- [ ] **Step 3: Implement**

`chartPoints`: sort ascending by timestamp, take the last `limit` (default 30), map to `{ x: new Date(ts).toLocaleDateString(), y: value }`.

`ChartsView`: load metrics + readings; metric selector; a `<canvas aria-label="<metric> chart" role="img">`; initialize Chart.js (line, no animation, dark grid) in `useEffect` and destroy on cleanup; show "No data yet" when the selected metric has no readings.

- [ ] **Step 4: Run tests**

Run: `npm test -- chart.test.ts ChartsView.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/lib/chart.ts web/src/components/ChartsView.tsx web/src/components/ChartsView.test.tsx web/src/lib/chart.test.ts
git commit -m "feat: add trend charts"
```

---

### Task 10: Image downscaling and OCR wrapper

**Files:**
- Create: `web/src/lib/image.ts`, `web/src/lib/ocr.ts`
- Test: `web/src/lib/image.test.ts`

**Interfaces:**
- Consumes: `normalizeBox`, `wordsToCandidates`, `OcrWord`, `OcrCandidate`, `ScreenTab`.
- Produces: `scaledSize(width, height, maxEdge): { width; height }`, `downscaleImage(file: File, maxEdge?): Promise<{ blob: Blob; width: number; height: number; previewUrl: string }>`, `recognizeWords(input, onProgress?): Promise<OcrWord[]>`, `extractCandidates(input, screenTab, onProgress?): Promise<OcrCandidate[]>`, `terminateWorker()`.

- [ ] **Step 1: Write the failing test**

`image.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { scaledSize } from './image';

describe('scaledSize', () => {
  it('caps the long edge and keeps the aspect ratio', () => {
    expect(scaledSize(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(scaledSize(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
  });

  it('leaves small images untouched', () => {
    expect(scaledSize(1000, 800, 1600)).toEqual({ width: 1000, height: 800 });
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- image.test.ts`
Expected: FAIL, module missing.

- [ ] **Step 3: Implement**

`scaledSize`: if `Math.max(width, height) <= maxEdge` return as-is; else scale by `maxEdge / Math.max(width, height)` and round.

`downscaleImage`: `createImageBitmap(file)`; compute `scaledSize`; draw to a canvas; `canvas.toBlob('image/jpeg', 0.9)`; return `{ blob, width, height, previewUrl: URL.createObjectURL(blob) }`. Throw `new Error('Not an image')` if `createImageBitmap` rejects.

`ocr.ts`: lazy singleton Tesseract worker via `createWorker('eng')`; `recognizeWords` calls `worker.recognize(blob)`, maps `data.words` through `normalizeBox(word.bbox, width, height)`; `extractCandidates` composes `recognizeWords` + `wordsToCandidates`; `terminateWorker` clears the cache.

- [ ] **Step 4: Run tests**

Run: `npm test -- image.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/lib/image.ts web/src/lib/ocr.ts web/src/lib/image.test.ts
git commit -m "feat: add image downscaling and OCR wrapper"
```

---

### Task 11: Scan flow (camera → OCR → map → save)

**Files:**
- Create: `web/src/components/ScanView.tsx`, `web/src/components/ScanView.test.tsx`

**Interfaces:**
- Consumes: `useApp`, `downscaleImage`, `extractCandidates`, `allMetrics`, `saveReadingWithAlerts`, `bestMatchingMetric`, `showAlertNotification`.
- Produces: `ScanView({ initialTab?, onSaved? })`.

- [ ] **Step 1: Write the failing tests**

`ScanView.test.tsx` mocks the heavy modules:

```tsx
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ScanView } from './ScanView';
import { renderWithApp } from '../test/renderWithApp';
import { allReadings } from '../db/readings';

vi.mock('../lib/image', () => ({
  downscaleImage: vi.fn(async () => ({
    blob: new Blob(), width: 100, height: 100, previewUrl: 'blob:preview',
  })),
}));

vi.mock('../lib/ocr', () => ({
  extractCandidates: vi.fn(async () => [{
    id: 'c1',
    label: 'Coolant Temp',
    value: 105,
    bbox: { x0: 0.4, y0: 0.5, x1: 0.5, y1: 0.55 },
    screenTab: 1,
  }]),
}));

it('reads a photo, maps the value, and saves it', async () => {
  const { db } = await renderWithApp(<ScanView />);
  const file = new File(['x'], 'gauge.jpg', { type: 'image/jpeg' });

  fireEvent.change(screen.getByLabelText('Gauge photo'), { target: { files: [file] } });

  expect(await screen.findByText('105')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save Readings' }));

  await waitFor(async () => {
    const readings = await allReadings(db);
    expect(readings).toHaveLength(1);
    expect(readings[0]).toMatchObject({ metric: 'Coolant Temp', value: 105, screenTab: 1 });
  });
});

it('shows a fallback when nothing is detected', async () => {
  vi.mocked((await import('../lib/ocr')).extractCandidates).mockResolvedValueOnce([]);
  await renderWithApp(<ScanView />);
  const file = new File(['x'], 'blank.jpg', { type: 'image/jpeg' });

  fireEvent.change(screen.getByLabelText('Gauge photo'), { target: { files: [file] } });

  expect(await screen.findByText('No values found')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Enter manually' })).toBeTruthy();
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- ScanView.test.tsx`
Expected: FAIL, module missing.

- [ ] **Step 3: Implement**

`ScanView` state: `tab` (1|2|3), `preview`, `candidates`, `mapping` (`Record<string, string>`), `status` (`idle|ocr|error`), `progress`, `message`.

UI:
- Tab selector (1/2/3).
- `<input id="gauge-photo" type="file" accept="image/*" capture="environment" aria-label="Gauge photo">`.
- On change: reset error; `downscaleImage`; set preview; `extractCandidates({ blob, width, height }, tab, setProgress)`; auto-map each candidate with `bestMatchingMetric(label, metricNames)`; if zero → `message = 'No values found'`.
- Candidate rows: detected value, label, metric `<select>`.
- "Save Readings": for each candidate with a non-empty metric, `saveReadingWithAlerts(db, { metric, value, timestamp: Date.now(), source: 'photo', screenTab: tab })`; for each fired alert call `showAlertNotification`; `refresh()`; `onSaved?.()`; reset.
- Catch OCR/image errors → `message` with the error, keep the manual fallback visible.

- [ ] **Step 4: Run tests**

Run: `npm test -- ScanView.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/components/ScanView.tsx web/src/components/ScanView.test.tsx
git commit -m "feat: add photo scan flow"
```

---

### Task 12: Manual entry

**Files:**
- Create: `web/src/components/ManualEntry.tsx`, `web/src/components/ManualEntry.test.tsx`

**Interfaces:**
- Consumes: `useApp`, `allMetrics`, `saveReadingWithAlerts`, `showAlertNotification`.
- Produces: `ManualEntry({ onClose }: { onClose: () => void })`.

- [ ] **Step 1: Write the failing test**

```tsx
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

it('rejects a non-numeric value', async () => {
  await renderWithApp(<ManualEntry onClose={() => {}} />);
  fireEvent.change(await screen.findByLabelText('Value'), { target: { value: 'abc' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Enter a valid number')).toBeTruthy();
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- ManualEntry.test.tsx`
Expected: FAIL, module missing.

- [ ] **Step 3: Implement**

Form fields: metric `<select aria-label="Metric">` (from `allMetrics`), `<input aria-label="Value" inputMode="decimal">`, tab selector 1/2/3, optional notes `<textarea aria-label="Notes">`. "Save" validates `Number(value)` and metric; on success saves with `source: 'manual'`, fires notifications for alerts, `refresh()`, `onClose()`. "Cancel" calls `onClose`.

- [ ] **Step 4: Run tests**

Run: `npm test -- ManualEntry.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/components/ManualEntry.tsx web/src/components/ManualEntry.test.tsx
git commit -m "feat: add manual entry form"
```

---

### Task 13: PDF report export

**Files:**
- Create: `web/src/lib/pdf.ts`, `web/src/lib/pdf.test.ts`

**Interfaces:**
- Consumes: `Reading`.
- Produces: `reportRows(readings: Reading[]): string[][]`, `reportFileName(now: number): string`, `buildReport(readings: Reading[], now?: number): jsPDF`, `downloadReport(readings: Reading[]): void`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { reportFileName, reportRows } from './pdf';
import type { Reading } from '../types';

const r: Reading = {
  metric: 'Coolant Temp', value: 105.25, timestamp: Date.UTC(2026, 0, 2, 12),
  source: 'photo', screenTab: 1,
};

it('builds a header plus one row per reading', () => {
  const rows = reportRows([r]);
  expect(rows[0]).toEqual(['Metric', 'Value', 'Timestamp']);
  expect(rows[1][0]).toBe('Coolant Temp');
  expect(rows[1][1]).toBe('105.25');
  expect(rows[1][2].length).toBeGreaterThan(0);
});

it('names the file with the timestamp', () => {
  expect(reportFileName(1767355200000)).toBe('ScanGauge-Report-1767355200.pdf');
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- pdf.test.ts`
Expected: FAIL, module missing.

- [ ] **Step 3: Implement**

`reportRows`: header + `[metric, value.toFixed(2), new Date(timestamp).toLocaleString()]` per reading.
`reportFileName(now)`: `ScanGauge-Report-${Math.floor(now / 1000)}.pdf`.
`buildReport`: new `jsPDF` (A4 portrait), title "ScanGauge 3 Report", generated date, `autoTable` with `reportRows`, footer "Generated by ScanGauge 3".
`downloadReport`: `buildReport(readings).save(reportFileName(Date.now()))`.

- [ ] **Step 4: Run tests**

Run: `npm test -- pdf.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/lib/pdf.ts web/src/lib/pdf.test.ts
git commit -m "feat: add PDF report export"
```

---

### Task 14: Settings and alert-rule management

**Files:**
- Create: `web/src/components/SettingsView.tsx`, `web/src/components/SettingsView.test.tsx`

**Interfaces:**
- Consumes: `useApp`, `allRules`, `saveRule`, `deleteRule`, `allMetrics`, `allReadings`, `deleteAllReadings`, `downloadReport`, `requestNotificationPermission`.
- Produces: `SettingsView()`.

- [ ] **Step 1: Write the failing test**

```tsx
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
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- SettingsView.test.tsx`
Expected: FAIL, module missing.

- [ ] **Step 3: Implement**

Sections:
- **Alerts**: list rules (`metric op threshold`, enable checkbox with `aria-label="<metric> alert enabled"`, delete button). "Add rule" opens an inline form with `Rule metric`, `Rule operator`, `Rule threshold`, "Save rule".
- **Notifications**: button "Enable notifications" → `requestNotificationPermission()`; show current permission.
- **Report**: "Export PDF" → `downloadReport(await allReadings(db))`.
- **Data**: "Clear all data" with a `confirm()` guard → `deleteAllReadings`, `refresh`.
- **Install**: short hint "On iPhone: Share → Add to Home Screen".

- [ ] **Step 4: Run tests**

Run: `npm test -- SettingsView.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/components/SettingsView.tsx web/src/components/SettingsView.test.tsx
git commit -m "feat: add settings and alert rule management"
```

---

### Task 15: App shell, tabs, and onboarding gate

**Files:**
- Create: `web/src/components/TabBar.tsx`
- Modify: `web/src/App.tsx`, `web/src/App.test.tsx`, `web/src/main.tsx`
- Test: `web/src/App.test.tsx`

**Interfaces:**
- Consumes: `AppProvider`, `useApp`, `Onboarding`, `Dashboard`, `ScanView`, `ChartsView`, `SettingsView`, `ManualEntry`, `openDatabase`, `seedIfNeeded`.
- Produces: `App({ db })`, `TabBar({ tab, onChange })`, `Tab = 'dashboard' | 'scan' | 'charts' | 'settings'`.

- [ ] **Step 1: Write the failing test**

Replace `web/src/App.test.tsx`:

```tsx
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';
import { openDatabase } from './db/database';
import { seedIfNeeded } from './db/metrics';
import { updateSettings } from './db/settings';

async function makeDb(onboardingDone: boolean) {
  const db = await openDatabase(`test-${crypto.randomUUID()}`);
  await seedIfNeeded(db);
  await updateSettings(db, { onboardingDone });
  return db;
}

it('shows onboarding until it is completed', async () => {
  const db = await makeDb(false);
  render(<App db={db} />);
  expect(await screen.findByText('Welcome to ScanGauge 3')).toBeTruthy();
});

it('shows the dashboard and switches tabs', async () => {
  const db = await makeDb(true);
  render(<App db={db} />);

  expect(await screen.findByText('No readings yet')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Charts' }));
  expect(await screen.findByRole('heading', { name: 'Charts' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  expect(await screen.findByRole('heading', { name: 'Settings' })).toBeTruthy();
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- App.test.tsx`
Expected: FAIL, `App` does not accept `db` and has no tabs.

- [ ] **Step 3: Implement**

`App` wraps `Shell` in `AppProvider`. `Shell`:
- If `!settings.onboardingDone`, render `Onboarding` with `onDone = () => updateSettings({ onboardingDone: true })`.
- Else render `<main>` with the active view and `<TabBar>`.
- `showManual` state; Dashboard's `onManualEntry` opens `<ManualEntry onClose=...>` as a modal.
- Dashboard's `onAddPhoto` switches to the `scan` tab.
- Scan's `onSaved` switches back to `dashboard`.

`TabBar` renders four buttons with visible labels Dashboard / Scan / Charts / Settings and `aria-current` on the active one.

`main.tsx` opens the DB, seeds, and renders `<App db={db} />`.

- [ ] **Step 4: Run tests**

Run: `npm test -- App.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/App.tsx web/src/App.test.tsx web/src/main.tsx web/src/components/TabBar.tsx
git commit -m "feat: wire the app shell and navigation"
```

---

### Task 16: PWA manifest, icons, and offline caching

**Files:**
- Create: `web/public/icons/icon-192.png`, `web/public/icons/icon-512.png`, `web/public/icons/apple-touch-icon.png`
- Modify: `web/vite.config.ts`, `web/index.html`
- Test: build-time verification (no unit test)

**Interfaces:**
- Produces: installable PWA with offline app shell; `manifest.webmanifest` and `sw.js` in `dist/`.

- [ ] **Step 1: Generate icons**

Resize the existing `ScanGaugeApp/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png` to 192, 512, and 180 px into `web/public/icons/` using Pillow (or any image tool). Keep the same art.

- [ ] **Step 2: Configure the PWA plugin**

Add `VitePWA` to `web/vite.config.ts`:

```ts
VitePWA({
  registerType: 'autoUpdate',
  includeAssets: ['icons/*.png'],
  manifest: {
    name: 'ScanGauge 3',
    short_name: 'ScanGauge',
    description: 'Photograph a ScanGauge 3 screen and track your values.',
    theme_color: '#0b1220',
    background_color: '#0b1220',
    display: 'standalone',
    start_url: '.',
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  },
  workbox: {
    globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
    maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
  },
})
```

Add `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">` and `<meta name="theme-color" content="#0b1220">` to `index.html`.

- [ ] **Step 3: Build and verify**

Run: `npm run build`
Expected: PASS, and `web/dist/manifest.webmanifest` and `web/dist/sw.js` exist. Check with:

```bash
test -f dist/manifest.webmanifest && test -f dist/sw.js && echo "PWA OK"
```

- [ ] **Step 4: Manual offline check**

Run `npm run preview`, open the app, wait for the service worker to activate, then switch DevTools to **Offline** and reload. The app must still load and show stored readings.

- [ ] **Step 5: Commit**

```bash
git add web/vite.config.ts web/index.html web/public/icons
git commit -m "feat: make the app installable and offline-capable"
```

---

### Task 17: GitHub Pages deployment and documentation

**Files:**
- Create: `.github/workflows/pages.yml`
- Modify: `README.md`

**Interfaces:**
- Produces: a Pages deployment of `web/dist` on pushes to `main`.

- [ ] **Step 1: Add the deploy workflow**

`.github/workflows/pages.yml`:

```yaml
name: Deploy Web App

on:
  push:
    branches: [main]
    paths: ['web/**', '.github/workflows/pages.yml']
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
          cache-dependency-path: web/package-lock.json
      - run: npm ci
        working-directory: web
      - run: npm run build
        working-directory: web
        env:
          VITE_BASE: /${{ github.event.repository.name }}/
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: web/dist

  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

- [ ] **Step 2: Validate YAML**

Run: `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/pages.yml')); print('YAML OK')"`
Expected: `YAML OK`.

- [ ] **Step 3: Update the README**

Add a **Web app** section covering:
- `cd web && npm install && npm run dev`
- `npm test` and `npm run build`
- Deploy: push to `main`, enable **Settings → Pages → GitHub Actions**
- Install on iPhone: open the Pages URL in Safari → Share → **Add to Home Screen**
- Limitations: no widget, no share extension, in-app alerts on iOS, OCR slower than native
- Note that the iOS app remains in the repo for reference

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/pages.yml README.md
git commit -m "ci: deploy the web app to GitHub Pages"
```

---

## Self-Review

**Spec coverage:** OCR (Tasks 2, 3, 10, 11), 3 tabs (Tasks 11, 12), store readings (Task 4), dashboard (Task 8), charts (Task 9), alerts (Task 6, 14), PDF (Task 13), onboarding (Tasks 7, 15), PWA/offline (Task 16), GitHub Pages (Task 17), dark/English (Tasks 7–15). No gaps.

**Type consistency:** `Box`, `Reading`, `MetricDef`, `AlertRule`, `AppSettings` are defined once in `types.ts` and reused. `saveReadingWithAlerts` returns `firedAlerts` consistently. `DB` is exported from `database.ts` everywhere.

**Review Focus tests:** label-below (Task 3), glare/empty (Task 11), tab/garbage tokens (Task 3), threshold boundary (Task 6), huge/non-image (Tasks 10 and 11). All present.
