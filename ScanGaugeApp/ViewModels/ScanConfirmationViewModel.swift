import Combine
import Foundation
import SwiftData

final class ScanConfirmationViewModel: ObservableObject {
    @Published var alertActive: Bool = false

    private let modelContext: ModelContext
    private let readingStore: ReadingStore
    private let alertService: AlertService

    init(modelContext: ModelContext) {
        self.modelContext = modelContext
        self.readingStore = ReadingStore(modelContext: modelContext)
        self.alertService = AlertService.shared
    }

    /// Save a reading, then evaluate any matching alert rules.
    @discardableResult
    func saveReading(_ reading: Reading) throws -> Bool {
        let baseline = readingStore.baselineValue(for: reading.metric)
        try readingStore.insert(reading: reading)

        let rules = try fetchAlertRules()
        let fired = alertService.evaluate(reading: reading, rules: rules, baseline: baseline)
        // Persist the edge-trigger state stored on each rule.
        try modelContext.save()
        if fired { alertActive = true }
        return fired
    }

    private func fetchAlertRules() throws -> [AlertRule] {
        try modelContext.fetch(FetchDescriptor<AlertRule>())
    }
}
