import Foundation
import SwiftUI
import Charts
import SwiftData

/// Shows trend chart for one metric over time.
struct ReadingChartView: View {
    @Environment(\.modelContext) private var modelContext

    let metric: String

    @State private var readings: [Reading] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(metric)
                .font(.title2)
                .bold()

            if readings.isEmpty {
                ContentUnavailableView("No data", systemImage: "chart.line")
            } else {
                Chart(readings) { reading in
                    LineMark(
                        x: .value("Time", reading.timestamp),
                        y: .value(reading.metric, reading.value)
                    )
                    .foregroundStyle(Color.blue)
                }
                .chartXAxis {
                    AxisMarks(values: .automatic) { value in
                        AxisValueLabel {
                            if let date = value.as(Date.self) {
                                Text(date, style: .time)
                            }
                        }
                    }
                }
                .chartYAxis {
                    AxisMarks(values: .automatic) { value in
                        AxisValueLabel {
                            if let double = value.as(Double.self) {
                                Text(double, format: .number)
                            }
                        }
                    }
                }
                .frame(height: 250)
                .padding()
            }

            Spacer()
        }
        .padding()
        .onAppear {
            loadReadings()
        }
    }

    private func loadReadings() {
        do {
            let descriptor = FetchDescriptor<Reading>(
                predicate: #Predicate { $0.metric == metric },
                sortBy: [SortDescriptor(\Reading.timestamp, order: .forward)]
            )
            readings = try modelContext.fetch(descriptor)
        } catch {
            print("Chart fetch error: \(error)")
        }
    }
}

#Preview {
    ReadingChartView(metric: "Engine RPM")
        .modelContainer(for: Reading.self, inMemory: true)
}
