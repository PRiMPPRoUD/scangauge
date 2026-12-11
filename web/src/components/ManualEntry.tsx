import { useEffect, useState } from 'react';
import { useApp } from '../state/AppContext';
import { allMetrics } from '../db/metrics';
import { saveReadingWithAlerts } from '../lib/saveReading';
import { showAlertNotification, showAnomalyNotification } from '../lib/notifications';
import type { MetricDef, ScreenTab } from '../types';

const TABS: ScreenTab[] = [1, 2, 3];

export function ManualEntry({ onClose }: { onClose: () => void }) {
  const { db, refresh } = useApp();
  const [metrics, setMetrics] = useState<MetricDef[]>([]);
  const [metric, setMetric] = useState('');
  const [value, setValue] = useState('');
  const [tab, setTab] = useState<ScreenTab>(1);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    allMetrics(db).then((loaded) => {
      if (cancelled) return;
      setMetrics(loaded);
      setMetric((current) => current || loaded[0]?.name || '');
    });
    return () => {
      cancelled = true;
    };
  }, [db]);

  const save = async () => {
    const parsed = Number(value);
    if (value.trim() === '' || !Number.isFinite(parsed)) {
      setError('Enter a valid number');
      return;
    }
    if (!metric) {
      setError('Choose a metric');
      return;
    }

    setSaving(true);
    setError('');

    // Boost Pressure is entered as a magnitude and stored negative, like a scan.
    const storedValue = metric === 'Boost Pressure' ? -Math.abs(parsed) : parsed;

    const { firedAlerts, anomaly } = await saveReadingWithAlerts(db, {
      metric,
      value: storedValue,
      timestamp: Date.now(),
      source: 'manual',
      screenTab: tab,
      notes: notes.trim() || undefined,
    });

    if (anomaly) {
      showAnomalyNotification(metric, storedValue, anomaly.reason ?? 'Unusual reading');
    }

    for (const alert of firedAlerts) {
      showAlertNotification(alert.rule.metric, alert.value, alert.rule);
    }

    refresh();
    onClose();
  };

  if (metrics.length === 0) {
    return (
      <div className="page">
        <h1>Manual Entry</h1>
        <p className="muted">Loading metrics…</p>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Manual Entry</h1>

      <div className="form">
        <label>
          Metric
          <select
            aria-label="Metric"
            value={metric}
            onChange={(event) => setMetric(event.target.value)}
          >
            {metrics.map((item) => (
              <option key={item.name} value={item.name}>
                {item.name}
              </option>
            ))}
          </select>
        </label>

        <label>
          Value
          <input
            aria-label="Value"
            inputMode="decimal"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>

        <div className="segmented" role="group" aria-label="Screen tab">
          {TABS.map((item) => (
            <button
              key={item}
              type="button"
              className={item === tab ? 'active' : ''}
              onClick={() => setTab(item)}
            >
              Tab {item}
            </button>
          ))}
        </div>

        <label>
          Notes
          <textarea
            aria-label="Notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>

        {error && <p className="error">{error}</p>}

        <div className="row">
          <button className="primary" onClick={save} disabled={saving}>
            Save
          </button>
          <button onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
