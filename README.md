# ScanGauge 3

This repo contains two implementations:

- **Web app (`web/`)** — installable PWA, recommended. Runs on iPhone/iPad with no Mac, no Apple Developer account, and no 7-day expiry.
- **iOS app (`ScanGaugeApp/`)** — the original native SwiftUI app, kept for reference. It has not been compiled (no Xcode in this environment).

## Web app

Mobile-first, offline-capable PWA that photographs a ScanGauge 3 screen, reads the values with Tesseract.js, stores them in IndexedDB, charts trends, alerts on thresholds, and exports a PDF. Photos never leave the device.

### Run locally

```bash
cd web
npm install
npm run dev
```

### Test and build

```bash
cd web
npm test          # Vitest + jsdom
npm run build     # typecheck + production build
npm run preview   # serve dist/ locally
```

### Deploy to GitHub Pages

1. Push to `main`.
2. GitHub → **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. The workflow `.github/workflows/pages.yml` builds `web/dist` and deploys it.

For a project site the workflow sets `VITE_BASE=/<repo-name>/`. For a user site (`<user>.github.io`) change it to `VITE_BASE=/`.

### Install on iPhone

Open the Pages URL in Safari → **Share → Add to Home Screen**.

### Web limitations

- No home-screen widget and no share extension (platform limitation).
- iOS notifications from a PWA are best-effort; the app also shows an in-app alert banner.
- OCR is slower than Apple Vision; expect a few seconds per photo.
- Tesseract's worker/language data are cached on first OCR, so the first scan needs a connection.

## iOS app (reference)

Native iOS app that photographs a ScanGauge 3 screen, reads the values with
Apple Vision OCR, stores them, charts trends, alerts on thresholds, shows a
widget, and exports a PDF report.

- **Screens supported**: all 3 ScanGauge tabs (1 / 2 / 3)
- **UI**: English, dark mode
- **Targets**: iPhone + iPad, iOS 17+
- **Dependencies**: Apple frameworks only (SwiftUI, SwiftData, Vision,
  Swift Charts, WidgetKit, UserNotifications, PDFKit)

## What's implemented

| Area | Status |
|---|---|
| SwiftData models (`Reading`, `MetricDef`, `AlertRule`, `AppSetting`) | Done |
| Vision OCR with nearest-label matching (skips bottom tab numbers) | Done |
| Photo picker → OCR → confirm metric per value → save | Done |
| Screen tab selector (1/2/3) stored on each reading | Done |
| Dashboard (latest value per metric) | Done |
| Trend chart per metric (Swift Charts) | Done |
| Edge-triggered alert evaluation + local notification | Done |
| Alert state persisted on `AlertRule` (survives relaunch) | Done |
| Alert rules settings + add rule form | Done |
| PDF report export + share sheet | Done |
| Widget (small/medium) reading App Group snapshot | Done |
| Share extension (accepts an image, saves to App Group) | Done |
| App auto-ingests a shared image on next foreground | Done |
| Onboarding (4 pages, English) | Done |
| Manual entry form (when OCR can't parse) | Done |
| Seed data (9 real tab-1 metrics + sample rules) | Done |
| App Icon (1024×1024, asset catalog) | Done |
| Unit tests (AlertService, OcrService, ReadingStore) | Done |

## Known limitations (v1)

- **Not compiled in this environment.** The code was written on Linux without
  Xcode/Swift toolchain, so it has not been built. Expect small fix-ups on the
  first Xcode build.
- OCR parsing is heuristic (digits + nearest label); the manual-entry form is
  the fallback.
- The **sideload** build (`ScanGaugeAppSideload`) has no widget, share
  extension, or App Group, because a free Apple ID cannot provision them.

## Build it (macOS)

### Option A — XcodeGen (recommended)

```bash
brew install xcodegen
cd /path/to/project
xcodegen generate
open ScanGaugeApp.xcodeproj
```

Then in Xcode:

1. Select the **ScanGaugeApp** target → Signing & Capabilities → choose your
   Team.
2. Repeat for **ScanGaugeWidgetExtension** and **ScanGaugeShareExtension**.
3. Add the **App Groups** capability to all three targets with:
   `group.com.primp.scangauge`
   (register the group in your Apple Developer account first).
4. Choose an iPhone/iPad simulator or device and Run.
5. Run the unit tests with **Cmd+U** (scheme `ScanGaugeApp` includes the
   `ScanGaugeAppTests` target).

## No Mac? Options

| Path | Cost | Can build/test | Can install on iPhone |
|---|---|---|---|
| **GitHub Actions + AltStore** (`.github/workflows/sideload-ipa.yml`) | Free for public repos | Yes | **Yes, free Apple ID (7-day)** |
| **GitHub Actions** (`.github/workflows/ios.yml`) | Free for public repos | Yes | No |
| **Codemagic** (`codemagic.yaml`) | Free 500 min/month | Yes | Yes, via TestFlight (needs paid Apple Developer) |
| **Cloud Mac rental** (MacinCloud, MacStadium, AWS EC2 Mac) | Hourly | Yes | Yes (full Xcode) |
| **Borrow a Mac** | Free | Yes | Yes |

Notes:
- TestFlight (permanent installs) requires the **Apple Developer Program**
  (99 USD/year).
- The free-Apple-ID path uses **AltStore** or **SideStore**, which sign the app
  on your behalf. Apps expire after **7 days**, you can have at most **3 apps**
  and **10 App IDs per week**, and **App Groups / widget / share extension are
  not available**. The sideload build therefore omits those three pieces.

### Install on iPhone without a Mac or paid account

1. Push this repo to GitHub (public is fine).
2. On GitHub → **Actions** → **Build Sideload IPA** → **Run workflow**.
3. Download the `ScanGaugeApp-sideload-ipa` artifact and unzip it to get
   `ScanGaugeApp-sideload.ipa`.
4. Install **AltStore** on your iPhone and **AltServer** on your Windows PC
   (you already have Windows via WSL2). Both from <https://altstore.io>.
5. Open AltServer on Windows → it detects the iPhone on the same Wi-Fi →
   **Install AltStore** to the phone (enter your Apple ID; it is used only to
   sign locally).
6. On the iPhone, open **AltStore → My Apps → +** and pick
   `ScanGaugeApp-sideload.ipa`.
7. On iOS 16+, enable **Settings → Privacy & Security → Developer Mode**, then
   trust the developer profile under **VPN & Device Management**.
8. Re-open AltStore every 7 days (or enable AltServer background refresh) to
   re-sign before the app expires.

> The sideload build is the app only: **no widget, no share extension**, because
> those require an App Group that a free Apple ID cannot provision. Everything
> else (OCR, dashboard, charts, alerts, manual entry, PDF export) works.

**Simpler one-off alternative:** instead of AltStore, use **Sideloadly**
(<https://sideloadly.io>) on Windows. Connect the iPhone by USB, drag in
`ScanGaugeApp-sideload.ipa`, enter your Apple ID, and click Start. Same 7-day
limit, no Wi-Fi/AltServer setup needed.

### Option B — manual Xcode project

1. Xcode → New Project → **App** → SwiftUI, Swift, SwiftData; name it
   `ScanGaugeApp`.
2. Delete the generated `ContentView.swift` and `App.swift`.
3. Add all files under `ScanGaugeApp/Models`, `Services`, `ViewModels`, `Views`,
   `Shared`, and `ScanGaugeApp.swift` to the app target.
4. Add a **Widget Extension** target; include `Widget/` + `Shared/`.
5. Add a **Share Extension** target; include `ShareExtension/`.
6. Set the App Group `group.com.primp.scangauge` on all three targets.

## Project layout

```
web/                                # installable PWA (primary app)
  src/
    components/                     # dashboard, scan, charts, settings, onboarding
    db/                             # IndexedDB stores (idb)
    lib/                            # OCR parsing, alerts, PDF, PWA helpers
    state/                          # React app context
  public/icons/                     # PWA + Apple touch icons
  vite.config.ts                    # Vite + PWA manifest/service worker
.github/workflows/pages.yml         # GitHub Actions: build + deploy web/dist
project.yml                         # XcodeGen manifest
codemagic.yaml                      # Codemagic CI (build + test)
.github/workflows/ios.yml           # GitHub Actions: build + test
.github/workflows/sideload-ipa.yml  # GitHub Actions: unsigned IPA for AltStore
ScanGaugeApp/
  ScanGaugeApp.swift                # App entry + ModelContainer
  Info.plist
  ScanGaugeApp.entitlements         # full build (App Group)
  Sideload.entitlements             # empty, for free-Apple-ID sideload build
  Assets.xcassets/                  # AppIcon (1024x1024)
  Models/DataModels.swift           # Reading, MetricDef, AlertRule, AppSetting
  Services/
    OcrService.swift                # Vision OCR + label matching
    ReadingStore.swift              # SwiftData CRUD + baseline
    AlertService.swift              # edge-triggered notifications (testable sender)
    PDFReportService.swift          # PDF generation
    SeedData.swift                  # default metrics + rules
    SharedImageInbox.swift          # consume Share Extension image
  ViewModels/ScanConfirmationViewModel.swift
  Views/
    ContentView.swift               # 4 tabs + shared-image intake
    DashboardView.swift
    ScanConfirmationView.swift
    ChartsHomeView.swift
    ReadingChartView.swift
    SettingsView.swift
    AddAlertRuleView.swift
    ManualEntryView.swift
    OnboardingView.swift
  Shared/AppGroup.swift             # App Group snapshot for widget
  Widget/                           # WidgetKit extension
  ShareExtension/                   # Share extension
ScanGaugeAppTests/
  AlertServiceTests.swift
  OcrServiceTests.swift
  ReadingStoreTests.swift
docs/superpowers/specs/            # design + implementation plan
```

## Sample data used to verify OCR

From `IMG_6248.HEIC` (tab 1):

| Metric | Value |
|---|---|
| Boost Pressure | -9.4 |
| Manifold Pressure | 5.1 |
| Coolant Temp | 105 |
| Fuel Rail Pres | 880 |
| Ambient Temp | 30 |
| Barometric Pres | 14.50 |
| Engine RPM | 748 |
| Intake Temp | 46 |
| Fuel Flow | 1.37 |
