import { useState, useEffect } from 'react';
import { subscribeToAlerts, InAppAlert } from '../lib/notifications';

export function AlertBanner() {
  const [alert, setAlert] = useState<InAppAlert | null>(null);

  useEffect(() => {
    subscribeToAlerts(setAlert);
    return () => {
      // Note: subscription is one-time; we assume setAlert is stable
    };
  }, []);

  useEffect(() => {
    if (!alert) return;
    const timer = setTimeout(() => setAlert(null), 10_000);
    return () => clearTimeout(timer);
  }, [alert]);

  if (!alert) return null;

  return (
    <div className="alert-banner" role="alert">
      {alert.kind === 'rule' ? (
        <div>
          <strong>{alert.metric}</strong> = {alert.value.toFixed(1)} ({alert.rule.op}{' '}
          {alert.rule.threshold})
        </div>
      ) : (
        <div>
          <strong>Unusual: {alert.metric}</strong> = {alert.value.toFixed(1)} (
          {alert.reason})
        </div>
      )}
      <button aria-label="Dismiss alert" onClick={() => setAlert(null)}>
        Dismiss
      </button>
    </div>
  );
}
