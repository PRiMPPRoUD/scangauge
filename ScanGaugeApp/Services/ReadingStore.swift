import Foundation
import SwiftData

final class ReadingStore {
    let modelContext: ModelContext

    init(modelContext: ModelContext) {
        self.modelContext = modelContext
    }

    // MARK: - Insert

    func insert(reading: Reading) throws {
        modelContext.insert(reading)
        try modelContext.save()
    }

    // MARK: - Fetch

    func readings(for metric: String, limit: Int? = nil) throws -> [Reading] {
        var descriptor = FetchDescriptor<Reading>(
            predicate: #Predicate { $0.metric == metric },
            sortBy: [SortDescriptor(\Reading.timestamp, order: .reverse)]
        )
        if let limit { descriptor.fetchLimit = limit }
        return try modelContext.fetch(descriptor)
    }

    func allReadings(sortedBy dateDescending: Bool = true) throws -> [Reading] {
        var descriptor = FetchDescriptor<Reading>(
            sortBy: [SortDescriptor(\Reading.timestamp, order: dateDescending ? .reverse : .forward)]
        )
        return try modelContext.fetch(descriptor)
    }

    func readings(after date: Date) throws -> [Reading] {
        let descriptor = FetchDescriptor<Reading>(
            predicate: #Predicate { $0.timestamp > date }
        )
        return try modelContext.fetch(descriptor)
    }

    // MARK: - Baseline

    /// The most recent reading value for a metric (the baseline).
    func baselineValue(for metric: String) -> Double? {
        do {
            let recent = try readings(for: metric, limit: 1)
            return recent.first?.value
        } catch {
            print("Baseline fetch error: \(error)")
            return nil
        }
    }

    // MARK: - Delete

    func delete(_ reading: Reading) throws {
        modelContext.delete(reading)
        try modelContext.save()
    }

    func deleteAll() throws {
        let all = try modelContext.fetch(FetchDescriptor<Reading>())
        for reading in all { modelContext.delete(reading) }
        try modelContext.save()
    }
}
