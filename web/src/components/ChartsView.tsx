import { useEffect, useMemo, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import { useApp } from '../state/AppContext';
import { allReadings } from '../db/readings';
import { allMetrics } from '../db/metrics';
import { multiChartData, type MultiChartData } from '../lib/chart';
import { detectAnomalies } from '../lib/anomaly';
import { formatMetricValue } from '../lib/format';
import type { MetricDef, Reading } from '../types';

export function ChartsView() {
  const { db, revision, settings } = useApp();
  const [readings, setReadings] = useState<Reading[]>([]);
  const [metrics, setMetrics] = useState<MetricDef[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [normalize, setNormalize] = useState(true);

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
        if (current.length > 0) return current;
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

  const hasAnomaly = data.series.some((series) => series.anomalies.some(Boolean));
  const hasPoints = data.series.some((series) => series.raw.some((value) => value !== null));

  const toggleMetric = (name: string) => {
    setSelected((current) => {
      if (current.includes(name)) {
        // Keep at least one series on screen.
        return current.length > 1 ? current.filter((item) => item !== name) : current;
      }
      return [...current, name];
    });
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
              onChange={(event) => setNormalize(event.target.checked)}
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
      data: series.data,
      yAxisID: normalize ? 'y' : `y${index}`,
      borderColor: series.color,
      backgroundColor: `${series.color}26`,
      tension: 0.35,
      spanGaps: true,
      fill: data.series.length === 1,
      borderWidth: 2,
      pointRadius: series.anomalies.map((flag) => (flag ? 5 : 2.5)),
      pointBackgroundColor: series.anomalies.map((flag) =>
        flag ? '#ff5a5f' : series.color,
      ),
      pointBorderColor: series.anomalies.map((flag) =>
        flag ? '#ff5a5f' : series.color,
      ),
    }));

    const scales: Record<string, unknown> = {
      x: { ticks: { color: '#93a3c4' }, grid: { color: '#24314d' } },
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
      data: { labels: data.labels, datasets },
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
              label: (context: { datasetIndex: number; dataIndex: number }) => {
                const series = data.series[context.datasetIndex];
                const raw = series?.raw[context.dataIndex];
                if (!series || raw === null || raw === undefined) return '';
                const unit = units[series.metric];
                const base = `${series.metric}: ${formatMetricValue(series.metric, raw)}${
                  unit ? ` ${unit}` : ''
                }`;
                const reason = series.reasons[context.dataIndex];
                return series.anomalies[context.dataIndex] && reason
                  ? `${base} — ${reason}`
                  : base;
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
