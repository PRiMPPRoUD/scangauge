import type { AlertRule } from '../types';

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
