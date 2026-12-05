# Implementation Plan: ScanGauge 3 iOS App

- **Status**: Approved (2026-12-05)

## Overview
Native iOS app (SwiftUI, iOS 17+) that:
- Takes photos of ScanGauge 3 screens
- Extracts numeric values via Apple Vision OCR
- Stores readings with timestamp, metric, source
- Shows trend charts
- Fires edge-triggered local notifications for threshold breaches
- Supports widgets (latest values)
- Exports PDF reports
- English UI, dark mode default, onboarding included

## Scope v1 (MVP)
- Photo capture (camera + PhotosPicker + Share Extension)
- OCR on any of the 3 screen tabs (1 / 2 / 3); user selects the tab first
- Tab 1 shows the 9 metrics verified from a real photo
- Confirmation UI: user selects which number maps to which metric
- Data storage: `Reading` records (value, metric, timestamp, source=photo/manual)
- Baseline = last stored reading per metric (auto-updated)
- Edge-triggered alerts: notify once when reading first exceeds threshold, suppress while over threshold, re-arm on return to normal
- Trend chart: SwiftUI + Swift Charts (zoom/pan)
- Widget: latest 3 values (configurable) + "Add photo" shortcut
- PDF export: summary table + mini charts (PDFKit)
- Onboarding: walk through metrics, thresholds, permissions, widget

## Technical Stack
- **Language**: Swift
- **UI**: SwiftUI (iOS 17+)
- **Persistence**: SwiftData (local DB)
- **OCR**: Apple Vision Framework (`VNRecognizeTextRequest`)
- **Charts**: Swift Charts (iOS 16+)
- **Notifications**: UserNotifications (local)
- **Widgets**: WidgetKit (App Group UserDefaults for latest values)
- **PDF**: PDFKit + UIActivityViewController
- **Photo Picker**: UIImagePickerController + PHPickerViewController + Share Extension

## Data Model
```swift
struct Reading: Identifiable, Codable {
    let id: UUID
    let metric: String // e.g., "Engine RPM"
    let value: Double
    let timestamp: Date
    let source: Source // .photo(path) or .manual
    let notes: String?
}

enum Source: String, Codable {
    case photo(String) // file URL or assetID
    case manual
}

struct MetricDef: Codable {
    let name: String // e.g., "Engine RPM"
    let unit: String // e.g., "RPM"
    let color: Color
    let icon: String // SF Symbol name
}

struct AlertRule: Codable {
    let metric: String
    let operator: String // ">", "<", ">=", "<="
    let threshold: Double
    let isEnabled: Bool
    let isAlerted: Bool  // persisted edge-trigger state (survives relaunch)
}
```

## Services
1. **ScanPhotoService**
   - Handles photo selection (camera, library, share extension)
   - Triggers OCR
   - Returns list of detected text blocks (label + value)

2. **OcrService**
   - Uses `VNRecognizeTextRequest` to detect text regions
   - Extracts numeric values via regex
   - Returns structured candidates: `(label: String, value: Double)`

3. **ReadingStore**
   - SwiftData CRUD for `Reading`
   - Computes baseline = last `Reading` per metric
   - AlertEvaluator queries latest value vs baseline

4. **AlertEvaluator**
   - Compares new reading to baseline
   - Fires notification if:
     - Edge-triggered: first crossing into alert state
     - Suppresses while metric stays in alert state
     - Re-arms when value returns to normal

5. **ChartService**
   - Builds `ChartData` from `Reading` filtered by metric & date range
   - Supports zoom/pan

6. **WidgetService**
   - Updates App Group UserDefaults with latest 3 values per metric
   - Widget refreshes on app launch and background fetch

7. **PDFService**
   - Generates PDF with:
     - Title, date range
     - Table of readings (metric, value, timestamp)
     - Mini charts per metric (Swift Charts snapshot)

## UI Flow
1. **Home Screen**
   - "Add Photo" button (opens camera/library)
   - Latest readings summary (widget-like)
   - Settings icon (alerts, thresholds)

2. **Photo Capture**
   - User takes photo of any screen (preferably tab 1)
   - Optional: select which screen tab (1/2/3) if multiple tabs visible

3. **OCR Confirmation**
   - Vision detects text blocks → shows list of `(label, value)`
   - User taps each value → selects metric from picker (or auto-maps)
   - Confirm → store as `Reading`

4. **Main View**
   - Tabbed view: Metric list (e.g., Engine RPM, Coolant Temp)
   - Trend chart per metric (selectable)
   - Manual entry form (metric picker + value input)

5. **Alerts**
   - In-app banner + local notification
   - Settings: list of alert rules, enable/disable per metric

6. **Settings**
   - Alert rules list
   - Theme (dark/system)
   - Widget configuration (which metrics, how many)

## Onboarding
- First launch: walkthrough screens
  1. "Welcome" → explain purpose
  2. "Take a photo" → show camera/PhotosPicker
  3. "Map numbers" → demo selecting metric for a number
  4. "Set thresholds" → show threshold editor
  5. "Widgets" → show home screen with widget
  6. "Export PDF" → show PDF preview
- Save preferences (English UI, dark mode)

## Widget Implementation Details
- Use **App Group** `group.com.primp.scangauge` to share latest values
- On photo capture or new reading: update shared dict:
  ```swift
  var latestValues: [String: Double] = [
      "Engine RPM": 748.0,
      "Coolant Temp": 105.0,
      "Fuel Flow": 1.37
  ]
  ```
- WidgetKit preview shows a `List` of `Text` views with latest values
- "Add photo" button in widget triggers app open via `URLScheme` or shared defaults

## PDF Export Flow
1. User taps "Export PDF" in settings or share menu
2. App generates PDF:
   - Header: "ScanGauge 3 Report"
   - Date range selector (last 7 days, custom)
   - Table: metric | value | timestamp
   - Mini charts: small line charts per metric (Swift Charts snapshot)
3. Present `UIActivityViewController` with PDF attachment

## Edge Cases & Fallbacks
- **Unparseable photo**: Show manual entry form (metric picker + value field)
- **Multiple screens**: user selects tab 1/2/3 before OCR; the chosen tab is stored on each reading
- **No network**: All processing local; no cloud sync
- **iPad**: SwiftUI automatically adapts; test on iPad Pro

## Next Steps
1. Create Xcode project (SwiftUI App template)
2. Add SwiftData model files
3. Implement `ScanPhotoService` + camera/PhotosPicker
4. Implement `OcrService` using Vision
5. Build confirmation UI for metric mapping
6. Implement baseline + alert logic
7. Add chart and widget support
8. Implement PDF export
9. Onboarding flow
10. Test on device (real ScanGauge photo)

## Milestones
- **M1**: Project setup + data models + basic photo capture + OCR (v0.1)
- **M2**: Confirmation UI + Reading storage + baseline + edge-triggered alerts (v0.2)
- **M3**: Trend charts + widget (v0.3)
- **M4**: PDF export + onboarding + settings (v1.0)

## Dependencies
- None (all Apple frameworks)
- Optional: third-party libraries for charting (but Swift Charts is sufficient)

## Success Criteria
- App launches, takes photo, extracts at least 3 metrics correctly
- User can map numbers to metrics and save a reading
- Alert fires once when a metric exceeds threshold
- Widget shows latest values
- PDF exports correctly
- Onboarding completes without user confusion

Let's proceed with implementation.