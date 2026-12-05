import Foundation
import SwiftData

/// Seeds default metric definitions and sample alert rules on first launch.
enum SeedData {

    static func seedIfNeeded(context: ModelContext) {
        do {
            let existing = try context.fetchCount(FetchDescriptor<MetricDef>())
            guard existing == 0 else { return }

            // Tab 1 metrics (from the real ScanGauge 3 screen)
            let tab1: [(String, String, String, String)] = [
                ("Boost Pressure", "psi", "#FF3B30", "gauge"),
                ("Manifold Pressure", "psi", "#FF9500", "gauge.badge.minus"),
                ("Coolant Temp", "°C", "#FF3B30", "thermometer"),
                ("Fuel Rail Pres", "psi", "#AF52DE", "fuelpump"),
                ("Ambient Temp", "°C", "#34C759", "thermometer.sun"),
                ("Barometric Pres", "psi", "#007AFF", "barometer"),
                ("Engine RPM", "RPM", "#FF3B30", "speedometer"),
                ("Intake Temp", "°C", "#34C759", "thermometer.low"),
                ("Fuel Flow", "L/h", "#FF9500", "drop"),
            ]

            for (name, unit, color, icon) in tab1 {
                context.insert(MetricDef(name: name, unit: unit, colorHex: color, iconName: icon))
            }

            // Sample alert rules (edge-triggered)
            context.insert(AlertRule(metric: "Coolant Temp", op: ">", threshold: 105))
            context.insert(AlertRule(metric: "Boost Pressure", op: ">", threshold: 20))
            context.insert(AlertRule(metric: "Engine RPM", op: ">", threshold: 6500))

            try context.save()
        } catch {
            print("Seed error: \(error)")
        }
    }
}
