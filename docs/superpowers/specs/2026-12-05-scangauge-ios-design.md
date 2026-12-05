# Design: ScanGauge 3 iOS App

- **Date**: 2026-12-05
- **Status**: Approved (partner said "ทำต่อ" / "3หน้าเลย" on 2026-12-05)
- **Human partner**: You (decided: English UI, dark mode default, onboarding enabled)

## Intent and why

The human partner wants a native iOS app that takes photos of a ScanGauge 3
(industrial gauge with numeric readings), extracts the numeric values via
OCR/vision, stores each reading with a timestamp, shows trend charts over
time, fires local notifications when a configured threshold is crossed,
supports widgets, runs on iPad, and can export a PDF report.

## Goals

- Upload/scan a photo of a ScanGauge 3; app extracts the displayed numbers
  (e.g., RPM, coolant temp, voltage, boost, MPG, etc.).
- Support all three ScanGauge screen tabs (1 / 2 / 3). Each reading records
  which tab it came from; the user selects the tab before scanning.
- Each reading is stored (value, unit, timestamp, source photo path, manual
  flag).
- Trend view: chart per metric over time, with zoom/pan, and manual entry
  option (not only photo-derived).
- Thresholds: list of {metric, operator, value} (e.g. "coolant > 105",
  "voltage < 11.5"). Alert = local notification + in-app banner,
  edge-triggered: fired once when a reading transitions into alert
  state relative to the previous baseline for that metric; suppressed
  while the metric stays in alert state; re-arms when it returns to
  normal.
- Widgets: a small widget showing the latest reading(s) / latest values.
- iPad: same app adapts (SwiftUI layout adapts automatically; ensure
  size classes work).
- Export: PDF report summarizing readings (date range, table, mini
  charts), via `UIActivityViewController`.

## Non-goals (for now)

- No cloud sync (no iCloud backend, no server).
- No multi-user, no sharing, no API integrations (no remote ScanGauge
  data source).
- No calibration workflow (manual entry compensates for missing photos).
- No support for other gauge models.

## Constraints

- Target: iOS 17+ (SwiftUI, SwiftData, Vision, Swift Charts).
- Single developer; no external dependencies allowed (no SPM packages).
- Must run locally on iOS device/simulator; Vision OCR works on device.

## The "how" — decisions already made

| Decision | Rationale |
|---|---|
| Swift + SwiftUI, SwiftData for persistence | Modern, native, all requested features (Vision, Charts, UserNotifications, WidgetKit) are first-party. |
| OCR: Apple Vision (`VNRecognizeTextRequest`), no third-party OCR | No external deps allowed; good enough for printed/stylized gauge values; manual entry fallback for unparseable photos. |
| Scan flow: user selects tab (1/2/3) → one photo → OCR returns multiple candidate numbers with nearest labels → confirmation UI (user picks each number's metric) → stored as one `Reading` row per selected number, tagged with the tab | Partner's answer: multiple values per photo, user picks which to store; no auto-persist without confirmation. Partner requested all 3 screens. |
| Baseline: last stored reading per metric, overwritten on each new reading (no separate stable baseline model). Alerts edge-triggered: notify once when a reading first enters alert state relative to previous baseline, suppress while staying alerted, re-arm when it returns to normal. | Partner asked for a recommendation; builder chose simplest self-calibrating baseline and edge-triggered notifications to avoid spam. Marked as builder call — partner may override. |
| Architecture: MVVM with SwiftData models; services: `ScanPhotoService`, `OcrService`, `ReadingStore`, `AlertEvaluator`, `ReportGenerator` | Keeps logic testable and separable. |
| Alert evaluation: compare each new reading against the previous stored value for the same metric; edge-triggered: notify once when the reading first enters alert state, suppress while over the threshold, re-arm when it returns to normal. | Simple, deterministic, testable; baseline is just the last stored value per metric. |
| PDF export: generate PDF in-app via PDFKit/PDFCore, share via `UIActivityViewController` | No external deps. |
| Widget: "ScanGauge Widget" small widget; shows latest reading set (latest values of up to 3 metrics) + "Add photo" shortcut | Uses WidgetKit + a small timeline view backed by SwiftData (WidgetKit doesn't allow SwiftData; use shared UserDefaults/JSON via App Group — my call: store latest-reading snapshot in App Group UserDefaults). |
| iPad: rely on SwiftUI adaptability; explicitly test on iPad; no dedicated iPad layout needed | SwiftUI handles size classes. |
| Manual entry: form (metric picker + value + unit fixed per metric) | Needed when OCR fails. |
| Data model: `Reading` (id, metric, value, timestamp, source: photo/manual, notes); `MetricDef` (name, unit, icon/color); `AlertRule` (metric, operator, threshold); `Setting` (defaults). | Plain and queryable; baseline is the last `Reading` per metric. |

## Remaining items needing your input

- ~~UI copy language (English vs Thai) for alerts, report, labels.~~ → **English** (partner chose)
- ~~Color scheme (light/dark/system).~~ → **Dark mode default** (partner chose; system can override if user prefers)
- ~~Photo picker flow (action button on Home, share extension?).~~ → **Home screen "Add Photo" button + PhotosPicker; also Share Extension for "Save to ScanGauge" from Photos** (builder call — covers both common flows)
- ~~First-launch onboarding screen?~~ → **Yes** — walk through: metric list, threshold presets, alert permissions, widget hint. (partner chose)

## Decisions already made (builder call)

- Metric mapping: one photo → OCR returns multiple candidate numbers → confirmation UI where user picks which number goes to which metric → stored as separate `Reading` rows. (Your answer)
- Baseline: last stored reading per metric, overwritten on every new reading; alerts **edge-triggered** — notify once when a reading first enters alert state relative to previous baseline, then stay suppressed until it returns to normal. The alert state is persisted on `AlertRule.isAlerted` so relaunching the app does not re-notify. (My recommendation; you may override.)

## Builder check

Dispatch a fresh general-purpose subagent with the builder-check prompt to
review this document.
