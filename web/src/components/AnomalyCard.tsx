import { useMemo } from 'react';
import { useApp } from '../state/AppContext';
import {
  MIN_BASELINE_SAMPLES,
  detectAnomalies,
  readingKey,
} from '../lib/anomaly';
import { formatMetricValue } from '../lib/format';
import type { Reading } from '../types';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

interface AnomalyRow {
  reading: Reading;
  reason: string;
}

/**
 * Summarizes unusual saved readings. Anomalies are recomputed from stored
 * history each time this renders, so nothing extra is persisted.
 */
export function AnomalyCard({ readings }: { readings: Reading[] }) {
  const { settings } = useApp();

  const { ready, total, rows } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const reading of readings) {
      counts.set(reading.metric, (counts.get(reading.metric) ?? 0) + 1);
    }

    let readyCount = 0;
    for (const count of counts.values()) {
      if (count >= MIN_BASELINE_SAMPLES) readyCount += 1;
    }

    const anomalies = detectAnomalies(readings, settings.anomalySensitivity);
    const byKey = new Map(readings.map((reading) => [readingKey(reading), reading]));
    const cutoff = Date.now() - THIRTY_DAYS_MS;
    const unusual: AnomalyRow[] = [];

    for (const [key, assessment] of anomalies) {
      const reading = byKey.get(key);
      if (!reading || reading.timestamp < cutoff) continue;
      unusual.push({ reading, reason: assessment.reason ?? 'Unusual reading' });
    }
    unusual.sort((a, b) => b.reading.timestamp - a.reading.timestamp);

    return {
      ready: readyCount,
      total: counts.size,
      rows: unusual.slice(0, 5),
    };
  }, [readings, settings.anomalySensitivity]);

  if (!settings.anomalyDetection) return null;

  return (
    <section className="card anomaly-card">
      <h2>Anomaly watch</h2>
      {ready === 0 ? (
        <>
          <p className="muted">Learning normal ranges…</p>
          <p className="muted">
            {ready} of {total} metrics ready
          </p>
        </>
      ) : rows.length === 0 ? (
        <p className="muted">No unusual readings.</p>
      ) : (
        <ul className="anomaly-list">
          {rows.map(({ reading, reason }) => (
            <li key={readingKey(reading)}>
              <strong>{reading.metric}</strong>{' '}
              {formatMetricValue(reading.metric, reading.value)} — {reason}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
