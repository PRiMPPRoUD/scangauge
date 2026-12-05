import WidgetKit
import SwiftUI

struct ScanGaugeEntry: TimelineEntry {
    let date: Date
    let values: [String: Double]
}

struct ScanGaugeProvider: TimelineProvider {
    func placeholder(in context: Context) -> ScanGaugeEntry {
        ScanGaugeEntry(date: Date(), values: ["Engine RPM": 748, "Coolant Temp": 105])
    }

    func getSnapshot(in context: Context, completion: @escaping (ScanGaugeEntry) -> Void) {
        let entry = ScanGaugeEntry(
            date: Date(),
            values: AppGroup.defaults.dictionary(forKey: AppGroup.latestValuesKey) as? [String: Double] ?? [:]
        )
        completion(entry)
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<ScanGaugeEntry>) -> Void) {
        var entries: [ScanGaugeEntry] = []
        let currentDate = Date()
        for hourOffset in 0..<5 {
            let entryDate = Calendar.current.date(byAdding: .hour, value: hourOffset, to: currentDate)!
            let entry = ScanGaugeEntry(
                date: entryDate,
                values: AppGroup.defaults.dictionary(forKey: AppGroup.latestValuesKey) as? [String: Double] ?? [:]
            )
            entries.append(entry)
        }
        let timeline = Timeline(entries: entries, policy: .atEnd)
        completion(timeline)
    }
}

struct ScanGaugeWidgetEntryView: View {
    var entry: ScanGaugeEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("ScanGauge").font(.headline).bold()
            if entry.values.isEmpty {
                Text("No data yet").foregroundColor(.secondary)
            } else {
                ForEach(Array(entry.values.keys.prefix(3)), id: \.self) { metric in
                    if let value = entry.values[metric] {
                        Text("\(metric): \(value, specifier: "%.1f")").font(.subheadline)
                    }
                }
            }
        }
        .padding()
    }
}

struct ScanGaugeWidget: Widget {
    let kind: String = "ScanGaugeWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: ScanGaugeProvider()) { entry in
            ScanGaugeWidgetEntryView(entry: entry)
        }
        .configurationDisplayName("ScanGauge Widget")
        .description("Show latest gauge readings")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

#Preview(as: .systemSmall) {
    ScanGaugeWidget()
} timeline: {
    ScanGaugeEntry(date: .now, values: ["Engine RPM": 748, "Coolant Temp": 105, "Fuel Flow": 1.37])
}
