import XCTest
@testable import ScanGaugeApp

final class AlertServiceTests: XCTestCase {

    private var fired: [(metric: String, value: Double)] = []

    private func makeService() -> AlertService {
        fired = []
        return AlertService(
            sender: { metric, value, _ in
                self.fired.append((metric, value))
            },
            requestPermission: false
        )
    }

    private func rule(_ op: String = ">", _ threshold: Double) -> AlertRule {
        AlertRule(metric: "Coolant Temp", op: op, threshold: threshold)
    }

    private func reading(_ value: Double, metric: String = "Coolant Temp") -> Reading {
        Reading(metric: metric, value: value, source: .manual)
    }

    func testFiresOnceWhenCrossingThreshold() {
        let service = makeService()
        let rules = [rule(">", 105)]

        XCTAssertFalse(service.evaluate(reading: reading(100), rules: rules, baseline: 99))
        XCTAssertTrue(service.evaluate(reading: reading(110), rules: rules, baseline: 100))
        XCTAssertEqual(fired.count, 1)

        // Still above threshold: no repeat notification.
        XCTAssertFalse(service.evaluate(reading: reading(112), rules: rules, baseline: 110))
        XCTAssertEqual(fired.count, 1)
    }

    func testRearmsAfterReturningToNormal() {
        let service = makeService()
        let rules = [rule(">", 105)]

        _ = service.evaluate(reading: reading(110), rules: rules, baseline: 100)
        _ = service.evaluate(reading: reading(100), rules: rules, baseline: 110) // re-arm
        XCTAssertTrue(service.evaluate(reading: reading(111), rules: rules, baseline: 100))

        XCTAssertEqual(fired.count, 2)
    }

    func testNoBaselineDoesNotFire() {
        let service = makeService()
        XCTAssertFalse(service.evaluate(reading: reading(200), rules: [rule(">", 105)], baseline: nil))
        XCTAssertTrue(fired.isEmpty)
    }

    func testDisabledRuleDoesNotFire() {
        let service = makeService()
        let disabled = rule(">", 105)
        disabled.isEnabled = false
        XCTAssertFalse(service.evaluate(reading: reading(200), rules: [disabled], baseline: 100))
        XCTAssertTrue(fired.isEmpty)
    }

    func testAlertStateLivesOnRule() {
        let service = makeService()
        let r = rule(">", 105)

        _ = service.evaluate(reading: reading(110), rules: [r], baseline: 100)
        XCTAssertTrue(r.isAlerted)

        _ = service.evaluate(reading: reading(100), rules: [r], baseline: 110)
        XCTAssertFalse(r.isAlerted)
    }

    func testAlertDoesNotRefireWithFreshService() {
        // Simulates relaunching the app: a new service, but the same rule
        // (reloaded from SwiftData with isAlerted == true).
        let r = rule(">", 105)
        let first = makeService()
        XCTAssertTrue(first.evaluate(reading: reading(110), rules: [r], baseline: 100))

        let second = makeService()
        XCTAssertFalse(second.evaluate(reading: reading(115), rules: [r], baseline: 110))
        XCTAssertTrue(fired.isEmpty)
    }

    func testLessThanOperator() {
        let service = makeService()
        let lowVoltage = AlertRule(metric: "Voltage", op: "<", threshold: 11.5)

        XCTAssertTrue(service.evaluate(
            reading: reading(11.0, metric: "Voltage"),
            rules: [lowVoltage],
            baseline: 12.0
        ))
        XCTAssertEqual(fired.count, 1)
        XCTAssertEqual(fired.first?.metric, "Voltage")
    }
}
