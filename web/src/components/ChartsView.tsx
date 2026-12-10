import { useEffect, useMemo, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import { useApp } from '../state/AppContext';
import { allReadings } from '../db/readings';
import { allMetrics } from '../db/metrics';
import { chartPoints, type ChartPoint } from '../lib/chart';
import { detectAnomalies } from '../lib/anomaly';
import type { MetricDef, Reading } from '../types';

export function ChartsView() {
  const { db, revision, settings } = useApp();
  const [readings, setReadings] = useState<Reading[]>([]);
  const [metrics, setMetrics] = useState<MetricDef[]>([]);
  const [selected, setSelected] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [loadedReadings, loadedMetrics] = await Promise.all([
        allReadings(db),
        allMetrics(db),
      ]);
      if (cancelled) return;
      setReadings(loadedReadings);
      setMetrics(loadedMetrics);
      setSelected(
        (current) =>
          current ||
          loadedMetrics.find((metric) =>
            loadedReadings.some((reading) => reading.metric === metric.name),
          )?.name ||
          loadedMetrics[0]?.name ||
          '',
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [db, revision]);

  const anomalies = useMemo(
    () =>
      settings.anomalyDetection
        ? detectAnomalies(readings, settings.anomalySensitivity)
        : new Map(),
    [readings, settings.anomalyDetection, settings.anomalySensitivity],
  );

  const points = useMemo(
    () =>
      chartPoints(
        readings.filter((reading) => reading.metric === selected),
        30,
        anomalies,
      ),
    [readings, selected, anomalies],
  );

  const hasAnomaly = points.some((point) => point.anomaly);

  return (
    <div className="page">
      <h1>Charts</h1>

      {metrics.length === 0 ? (
        <p className="muted">No data yet</p>
      ) : (
        <>
          <div className="metric-picker">
            {metrics.map((metric) => (
              <button
                key={metric.name}
                className={metric.name === selected ? 'chip active' : 'chip'}
                onClick={() => setSelected(metric.name)}
              >
                {metric.name}
              </button>
            ))}
          </div>

          <div className="card chart-card">
            {points.length === 0 ? (
              <p className="muted">No data yet</p>
            ) : (
              <ChartCanvas label={`${selected} chart`} points={points} />
            )}
          </div>
          {hasAnomaly && (
            <p className="muted chart-caption">Red dots are unusual readings.</p>
          )}
        </>
      )}
    </div>
  );
}

function ChartCanvas({ label, points }: { label: string; points: ChartPoint[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const chart = new Chart(canvasRef.current, {
      type: 'line',
      data: {
        labels: points.map((point) => point.x),
        datasets: [
          {
            label,
            data: points.map((point) => point.y),
            borderColor: '#4d8dff',
            backgroundColor: 'rgba(77, 141, 255, 0.15)',
            tension: 0.3,
            fill: true,
            pointRadius: points.map((point) => (point.anomaly ? 5 : 2)),
            pointBackgroundColor: points.map((point) =>
              point.anomaly ? '#ff5a5f' : '#4d8dff',
            ),
            pointBorderColor: points.map((point) =>
              point.anomaly ? '#ff5a5f' : '#4d8dff',
            ),
          },
        ],
      },
      options: {
        animation: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (context) => {
                const point = points[context.dataIndex];
                const base = `${label}: ${context.formattedValue}`;
                return point?.anomaly && point.reason
                  ? `${base} — ${point.reason}`
                  : base;
              },
            },
          },
        },
        scales: {
          x: { ticks: { color: '#93a3c4' }, grid: { color: '#24314d' } },
          y: { ticks: { color: '#93a3c4' }, grid: { color: '#24314d' } },
        },
      },
    });
    return () => chart.destroy();
  }, [label, points]);

  return <canvas ref={canvasRef} role="img" aria-label={label} />;
}
