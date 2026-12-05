import Foundation

/// Shared UserDefaults via App Group so WidgetKit can read latest values
/// without accessing SwiftData (which WidgetKit cannot use directly).
enum AppGroup {
    static let suiteName = "group.com.primp.scangauge"
    static let defaults = UserDefaults(suiteName: suiteName) ?? .standard

    static let latestValuesKey = "latestValues"

    static var latestValues: [String: Double] {
        get { defaults.dictionary(forKey: latestValuesKey) as? [String: Double] ?? [:] }
        set { defaults.set(newValue, forKey: latestValuesKey) }
    }

    static func updateLatestValues(_ values: [String: Double]) {
        var current = latestValues
        current.merge(values) { $1 }
        latestValues = current
    }
}
