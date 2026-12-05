import Foundation
import SwiftUI
import PhotosUI
import SwiftData
import UIKit
import WidgetKit

/// Capture a photo, run OCR, let user map each number to a metric, then save readings.
/// Can be opened with an `initialImage` (e.g. from the Share Extension).
struct ScanConfirmationView: View {
    @Environment(\.modelContext) private var modelContext
    @Environment(\.dismiss) private var dismiss

    let initialImage: UIImage?

    @State private var selectedImage: PhotosPickerItem?
    @State private var image: UIImage?
    @State private var candidates: [OcrCandidate] = []
    @State private var showingPicker = false
    @State private var isLoading = false
    @State private var screenTabSelection: Int = 1 // 1, 2, or 3
    @State private var metricSelection: [UUID: String] = [:] // candidate.id -> metric name

    let defaultMetrics = ["Engine RPM", "Coolant Temp", "Boost Pressure",
                          "Manifold Pressure", "Fuel Rail Pres", "Ambient Temp",
                          "Barometric Pres", "Intake Temp", "Fuel Flow"]

    init(initialImage: UIImage? = nil) {
        self.initialImage = initialImage
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFit()
                        .frame(maxHeight: 300)
                        .cornerRadius(12)
                        .shadow(radius: 4)
                } else {
                    ContentUnavailableView("No photo", systemImage: "camera")
                }

                Picker("Screen Tab", selection: $screenTabSelection) {
                    ForEach(1...3, id: \.self) { tab in
                        Text("Tab \(tab)").tag(tab)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal)

                if isLoading {
                    ProgressView("Reading gauge…")
                } else if candidates.isEmpty {
                    Button {
                        showingPicker = true
                    } label: {
                        Label("Add Photo", systemImage: "camera")
                            .frame(maxWidth: .infinity)
                            .padding()
                            .background(Color.blue.opacity(0.2))
                            .cornerRadius(10)
                    }
                    .padding(.horizontal)
                } else {
                    List(candidates) { candidate in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(candidate.label.isEmpty ? "Detected value" : candidate.label)
                                    .font(.headline)
                                Text("\(candidate.value, specifier: "%.2f")")
                                    .font(.title2)
                                    .foregroundStyle(.blue)
                            }
                            Spacer()
                            Picker("Metric", selection: Binding(
                                get: { metricSelection[candidate.id] ?? "" },
                                set: { metricSelection[candidate.id] = $0 }
                            )) {
                                Text("Select…").tag("")
                                ForEach(defaultMetrics, id: \.self) { m in
                                    Text(m).tag(m)
                                }
                            } label: {
                                EmptyView()
                            }
                            .pickerStyle(.menu)
                        }
                    }
                    .frame(maxHeight: 300)

                    Button {
                        saveReadings()
                    } label: {
                        Label("Save Readings", systemImage: "checkmark.circle")
                            .frame(maxWidth: .infinity)
                            .padding()
                            .background(Color.green.opacity(0.2))
                            .cornerRadius(10)
                    }
                    .padding(.horizontal)
                    .disabled(metricSelection.values.filter { !$0.isEmpty }.isEmpty)
                }

                Spacer()
            }
            .navigationTitle("Scan Gauge")
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button {
                        showingPicker = true
                    } label: {
                        Image(systemName: "camera")
                    }
                }
            }
            .photosPicker(isPresented: $showingPicker, selection: $selectedImage, matching: .images)
            .onChange(of: selectedImage) { _, newItem in
                Task { await loadImage(from: newItem) }
            }
            .onAppear {
                if let initialImage, image == nil {
                    Task { await process(initialImage) }
                }
            }
        }
    }

    // MARK: - Private

    private func loadImage(from item: PhotosPickerItem?) async {
        guard let item else { return }
        do {
            if let data = try await item.loadTransferable(type: Data.self),
               let uiImage = UIImage(data: data) {
                await process(uiImage)
            }
        } catch {
            print("OCR error: \(error)")
        }
    }

    private func process(_ uiImage: UIImage) async {
        isLoading = true
        self.image = uiImage
        defer { isLoading = false }

        do {
            let cands = try await OcrService.extractCandidates(
                from: uiImage,
                screenTab: screenTabSelection
            )
            self.candidates = cands
            for c in cands where metricSelection[c.id] == nil {
                metricSelection[c.id] = bestMatchingMetric(for: c.label)
            }
        } catch {
            print("OCR error: \(error)")
        }
    }

    private func bestMatchingMetric(for label: String) -> String {
        let l = label.lowercased()
        for m in defaultMetrics {
            if l.contains(m.lowercased()) || m.lowercased().contains(l) {
                return m
            }
        }
        return ""
    }

    private func saveReadings() {
        guard image != nil else { return }
        let assetID = UUID().uuidString // placeholder for PHAsset ID
        let viewModel = ScanConfirmationViewModel(modelContext: modelContext)

        do {
            for candidate in candidates {
                guard let metric = metricSelection[candidate.id], !metric.isEmpty else { continue }
                let reading = Reading(
                    metric: metric,
                    value: candidate.value,
                    source: .photo,
                    photoAssetID: assetID,
                    screenTab: candidate.screenTab ?? screenTabSelection,
                    notes: nil
                )
                try viewModel.saveReading(reading)
                AppGroup.updateLatestValues([metric: candidate.value])
            }
            WidgetCenter.shared.reloadAllTimelines()

            // Reset state
            self.image = nil
            self.candidates = []
            self.metricSelection = [:]
            dismiss()
        } catch {
            print("Save error: \(error)")
        }
    }
}
