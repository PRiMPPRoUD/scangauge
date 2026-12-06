import type { AlertRule } from '../types';

export interface InAppAlert {
  metric: string;
  value: number;
  rule: AlertRule;
}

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
  const alert = { metric, value, rule };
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