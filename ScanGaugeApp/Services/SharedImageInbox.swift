import Foundation
import UIKit

/// Reads an image dropped into the App Group by the Share Extension.
enum SharedImageInbox {
    static let fileName = "shared_image.jpg"

    private static var containerURL: URL? {
        FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: AppGroup.suiteName
        )
    }

    static var hasPendingImage: Bool {
        guard let containerURL else { return false }
        let url = containerURL.appendingPathComponent(fileName)
        return FileManager.default.fileExists(atPath: url.path)
    }

    /// Loads and removes the pending shared image, if any.
    static func consume() -> UIImage? {
        guard let containerURL else { return nil }
        let url = containerURL.appendingPathComponent(fileName)
        guard let data = try? Data(contentsOf: url),
              let image = UIImage(data: data) else { return nil }
        try? FileManager.default.removeItem(at: url)
        return image
    }
}
