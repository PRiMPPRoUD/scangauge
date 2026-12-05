import Foundation
import SwiftData

/// Source of a reading value.
enum ReadingSource: String, Codable, Sendable {
    case photo   // extracted from a captured image
    case manual  // entered by user
}

/// A single numeric reading with metric, value, timestamp, and source.
@Model
final class Reading {
    var metric: String       // e.g. "Engine RPM"
    var value: Double        // e.g. 748
    var timestamp: Date
    var source: ReadingSource
    var photoAssetID: String?   // PHAsset local identifier when source == .photo
    var screenTab: Int?         // 1, 2, or 3 — which ScanGauge screen this reading came from
    var notes: String?

    init(
        metric: String,
        value: Double,
        timestamp: Date = Date(),
        source: ReadingSource,
        photoAssetID: String? = nil,
        screenTab: Int? = nil,
        notes: String? = nil
    ) {
        self.metric = metric
        self.value = value
        self.timestamp = timestamp
        self.source = source
        self.photoAssetID = photoAssetID
        self.screenTab = screenTab
        self.notes = notes
    }
}

/// User-configured metric definition (name, unit, color, SF Symbol).
@Model
final class MetricDef {
    var name: String   // e.g. "Engine RPM"
    var unit: String   // e.g. "RPM"
    var colorHex: String
    var iconName: String  // SF Symbol name

    init(name: String, unit: String, colorHex: String, iconName: String) {
        self.name = name
        self.unit = unit
        self.colorHex = colorHex
        self.iconName = iconName
    }
}

/// Alert rule for one metric.
@Model
final class AlertRule {
    var metric: String
    var op: String           // ">", "<", ">=", "<="
    var threshold: Double
    var isEnabled: Bool
    /// Persisted edge-trigger state: true while the metric is in alert state.
    /// Saved so relaunching the app does not re-fire the same alert.
    /// Default value keeps SwiftData lightweight migration simple.
    var isAlerted: Bool = false

    init(
        metric: String,
        op: String,
        threshold: Double,
        isEnabled: Bool = true,
        isAlerted: Bool = false
    ) {
        self.metric = metric
        self.op = op
        self.threshold = threshold
        self.isEnabled = isEnabled
        self.isAlerted = isAlerted
    }
}

/// App settings (theme, onboarding state, latest-values snapshot for widget).
@Model
final class AppSetting {
    var key: String
    var value: String

    init(key: String, value: String) {
        self.key = key
        self.value = value
    }
}
