import Foundation
import SwiftUI
import SwiftData
import WidgetKit

/// Manual entry form for when a photo can't be parsed by OCR.
struct ManualEntryView: View {
    @Environment(\.modelContext) private var modelContext
    @Environment(\.dismiss) private var dismiss

    @Query(sort: \MetricDef.name) private var metrics: [MetricDef]

    @State private var selectedMetric = ""
    @State private var valueText = ""
    @State private var notes = ""
    @State private var screenTab = 1
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            Form {
                Section("Reading") {
                    Picker("Metric", selection: $selectedMetric) {
                        ForEach(metrics) { metric in
                            Text(metric.name).tag(metric.name)
                        }
                    }

                    TextField("Value", text: $valueText)
                        .keyboardType(.decimalPad)

                    Picker("Screen Tab", selection: $screenTab) {
                        ForEach(1...3, id: \.self) { tab in
                            Text("Tab \(tab)").tag(tab)
                        }
                    }
                    .pickerStyle(.segmented)
                }

                Section("Notes") {
                    TextField("Optional note", text: $notes, axis: .vertical)
                        .lineLimit(2...4)
                }

                if let errorMessage {
                    Section {
                        Text(errorMessage).foregroundStyle(.red)
                    }
                }
            }
            .navigationTitle("Manual Entry")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save() }
                        .disabled(selectedMetric.isEmpty || Double(valueText) == nil)
                }
            }
            .onAppear {
                if selectedMetric.isEmpty, let first = metrics.first {
                    selectedMetric = first.name
                }
            }
        }
    }

    private func save() {
        guard let value = Double(valueText) else {
            errorMessage = "Enter a valid number."
            return
        }
        guard !selectedMetric.isEmpty else {
            errorMessage = "Pick a metric."
            return
        }

        let viewModel = ScanConfirmationViewModel(modelContext: modelContext)
        let reading = Reading(
            metric: selectedMetric,
            value: value,
            source: .manual,
            screenTab: screenTab,
            notes: notes.isEmpty ? nil : notes
        )

        do {
            try viewModel.saveReading(reading)
            AppGroup.updateLatestValues([selectedMetric: value])
            WidgetCenter.shared.reloadAllTimelines()
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
