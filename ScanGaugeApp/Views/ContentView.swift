import Foundation
import SwiftUI
import SwiftData
import UIKit

struct ContentView: View {
    @Environment(\.modelContext) private var modelContext
    @Environment(\.scenePhase) private var scenePhase

    @State private var sharedImage: UIImage?
    @State private var showingSharedScan = false

    var body: some View {
        TabView {
            DashboardView()
                .tabItem { Label("Dashboard", systemImage: "speedometer") }

            ScanConfirmationView()
                .tabItem { Label("Scan", systemImage: "camera.viewfinder") }

            ChartsHomeView()
                .tabItem { Label("Charts", systemImage: "chart.xyaxis.line") }

            SettingsView()
                .tabItem { Label("Settings", systemImage: "gearshape") }
        }
        .tint(.blue)
        .preferredColorScheme(.dark)
        .onAppear {
            SeedData.seedIfNeeded(context: modelContext)
            checkSharedInbox()
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                checkSharedInbox()
            }
        }
        .sheet(isPresented: $showingSharedScan, onDismiss: { sharedImage = nil }) {
            if let sharedImage {
                ScanConfirmationView(initialImage: sharedImage)
            }
        }
    }

    private func checkSharedInbox() {
        guard !showingSharedScan, sharedImage == nil else { return }
        if let image = SharedImageInbox.consume() {
            sharedImage = image
            showingSharedScan = true
        }
    }
}

#Preview {
    ContentView()
        .modelContainer(for: [Reading.self, MetricDef.self, AlertRule.self, AppSetting.self], inMemory: true)
}
