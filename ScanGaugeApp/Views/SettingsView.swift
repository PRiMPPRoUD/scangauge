import Foundation
import SwiftUI
import SwiftData
import UIKit

/// Settings: manage alert rules, theme, and export PDF.
struct SettingsView: View {
    @Environment(\.modelContext) private var modelContext
    @Query(sort: \AlertRule.metric) private var alertRules: [AlertRule]
    @Query private var metrics: [MetricDef]

    @State private var exportURL: URL?
    @State private var showingShare = false
    @State private var showingAddRule = false

    var body: some View {
        NavigationStack {
            List {
                Section("Alert Rules") {
                    ForEach(alertRules) { rule in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(rule.metric).font(.headline)
                                Text("\(rule.op) \(rule.threshold, specifier: "%.1f")")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            Toggle("", isOn: Binding(
                                get: { rule.isEnabled },
                                set: { rule.isEnabled = $0; try? modelContext.save() }
                            ))
                            .labelsHidden()
                        }
                    }
                    .onDelete(perform: deleteRules)

                    Button {
                        showingAddRule = true
                    } label: {
                        Label("Add Rule", systemImage: "plus.circle")
                    }
                }

                Section("Metrics") {
                    ForEach(metrics) { m in
                        HStack {
                            Text(m.name)
                            Spacer()
                            Text(m.unit).foregroundStyle(.secondary)
                        }
                    }
                }

                Section("Export") {
                    Button {
                        exportPDF()
                    } label: {
                        Label("Export PDF Report", systemImage: "doc.richtext")
                    }
                }

                Section("About") {
                    LabeledContent("App", value: "ScanGauge 3")
                    LabeledContent("Version", value: "1.0 (MVP)")
                    LabeledContent("Mode", value: "Dark")
                }
            }
            .navigationTitle("Settings")
            .sheet(isPresented: $showingAddRule) {
                AddAlertRuleView()
            }
            .sheet(isPresented: $showingShare) {
                if let exportURL {
                    ShareSheet(url: exportURL)
                }
            }
        }
    }

    private func deleteRules(at offsets: IndexSet) {
        for index in offsets {
            modelContext.delete(alertRules[index])
        }
        try? modelContext.save()
    }

    private func exportPDF() {
        do {
            let readings = try modelContext.fetch(
                FetchDescriptor<Reading>(sortBy: [SortDescriptor(\Reading.timestamp)])
            )
            let now = Date()
            let start = readings.first?.timestamp ?? now.addingTimeInterval(-7 * 86400)
            if let url = PDFReportService.generate(
                readings: readings,
                dateRange: start...now
            ) {
                exportURL = url
                showingShare = true
            }
        } catch {
            print("Export error: \(error)")
        }
    }
}

/// Simple share sheet wrapper for a file URL.
struct ShareSheet: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}
