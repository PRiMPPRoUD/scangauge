import Foundation
import SwiftUI
import SwiftData

/// Home dashboard: latest value per metric, grouped by screen tab.
struct DashboardView: View {
    @Query(sort: \Reading.timestamp, order: .reverse) private var readings: [Reading]
    @Query(sort: \MetricDef.name) private var metrics: [MetricDef]

    @State private var showingManualEntry = false

    /// Latest reading per metric name.
    private var latestByMetric: [String: Reading] {
        var result: [String: Reading] = [:]
        for reading in readings where result[reading.metric] == nil {
            result[reading.metric] = reading
        }
        return result
    }

    var body: some View {
        NavigationStack {
            Group {
                if readings.isEmpty {
                    ContentUnavailableView(
                        "No readings yet",
                        systemImage: "gauge",
                        description: Text("Tap Scan to add your first photo.")
                    )
                } else {
                    List {
                        ForEach(metrics) { metric in
                            if let reading = latestByMetric[metric.name] {
                                NavigationLink {
                                    ReadingChartView(metric: metric.name)
                                } label: {
                                    row(metric: metric, reading: reading)
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle("Dashboard")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        showingManualEntry = true
                    } label: {
                        Image(systemName: "square.and.pencil")
                    }
                }
            }
            .sheet(isPresented: $showingManualEntry) {
                ManualEntryView()
            }
        }
    }

    private func row(metric: MetricDef, reading: Reading) -> some View {
        HStack(spacing: 12) {
            Image(systemName: metric.iconName)
                .foregroundStyle(.white)
                .frame(width: 34, height: 34)
                .background(Color(hex: metric.colorHex) ?? .blue)
                .clipShape(RoundedRectangle(cornerRadius: 8))

            VStack(alignment: .leading) {
                Text(metric.name).font(.headline)
                Text(reading.timestamp, style: .relative)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Spacer()

            Text("\(reading.value, specifier: "%.1f")")
                .font(.title3.monospacedDigit())
                .bold()
            Text(metric.unit)
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(.vertical, 2)
    }
}

extension Color {
    /// Create a Color from a "#RRGGBB" hex string.
    init?(hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        guard cleaned.count == 6 else { return nil }
        var value: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&value)
        let r = Double((value >> 16) & 0xFF) / 255
        let g = Double((value >> 8) & 0xFF) / 255
        let b = Double(value & 0xFF) / 255
        self.init(red: r, green: g, blue: b)
    }
}
