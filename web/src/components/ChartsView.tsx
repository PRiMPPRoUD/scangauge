import { useEffect, useMemo, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import { useApp } from '../state/AppContext';
import { allReadings } from '../db/readings';
import { allMetrics } from '../db/metrics';
import {
  multiChartData,
  type ChartSeriesPoint,
  type MultiChartData,
} from '../lib/chart';
import { detectAnomalies } from '../lib/anomaly';
import { formatMetricValue } from '../lib/format';
import type { MetricDef, Reading } from '../types';

const STORAGE_KEY = 'scangauge:chart-view';

interface StoredChartView {
  metrics: string[];
  normalize: boolean;
}

function loadStoredChartView(): StoredChartView {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '') as Partial<StoredChartView>;
    return {
      metrics: Array.isArray(parsed.metrics)
        ? parsed.metrics.filter((name): name is string => typeof name === 'string')
        : [],
      normalize: typeof parsed.normalize === 'boolean' ? parsed.normalize : false,
    };
  } catch {
    return { metrics: [], normalize: false };
  }
}

function storeChartView(view: StoredChartView): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(view));
  } catch {
    // Storage can be unavailable (private mode); selection just won't persist.
  }
}

export function ChartsView() {
  const { db, revision, settings } = useApp();
  const [readings, setReadings] = useState<Reading[]>([]);
  const [metrics, setMetrics] = useState<MetricDef[]>([]);
  const [selected, setSelected] = useState<string[]>(() => loadStoredChartView().metrics);
  const [normalize, setNormalize] = useState<boolean>(() => loadStoredChartView().normalize);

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
      setSelected((current) => {
        const known = new Set(loadedMetrics.map((metric) => metric.name));
        const valid = current.filter((name) => known.has(name));
        if (valid.length > 0) return valid;
        const firstWithData = loadedMetrics.find((metric) =>
          loadedReadings.some((reading) => reading.metric === metric.name),
        )?.name;
        return firstWithData ? [firstWithData] : loadedMetrics[0] ? [loadedMetrics[0].name] : [];
      });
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

  const orderedSelected = useMemo(
    () => metrics.map((metric) => metric.name).filter((name) => selected.includes(name)),
    [metrics, selected],
  );

  const data = useMemo(
    () => multiChartData(readings, orderedSelected, 30, anomalies, normalize),
    [readings, orderedSelected, anomalies, normalize],
  );

  const units = useMemo(
    () => Object.fromEntries(metrics.map((metric) => [metric.name, metric.unit])),
    [metrics],
  );

  const hasAnomaly = data.series.some((series) => series.points.some((point) => point.anomaly));
  const hasPoints = data.series.some((series) => series.points.length > 0);

  const applySelection = (next: string[]) => {
    setSelected(next);
    storeChartView({ metrics: next, normalize });
  };

  const toggleMetric = (name: string) => {
    if (selected.includes(name)) {
      // Keep at least one series on screen.
      if (selected.length > 1) applySelection(selected.filter((item) => item !== name));
      return;
    }
    applySelection([...selected, name]);
  };

  const toggleNormalize = (value: boolean) => {
    setNormalize(value);
    storeChartView({ metrics: selected, normalize: value });
  };

  return (
    <div className="page">
      <h1>Charts</h1>

      {metrics.length === 0 ? (
        <p className="muted">No data yet</p>
      ) : (
        <>
          <p className="muted chart-hint">Tap metrics to compare them together.</p>
          <div className="metric-picker">
            {metrics.map((metric) => (
              <button
                key={metric.name}
                className={selected.includes(metric.name) ? 'chip active' : 'chip'}
                aria-pressed={selected.includes(metric.name)}
                onClick={() => toggleMetric(metric.name)}
              >
                {metric.name}
              </button>
            ))}
          </div>

          <label className="checkbox chart-options">
            <input
              type="checkbox"
              aria-label="Normalize scales"
              checked={normalize}
              onChange={(event) => toggleNormalize(event.target.checked)}
            />
            <span>Normalize scales</span>
          </label>

          <div className="card chart-card">
            {hasPoints ? (
              <ChartCanvas
                label={`${orderedSelected.join(', ')} chart`}
                data={data}
                normalize={normalize}
                units={units}
              />
            ) : (
              <p className="muted">No data yet</p>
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

function ChartCanvas({
  label,
  data,
  normalize,
  units,
}: {
  label: string;
  data: MultiChartData;
  normalize: boolean;
  units: Record<string, string>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvasRef.current) return;

    const datasets = data.series.map((series, index) => ({
      label: series.metric,
      // Points carry their real timestamps, so lines connect along actual
      // time even when metrics were scanned at different moments.
      data: series.points,
      yAxisID: normalize ? 'y' : `y${index}`,
      borderColor: series.color,
      backgroundColor: `${series.color}26`,
      tension: 0.35,
      spanGaps: true,
      fill: data.series.length === 1,
      borderWidth: 2,
      pointRadius: series.points.map((point) => (point.anomaly ? 5 : 2.5)),
      pointBackgroundColor: series.points.map((point) =>
        point.anomaly ? '#ff5a5f' : series.color,
      ),
      pointBorderColor: series.points.map((point) =>
        point.anomaly ? '#ff5a5f' : series.color,
      ),
    }));

    const scales: Record<string, unknown> = {
      x: {
        type: 'linear',
        ticks: {
          color: '#93a3c4',
          maxRotation: 45,
          callback: (value: number | string) => new Date(Number(value)).toLocaleDateString(),
        },
        grid: { color: '#24314d' },
      },
    };
    if (normalize) {
      scales.y = {
        min: 0,
        max: 100,
        ticks: { color: '#93a3c4' },
        grid: { color: '#24314d' },
        title: { display: true, text: 'Normalized', color: '#93a3c4' },
      };
    } else {
      data.series.forEach((series, index) => {
        scales[`y${index}`] = {
          position: index % 2 === 0 ? 'left' : 'right',
          ticks: { color: series.color },
          grid: { color: '#24314d', drawOnChartArea: index === 0 },
        };
      });
    }

    const chart = new Chart(canvasRef.current, {
      type: 'line',
      data: { datasets },
      options: {
        animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            display: data.series.length > 1,
            labels: { color: '#93a3c4', boxWidth: 10, usePointStyle: true },
          },
          tooltip: {
            callbacks: {
              label: (context: { datasetIndex: number; raw: unknown }) => {
                const series = data.series[context.datasetIndex];
                const point = context.raw as ChartSeriesPoint | undefined;
                if (!series || !point) return '';
                const unit = units[series.metric];
                const base = `${series.metric}: ${formatMetricValue(series.metric, point.raw)}${
                  unit ? ` ${unit}` : ''
                }`;
                return point.anomaly && point.reason ? `${base} — ${point.reason}` : base;
              },
            },
          },
        },
        scales,
      } as never,
    });
    return () => chart.destroy();
  }, [label, data, normalize, units]);

  return <canvas ref={canvasRef} role="img" aria-label={label} />;
}
