import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { allMetrics, TAB_METRICS } from '../db/metrics';
import { saveReadingWithAlerts } from '../lib/saveReading';
import { showAlertNotification } from '../lib/notifications';
import { downscaleImage, type DownscaledImage } from '../lib/image';
import { scanGauge } from '../lib/ocr';
import { bestMatchingMetric } from '../lib/parse';
import { formatValue } from '../lib/format';
import type { Box, MetricDef, OcrCandidate, ScreenTab } from '../types';

const TABS: ScreenTab[] = [1, 2, 3];

export function ScanView({
  initialTab = 1,
  onSaved,
  onManualEntry,
}: {
  initialTab?: ScreenTab;
  onSaved?: () => void;
  onManualEntry?: () => void;
}) {
  const { db, refresh } = useApp();
  const [tab, setTab] = useState<ScreenTab>(initialTab);
  const [metrics, setMetrics] = useState<MetricDef[]>([]);
  const [preview, setPreview] = useState<DownscaledImage | null>(null);
  const [region, setRegion] = useState<Box | null>(null);
  const [candidates, setCandidates] = useState<OcrCandidate[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<'idle' | 'ocr' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    allMetrics(db).then((loaded) => {
      if (!cancelled) setMetrics(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [db]);

  const tabMetrics = useMemo(() => {
    const allowed = new Set(TAB_METRICS[tab]);
    return metrics.filter((metric) => allowed.has(metric.name));
  }, [metrics, tab]);

  const metricNames = useMemo(
    () => tabMetrics.map((metric) => metric.name),
    [tabMetrics],
  );

  const reset = () => {
    setCandidates([]);
    setMapping({});
    setPreview(null);
    setRegion(null);
    setMessage('');
    setProgress(0);
    setStatus('idle');
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;

    setStatus('ocr');
    setProgress(0);
    setMessage('');
    setCandidates([]);
    setMapping({});
    setRegion(null);

    try {
      const image = await downscaleImage(file);
      setPreview(image);

      const { candidates: found, region: detected } = await scanGauge(
        { blob: image.blob, width: image.width, height: image.height },
        tab,
        setProgress,
      );
      setRegion(detected);

      let names = metricNames;
      if (names.length === 0) {
        const loaded = await allMetrics(db);
        setMetrics(loaded);
        const allowed = new Set(TAB_METRICS[tab]);
        names = loaded
          .filter((metric) => allowed.has(metric.name))
          .map((metric) => metric.name);
      }

      setCandidates(found);
      setMapping(
        Object.fromEntries(
          found.map((candidate) => [
            candidate.id,
            bestMatchingMetric(candidate.label, names),
          ]),
        ),
      );
      setStatus('idle');
      if (found.length === 0) setMessage('No values found');
    } catch (error) {
      setStatus('error');
      setMessage(error instanceof Error ? error.message : 'Could not read that photo');
    }
  };

  const save = async () => {
    const timestamp = Date.now();
    let saved = 0;

    for (const candidate of candidates) {
      const metric = mapping[candidate.id];
      if (!metric) continue;

      const { firedAlerts } = await saveReadingWithAlerts(db, {
        metric,
        value: candidate.value,
        timestamp,
        source: 'photo',
        screenTab: tab,
      });
      for (const alert of firedAlerts) {
        showAlertNotification(alert.rule.metric, alert.value, alert.rule);
      }
      saved += 1;
    }

    if (saved > 0) {
      refresh();
      onSaved?.();
      reset();
      setMessage(`Saved ${saved} reading${saved === 1 ? '' : 's'}`);
    }
  };

  const canSave = candidates.some((candidate) => mapping[candidate.id]);

  return (
    <div className="page">
      <h1>Scan Gauge</h1>

      <div className="segmented" role="group" aria-label="Screen tab">
        {TABS.map((value) => (
          <button
            key={value}
            className={value === tab ? 'active' : ''}
            onClick={() => setTab(value)}
          >
            Tab {value}
          </button>
        ))}
      </div>

      <label className="file-button" htmlFor="gauge-photo">
        {status === 'ocr' ? 'Reading photo…' : 'Take or choose photo'}
      </label>
      <input
        ref={inputRef}
        id="gauge-photo"
        className="visually-hidden"
        type="file"
        accept="image/*"
        aria-label="Gauge photo"
        onChange={(event) => handleFile(event.target.files?.[0])}
      />

      {status === 'ocr' && (
        <div className="progress" aria-label="OCR progress">
          <div style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}

      {preview && (
        <div className="preview-wrap">
          <img className="preview" src={preview.previewUrl} alt="Gauge preview" />
          {region && (
            <div
              className="gauge-region"
              data-testid="gauge-region"
              aria-hidden="true"
              style={{
                left: `${region.x0 * 100}%`,
                top: `${region.y0 * 100}%`,
                width: `${(region.x1 - region.x0) * 100}%`,
                height: `${(region.y1 - region.y0) * 100}%`,
              }}
            />
          )}
        </div>
      )}

      {region && <p className="muted">Reading only inside the detected gauge area.</p>}

      {message && <p className="muted">{message}</p>}

      {candidates.length > 0 && (
        <div className="list">
          {candidates.map((candidate) => (
            <div className="card candidate" key={candidate.id}>
              <div>
                <div className="value">{formatValue(candidate.value)}</div>
                <div className="muted">{candidate.label || 'Unknown label'}</div>
              </div>
              <select
                aria-label={`Metric for ${formatValue(candidate.value)}`}
                value={mapping[candidate.id] ?? ''}
                onChange={(event) =>
                  setMapping((current) => ({
                    ...current,
                    [candidate.id]: event.target.value,
                  }))
                }
              >
                <option value="">Ignore</option>
                {tabMetrics.map((metric) => (
                  <option key={metric.name} value={metric.name}>
                    {metric.name}
                  </option>
                ))}
              </select>
            </div>
          ))}

          <button className="primary" onClick={save} disabled={!canSave}>
            Save Readings
          </button>
        </div>
      )}

      {status === 'error' && (
        <button onClick={onManualEntry}>Enter manually</button>
      )}

      {status !== 'error' && candidates.length === 0 && (
        <button onClick={onManualEntry}>Enter manually</button>
      )}
    </div>
  );
}
