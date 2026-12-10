import type { AlertRule } from '../types';

export type InAppAlert =
  | { kind: 'rule'; metric: string; value: number; rule: AlertRule }
  | { kind: 'anomaly'; metric: string; value: number; reason: string };

type AlertListener = (alert: InAppAlert) => void;
const listeners = new Set<AlertListener>();

/** Subscribe to alerts for the in-app banner. Returns an unsubscribe function. */
export function subscribeToAlerts(listener: AlertListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;

  try {
    const result = await Notification.requestPermission();
    return result === 'granted';
  } catch {
    return false;
  }
}

/**
 * Best-effort OS notification. iOS Safari may not deliver these outside an
 * installed PWA, so callers also show an in-app banner.
 */
export function showAlertNotification(
  metric: string,
  value: number,
  rule: AlertRule,
): void {
  const alert: InAppAlert = { kind: 'rule', metric, value, rule };
  for (const listener of listeners) {
    listener(alert);
  }

  if (typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;

  try {
    new Notification(`Alert: ${metric}`, {
      body: `${metric} = ${value.toFixed(1)} (${rule.op} ${rule.threshold})`,
    });
  } catch {
    // Notifications are optional; never break a save because of them.
  }
}

/**
 * In-app-only notice that a saved value is unusual for this car. OS
 * notifications stay reserved for the user's own threshold rules.
 */
export function showAnomalyNotification(
  metric: string,
  value: number,
  reason: string,
): void {
  const alert: InAppAlert = { kind: 'anomaly', metric, value, reason };
  for (const listener of listeners) {
    listener(alert);
  }
}
