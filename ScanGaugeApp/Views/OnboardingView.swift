import SwiftUI
import SwiftData

/// First-launch onboarding. Shown until the user taps "Get Started".
struct OnboardingView: View {
    @Environment(\.modelContext) private var modelContext
    @AppStorage("hasCompletedOnboarding") private var hasCompletedOnboarding = false

    @State private var page = 0

    private let pages: [(icon: String, title: String, body: String)] = [
        ("camera.viewfinder", "Capture the Gauge",
         "Snap a photo of your ScanGauge 3 screen. The app reads the numbers for you."),
        ("slider.horizontal.3", "Map the Numbers",
         "Review each detected value and pick which metric it belongs to before saving."),
        ("bell.badge", "Set Alerts",
         "Get one notification when a value crosses your threshold — no repeated spam."),
        ("chart.xyaxis.line", "Watch the Trends",
         "See how each metric changes over time with live charts and a home-screen widget."),
    ]

    var body: some View {
        VStack(spacing: 24) {
            TabView(selection: $page) {
                ForEach(Array(pages.enumerated()), id: \.offset) { index, item in
                    VStack(spacing: 20) {
                        Image(systemName: item.icon)
                            .font(.system(size: 72))
                            .foregroundStyle(.blue)
                        Text(item.title)
                            .font(.largeTitle.bold())
                            .multilineTextAlignment(.center)
                        Text(item.body)
                            .font(.body)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 32)
                    }
                    .tag(index)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .always))

            Button {
                if page < pages.count - 1 {
                    withAnimation { page += 1 }
                } else {
                    completeOnboarding()
                }
            } label: {
                Text(page < pages.count - 1 ? "Next" : "Get Started")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding()
                    .background(Color.blue)
                    .foregroundStyle(.white)
                    .clipShape(RoundedRectangle(cornerRadius: 14))
            }
            .padding(.horizontal, 24)

            Button("Skip") { completeOnboarding() }
                .foregroundStyle(.secondary)
                .padding(.bottom, 8)
        }
        .preferredColorScheme(.dark)
    }

    private func completeOnboarding() {
        // Seed defaults so the app is ready to use.
        SeedData.seedIfNeeded(context: modelContext)
        hasCompletedOnboarding = true
    }
}
