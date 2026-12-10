import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state/AppContext';
import { allReadings } from '../db/readings';
import { allMetrics } from '../db/metrics';
import { latestPerMetricFromList } from '../lib/readings';
import { formatMetricValue } from '../lib/format';
import type { MetricDef, Reading } from '../types';

export function Dashboard({
  onAddPhoto,
  onManualEntry,
}: {
  onAddPhoto: () => void;
  onManualEntry: () => void;
}) {
  const { db, revision } = useApp();
  const [readings, setReadings] = useState<Reading[]>([]);
  const [metrics, setMetrics] = useState<MetricDef[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [loadedReadings, loadedMetrics] = await Promise.all([
        allReadings(db),
        allMetrics(db),
      ]);
      if (!cancelled) {
        setReadings(loadedReadings);
        setMetrics(loadedMetrics);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db, revision]);

  const latest = useMemo(() => latestPerMetricFromList(readings), [readings]);

  if (readings.length === 0) {
    return (
      <div className="page">
        <h1>Dashboard</h1>
        <div className="empty">
          <p>No readings yet</p>
          <p className="muted">Tap Add Photo to scan your gauge screen.</p>
          <div className="row">
            <button className="primary" onClick={onAddPhoto}>
              Add Photo
            </button>
            <button onClick={onManualEntry}>Manual Entry</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Dashboard</h1>
      <div className="row">
        <button className="primary" onClick={onAddPhoto}>
          Add Photo
        </button>
        <button onClick={onManualEntry}>Manual Entry</button>
      </div>

      <div className="list">
        {metrics.map((metric) => {
          const reading = latest[metric.name];
          if (!reading) return null;
          return (
            <div className="card reading" key={metric.name}>
              <div>
                <div className="metric-name">{metric.name}</div>
                <div className="muted">Tab {reading.screenTab}</div>
              </div>
              <div className="value">
                {formatMetricValue(reading.metric, reading.value)}{' '}
                <span className="unit">{metric.unit}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
