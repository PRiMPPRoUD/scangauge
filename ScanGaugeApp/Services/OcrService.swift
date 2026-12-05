import Foundation
import UIKit
import Vision

/// One candidate number extracted from an image.
struct OcrCandidate: Identifiable, Sendable {
    let id = UUID()
    let label: String   // nearest text label above the number, e.g. "Coolant Temp"
    let value: Double
    let boundingBox: CGRect
    let screenTab: Int? // 1, 2, or 3 if known
}

/// Extracts ScanGauge numbers from an image using Apple Vision.
enum OcrService {

    /// Recognize text blocks and pull out numeric values with their labels.
    static func extractCandidates(from image: UIImage, screenTab: Int? = nil) async throws -> [OcrCandidate] {
        guard let cgImage = image.cgImage else { return [] }

        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false

        let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
        try handler.perform([request])

        let observations = request.results ?? []

        // All recognized text + its box.
        let texts: [(String, CGRect)] = observations.compactMap { obs in
            guard let t = obs.topCandidates(1).first?.string else { return nil }
            return (t, obs.boundingBox)
        }

        var candidates: [OcrCandidate] = []
        for (text, box) in texts {
            guard let value = parseNumber(from: text) else { continue }
            // Skip the small tab numbers (1/2/3) near the bottom edge.
            guard box.maxY > 0.12 else { continue }
            let label = nearestLabel(above: box, among: texts) ?? ""
            candidates.append(
                OcrCandidate(label: label, value: value, boundingBox: box, screenTab: screenTab)
            )
        }

        // Stable reading order: top-to-bottom, left-to-right.
        return candidates.sorted {
            if abs($0.boundingBox.maxY - $1.boundingBox.maxY) > 0.02 {
                return $0.boundingBox.maxY > $1.boundingBox.maxY
            }
            return $0.boundingBox.minX < $1.boundingBox.minX
        }
    }

    // MARK: - Helpers

    static func parseNumber(from text: String) -> Double? {
        let cleaned = text.filter { "0123456789.-".contains($0) }
        guard !cleaned.isEmpty, let value = Double(cleaned) else { return nil }
        return value
    }

    /// Find the nearest non-numeric text block sitting just above `box`
    /// and horizontally overlapping it.
    static func nearestLabel(above box: CGRect, among items: [(String, CGRect)]) -> String? {
        let matches = items.filter { item in
            let (text, b) = item
            guard parseNumber(from: text) == nil else { return false }
            let above = b.minY >= box.maxY - 0.02
            let overlapsX = b.maxX > box.minX && b.minX < box.maxX
            return above && overlapsX
        }
        return matches
            .min { abs($0.1.minY - box.maxY) < abs($1.1.minY - box.maxY) }?
            .0
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
