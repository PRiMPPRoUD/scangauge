import SwiftUI
import SwiftData

/// Lets the user pick a metric to view its trend chart.
struct ChartsHomeView: View {
    @Query(sort: \MetricDef.name) private var metrics: [MetricDef]
    @Query(sort: \Reading.timestamp, order: .reverse) private var readings: [Reading]

    private var metricsWithData: [MetricDef] {
        let names = Set(readings.map(\.metric))
        return metrics.filter { names.contains($0.name) }
    }

    var body: some View {
        NavigationStack {
            Group {
                if metricsWithData.isEmpty {
                    ContentUnavailableView(
                        "No chart data",
                        systemImage: "chart.xyaxis.line",
                        description: Text("Scan a photo first to build trends.")
                    )
                } else {
                    List(metricsWithData) { metric in
                        NavigationLink {
                            ReadingChartView(metric: metric.name)
                        } label: {
                            HStack {
                                Image(systemName: metric.iconName)
                                    .foregroundStyle(Color(hex: metric.colorHex) ?? .blue)
                                Text(metric.name)
                            }
                        }
                    }
                }
            }
            .navigationTitle("Charts")
        }
    }
}
