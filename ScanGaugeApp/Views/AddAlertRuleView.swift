import SwiftUI
import SwiftData

/// Form to add a new alert rule.
struct AddAlertRuleView: View {
    @Environment(\.modelContext) private var modelContext
    @Environment(\.dismiss) private var dismiss

    @Query(sort: \MetricDef.name) private var metrics: [MetricDef]

    @State private var selectedMetric = ""
    @State private var op = ">"
    @State private var threshold = ""
    @State private var isEnabled = true

    private let operators = [">", ">=", "<", "<="]

    var body: some View {
        NavigationStack {
            Form {
                Section("Metric") {
                    Picker("Metric", selection: $selectedMetric) {
                        ForEach(metrics) { m in
                            Text(m.name).tag(m.name)
                        }
                    }
                }

                Section("Condition") {
                    Picker("Operator", selection: $op) {
                        ForEach(operators, id: \.self) { Text($0).tag($0) }
                    }
                    TextField("Threshold", text: $threshold)
                        .keyboardType(.decimalPad)
                    Toggle("Enabled", isOn: $isEnabled)
                }
            }
            .navigationTitle("New Alert Rule")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save() }
                        .disabled(selectedMetric.isEmpty || Double(threshold) == nil)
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
        guard let value = Double(threshold) else { return }
        let rule = AlertRule(
            metric: selectedMetric,
            op: op,
            threshold: value,
            isEnabled: isEnabled
        )
        modelContext.insert(rule)
        try? modelContext.save()
        dismiss()
    }
}
