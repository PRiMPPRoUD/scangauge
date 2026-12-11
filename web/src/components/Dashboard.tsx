import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { allReadings, updateReadingValue } from '../db/readings';
import { allMetrics } from '../db/metrics';
import { latestPerMetricFromList } from '../lib/readings';
import { formatMetricValue } from '../lib/format';
import { parseNumber } from '../lib/parse';
import { detectAnomalies, readingKey } from '../lib/anomaly';
import { AnomalyCard } from './AnomalyCard';
import type { MetricDef, Reading } from '../types';

/** Only Boost Pressure can be negative; its minus sign stays fixed while editing. */
const SIGNED_METRIC = 'Boost Pressure';

export function Dashboard({
  onAddPhoto,
  onManualEntry,
}: {
  onAddPhoto: () => void;
  onManualEntry: () => void;
}) {
  const { db, revision, settings, refresh } = useApp();
  const [readings, setReadings] = useState<Reading[]>([]);
  const [metrics, setMetrics] = useState<MetricDef[]>([]);
  const [editingMetric, setEditingMetric] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  // Guards against Enter/Escape followed by the input's blur firing twice.
  const finishedRef = useRef(false);

  const startEdit = (reading: Reading) => {
    finishedRef.current = false;
    setDraft('');
    setEditingMetric(reading.metric);
  };

  const cancelEdit = () => {
    finishedRef.current = true;
    setEditingMetric(null);
  };

  const commitEdit = async (reading: Reading) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setEditingMetric(null);
    const parsed = parseNumber(draft);
    if (parsed === null || reading.id === undefined) return;
    const value =
      reading.metric === SIGNED_METRIC ? -Math.abs(parsed) : parsed;
    await updateReadingValue(db, reading.id, value);
    refresh();
  };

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
  const anomalies = useMemo(
    () =>
      settings.anomalyDetection
        ? detectAnomalies(readings, settings.anomalySensitivity)
        : new Map(),
    [readings, settings.anomalyDetection, settings.anomalySensitivity],
  );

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
          const unusual = anomalies.has(readingKey(reading));
          return (
            <div className="card reading" key={metric.name}>
              <div>
                <div className="metric-line">
                  <div className="metric-name">{metric.name}</div>
                  {unusual && <span className="badge warn">Unusual</span>}
                </div>
                <div className="muted">Tab {reading.screenTab}</div>
              </div>
              {editingMetric === metric.name ? (
                <div className="value-edit">
                  {metric.name === SIGNED_METRIC && (
                    <span className="sign-prefix" aria-hidden="true">
                      −
                    </span>
                  )}
                  <input
                    aria-label={`${metric.name} value`}
                    inputMode="decimal"
                    autoFocus
                    placeholder={formatMetricValue(
                      reading.metric,
                      reading.metric === SIGNED_METRIC
                        ? Math.abs(reading.value)
                        : reading.value,
                    )}
                    value={draft}
                    onChange={(event) =>
                      setDraft(event.target.value.replace(/-/g, ''))
                    }
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void commitEdit(reading);
                      } else if (event.key === 'Escape') {
                        event.preventDefault();
                        cancelEdit();
                      }
                    }}
                    onBlur={() => void commitEdit(reading)}
                  />
                  <span className="unit">{metric.unit}</span>
                </div>
              ) : (
                <button
                  type="button"
                  className="value value-button"
                  aria-label={`Edit ${metric.name} value`}
                  onClick={() => startEdit(reading)}
                >
                  {formatMetricValue(reading.metric, reading.value)}{' '}
                  <span className="unit">{metric.unit}</span>{' '}
                  <span className="edit-hint" aria-hidden="true">
                    ✎
                  </span>
                </button>
              )}
            </div>
          );
        })}
      </div>

      <AnomalyCard readings={readings} />
    </div>
  );
}
