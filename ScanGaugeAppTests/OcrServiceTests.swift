import CoreGraphics
import XCTest
@testable import ScanGaugeApp

final class OcrServiceTests: XCTestCase {

    func testParsesIntegersAndDecimals() {
        XCTAssertEqual(OcrService.parseNumber(from: "105"), 105.0)
        XCTAssertEqual(OcrService.parseNumber(from: "-9.4"), -9.4)
        XCTAssertEqual(OcrService.parseNumber(from: "14.50"), 14.50)
        XCTAssertEqual(OcrService.parseNumber(from: "RPM 748"), 748.0)
        XCTAssertEqual(OcrService.parseNumber(from: "1,234"), 1234.0)
    }

    func testRejectsTextWithoutNumbers() {
        XCTAssertNil(OcrService.parseNumber(from: "Coolant Temp"))
        XCTAssertNil(OcrService.parseNumber(from: "ScanGauge III"))
    }

    func testNearestLabelPicksClosestAbove() {
        // Vision coordinates: origin bottom-left, y increases upward.
        let valueBox = CGRect(x: 0.40, y: 0.50, width: 0.10, height: 0.05)
        let items: [(String, CGRect)] = [
            ("Coolant Temp", CGRect(x: 0.38, y: 0.60, width: 0.16, height: 0.04)),
            ("Intake Temp", CGRect(x: 0.38, y: 0.80, width: 0.16, height: 0.04)),
        ]

        XCTAssertEqual(OcrService.nearestLabel(above: valueBox, among: items), "Coolant Temp")
    }

    func testNearestLabelSkipsNumbers() {
        let valueBox = CGRect(x: 0.40, y: 0.50, width: 0.10, height: 0.05)
        let items: [(String, CGRect)] = [
            ("123", CGRect(x: 0.40, y: 0.60, width: 0.10, height: 0.04)),
            ("Engine RPM", CGRect(x: 0.38, y: 0.70, width: 0.16, height: 0.04)),
        ]

        XCTAssertEqual(OcrService.nearestLabel(above: valueBox, among: items), "Engine RPM")
    }

    func testNearestLabelRequiresHorizontalOverlap() {
        let valueBox = CGRect(x: 0.10, y: 0.50, width: 0.10, height: 0.05)
        let items: [(String, CGRect)] = [
            ("Far Right Label", CGRect(x: 0.80, y: 0.60, width: 0.16, height: 0.04)),
        ]

        XCTAssertNil(OcrService.nearestLabel(above: valueBox, among: items))
    }
}
