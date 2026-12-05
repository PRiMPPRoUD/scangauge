import Foundation
import SwiftData
import UserNotifications

/// Edge-triggered alert evaluator.
///
/// The "already alerted" state lives on `AlertRule.isAlerted`, so it survives
/// app relaunches (once the model context is saved) and a reading that stays
/// above the threshold does not re-notify.
final class AlertService {

    /// Sends a notification. Injected so unit tests can capture calls.
    typealias NotificationSender = (_ metric: String, _ value: Double, _ rule: AlertRule) -> Void

    static let shared = AlertService()

    private let sender: NotificationSender

    init(
        sender: @escaping NotificationSender = AlertService.systemNotificationSender,
        requestPermission: Bool = true
    ) {
        self.sender = sender
        if requestPermission {
            requestNotificationPermission()
        }
    }

    // MARK: - Permission

    private func requestNotificationPermission() {
        UNUserNotificationCenter.current().requestAuthorization(
            options: [.alert, .sound, .badge]
        ) { _, error in
            if let error = error {
                print("Notification permission error: \(error)")
            }
        }
    }

    // MARK: - Evaluate

    /// Call this whenever a new Reading is saved. Mutates `rule.isAlerted`;
    /// the caller must save the model context afterwards.
    /// Returns true if an alert was fired.
    @discardableResult
    func evaluate(reading: Reading, rules: [AlertRule], baseline: Double?) -> Bool {
        guard let rule = rules.first(where: { $0.metric == reading.metric && $0.isEnabled }) else {
            return false
        }

        guard baseline != nil else {
            // No previous value — nothing to compare yet.
            return false
        }

        let previouslyAlerted = rule.isAlerted
        let nowAlerted = isAlerted(value: reading.value, rule: rule)

        if nowAlerted && !previouslyAlerted {
            // Edge-triggered: just entered alert state.
            rule.isAlerted = true
            sender(reading.metric, reading.value, rule)
            return true
        } else if !nowAlerted && previouslyAlerted {
            // Returned to normal — re-arm.
            rule.isAlerted = false
        }

        return false
    }

    private func isAlerted(value: Double, rule: AlertRule) -> Bool {
        switch rule.op {
        case ">":   return value > rule.threshold
        case "<":   return value < rule.threshold
        case ">=":  return value >= rule.threshold
        case "<=":  return value <= rule.threshold
        default:    return false
        }
    }

    // MARK: - Default notification sender

    static func systemNotificationSender(metric: String, value: Double, rule: AlertRule) {
        let content = UNMutableNotificationContent()
        content.title = "Alert: \(metric)"
        content.body = String(
            format: "%@ = %.1f %@ — exceeds %@ %.1f",
            metric, value, unit(for: metric), rule.op, rule.threshold
        )
        content.sound = .default

        let request = UNNotificationRequest(
            identifier: "alert_\(metric)_\(Date().timeIntervalSince1970)",
            content: content,
            trigger: nil // immediate
        )
        UNUserNotificationCenter.current().add(request)
    }

    static func unit(for metric: String) -> String {
        switch metric {
        case "Engine RPM": return "RPM"
        case "Coolant Temp": return "°C"
        case "Boost Pressure": return "psi"
        case "Manifold Pressure": return "psi"
        case "Fuel Rail Pres": return "psi"
        case "Ambient Temp": return "°C"
        case "Barometric Pres": return "psi"
        case "Intake Temp": return "°C"
        case "Fuel Flow": return "L/h"
        default: return ""
        }
    }
}
