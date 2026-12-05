# ScanGauge 3 — Web App Design

- **Date**: 2026-12-05
- **Status**: Draft for approval
- **Replaces**: the native iOS app (sources kept for reference, not removed)

## Intent

Same product as the iOS app, but delivered as a mobile-first web app so it can be
used without a Mac, Xcode, code signing, or an Apple Developer account.

The user's context: they use it **on their phone, taking a photo of the ScanGauge
screen right there**. They have GitHub, no Apple Developer account, and the phone
may be in a garage/car with poor signal, so the app must work **offline** after
the first load.

## Goals

- Photograph / upload a ScanGauge 3 screen and extract values with OCR.
- Support all 3 ScanGauge tabs (1 / 2 / 3).
- Let the user pick which detected numbers to store and map each to a metric.
- Store readings on-device, chart trends, and export a PDF report.
- Edge-triggered threshold alerts (fire once when a metric enters alert state).
- Install to the phone home screen (PWA), dark UI, English, onboarding.
- Fully usable offline after first load; no cloud sync; photos never leave the device.
- Deploy free on GitHub Pages.

## Non-goals (v1)

- No account, login, or multi-device sync.
- No backend / database server.
- No home-screen widget (impossible on the web).
- No iOS share-sheet extension.
- No background monitoring (alerts are evaluated when a reading is saved).

## Anti-goals

- Uploading photos to a third-party OCR service.
- Requiring an internet connection to read a photo after first load.
- A native-app clone that is unusable offline.

## Decisions

| Area | Decision | Why |
|---|---|---|
| Platform | **PWA** (installable web app) | Works on any phone, no App Store, offline-capable |
| Stack | **Vite + React + TypeScript** | Component structure for many screens; static build for Pages |
| OCR | **Tesseract.js** (client-side, eng) | Offline, photos stay on device |
| Storage | **IndexedDB** via `idb` | On-device, no server |
| Charts | **Chart.js** | Lightweight line charts |
| PDF | **jsPDF** + `jspdf-autotable` | Client-side report generation |
| Offline | **vite-plugin-pwa** (Workbox precache) | App shell + OCR assets cached after first load |
| Hosting | **GitHub Pages** + Actions | Free, uses the user's existing GitHub |
| Camera | `<input type="file" accept="image/*" capture="environment">` | Most reliable camera entry on iOS Safari |
| Alerts | Edge-triggered, persisted on rule; in-app banner + Web Notification when available | Web notifications are limited on iOS |

These are the builder's calls; the user can override any of them.

## Feature parity

| iOS feature | Web v1 |
|---|---|
| Photo → OCR → map → save | Yes |
| 3 screen tabs | Yes |
| Dashboard latest values | Yes |
| Trend charts | Yes |
| Edge-triggered alerts | Yes (in-app; OS notification best-effort) |
| Alert rules settings | Yes |
| Manual entry | Yes |
| PDF export | Yes |
| Onboarding | Yes |
| Dark mode, English | Yes |
| Home-screen widget | **No** (web limitation) |
| Share extension | **No** (web limitation) |
| App Group / widget data | Not applicable |

## Screens

1. **Onboarding** — 3–4 short pages, shown once, stored in IndexedDB settings.
2. **Dashboard** — latest value per metric, grouped by tab, "Add Photo" and
   "Manual Entry" buttons, active-alert badge.
3. **Scan** — pick tab 1/2/3 → take/choose photo → preview → OCR progress →
   candidate list with metric mapping → save.
4. **Charts** — metric list → line chart of recent readings, range selector.
5. **Settings** — alert rules (add/edit/enable), export PDF, clear data,
   install-app hint.

## Data model (IndexedDB stores)

- `readings`: `{ id, metric, value, timestamp, source: 'photo' | 'manual', screenTab, notes? }`
- `metricDefs`: `{ id, name, unit, order }`
- `alertRules`: `{ id, metric, op, threshold, isEnabled, isAlerted }`
- `settings`: `{ id: 'app', onboardingDone, theme }`

## OCR flow

1. Downscale the photo to ~1600 px on the long edge.
2. Run Tesseract.js, get words + bounding boxes.
3. Parse numeric tokens (handle `-9.4`, `14.50`, `1,234`).
4. Match each number to the nearest label above it (same heuristic as iOS);
   skip the bottom tab numbers.
5. Show candidates; pre-select the best metric match; user confirms.
6. Save selected readings, evaluate alerts, update dashboard/chart.

## Alerts

- Baseline = latest stored reading per metric.
- On save: compare value to each enabled rule; if it newly enters alert state,
  set `rule.isAlerted = true`, show an in-app banner, and try a Web Notification.
- If it returns to normal, reset `isAlerted` (re-arm).
- `isAlerted` is persisted so reloading the page does not re-fire the same alert.

## Offline & PWA

- Service worker precaches the app shell, JS/CSS, icons, and OCR assets.
- Tesseract language data cached on first OCR (or precached).
- All reads/writes go to IndexedDB; no network needed after install.
- iOS install: Safari → Share → **Add to Home Screen**.

## Distribution

- GitHub Actions builds `web/` and deploys `web/dist` to GitHub Pages.
- `base` path configurable for project pages (`/<repo>/`) or a custom domain.

## Risks / limitations

- Tesseract.js is slower than Apple Vision; expect a few seconds per photo on a
  phone. Mitigated by downscaling and showing progress.
- iOS Safari does not reliably deliver background/local notifications; alerts
  are shown in-app, with OS notifications as best-effort.
- No widget or share-sheet integration.
- OCR is heuristic; the manual-entry form is the fallback.

## What is left to the builder

- Exact Tesseract preprocessing (grayscale, contrast) tuning against the sample
  photos in the repo.
- Chart range options and PDF layout details.
- Icon set (reuse the existing SG3 art at 192/512 px).
