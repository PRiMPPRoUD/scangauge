import XCTest
import SwiftData
@testable import ScanGaugeApp

final class ReadingStoreTests: XCTestCase {

    private func makeContext() throws -> ModelContext {
        let configuration = ModelConfiguration(isStoredInMemoryOnly: true)
        let container = try ModelContainer(
            for: Reading.self, MetricDef.self, AlertRule.self, AppSetting.self,
            configurations: configuration
        )
        return ModelContext(container)
    }

    func testBaselineIsMostRecentReading() throws {
        let context = try makeContext()
        let store = ReadingStore(modelContext: context)
        let now = Date()

        try store.insert(reading: Reading(
            metric: "Engine RPM", value: 700,
            timestamp: now.addingTimeInterval(-1), source: .manual
        ))
        try store.insert(reading: Reading(
            metric: "Engine RPM", value: 750,
            timestamp: now, source: .manual
        ))

        XCTAssertEqual(store.baselineValue(for: "Engine RPM"), 750.0)
    }

    func testReadingsAreFilteredAndNewestFirst() throws {
        let context = try makeContext()
        let store = ReadingStore(modelContext: context)
        let now = Date()

        try store.insert(reading: Reading(
            metric: "A", value: 1, timestamp: now.addingTimeInterval(-10), source: .manual
        ))
        try store.insert(reading: Reading(
            metric: "A", value: 2, timestamp: now, source: .manual
        ))
        try store.insert(reading: Reading(
            metric: "B", value: 9, timestamp: now, source: .manual
        ))

        let values = try store.readings(for: "A").map(\.value)
        XCTAssertEqual(values, [2.0, 1.0])
    }

    func testDeleteAllRemovesEverything() throws {
        let context = try makeContext()
        let store = ReadingStore(modelContext: context)

        try store.insert(reading: Reading(metric: "A", value: 1, source: .manual))
        try store.insert(reading: Reading(metric: "B", value: 2, source: .manual))
        try store.deleteAll()

        XCTAssertTrue(try store.allReadings().isEmpty)
    }

    func testBaselineIsNilWhenNoReadings() throws {
        let context = try makeContext()
        let store = ReadingStore(modelContext: context)
        XCTAssertNil(store.baselineValue(for: "Engine RPM"))
    }
}
