import UIKit
import UniformTypeIdentifiers

/// Share extension: accepts an image from Photos/other apps, saves it into the
/// App Group container, then tells the user to open ScanGauge to review it.
final class ShareViewController: UIViewController {

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        handleSharedItems()
    }

    private func handleSharedItems() {
        guard let extensionItems = extensionContext?.inputItems as? [NSExtensionItem] else {
            finish()
            return
        }

        for item in extensionItems {
            guard let attachments = item.attachments else { continue }
            for provider in attachments where provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                provider.loadItem(forTypeIdentifier: UTType.image.identifier, options: nil) { [weak self] data, error in
                    guard let self else { return }
                    if let url = data as? URL,
                       let imageData = try? Data(contentsOf: url) {
                        self.save(imageData)
                    } else if let image = data as? UIImage,
                              let imageData = image.jpegData(compressionQuality: 0.9) {
                        self.save(imageData)
                    }
                    DispatchQueue.main.async {
                        self.showSavedAlert()
                    }
                }
                return
            }
        }

        finish()
    }

    private func save(_ data: Data) {
        guard let container = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: "group.com.primp.scangauge"
        ) else { return }
        let url = container.appendingPathComponent("shared_image.jpg")
        try? data.write(to: url)
    }

    private func showSavedAlert() {
        let alert = UIAlertController(
            title: "Saved to ScanGauge",
            message: "Open the ScanGauge app to review the photo.",
            preferredStyle: .alert
        )
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak self] _ in
            self?.finish()
        })
        present(alert, animated: true)
    }

    private func finish() {
        extensionContext?.completeRequest(returningItems: nil)
    }
}
