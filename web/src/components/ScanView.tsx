import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { allMetrics, TAB_METRICS } from '../db/metrics';
import { saveReadingWithAlerts } from '../lib/saveReading';
import { showAlertNotification } from '../lib/notifications';
import { downscaleImage, type DownscaledImage } from '../lib/image';
import { scanGaugeAnyTab, candidatesForTab } from '../lib/ocr';
import { assignCandidates, buildTemplate } from '../lib/template';
import { formatMetricValue } from '../lib/format';
import { parseNumber } from '../lib/parse';
import type { Box, MetricDef, OcrCandidate, OcrWord, ScreenTab } from '../types';

const MAX_PHOTOS = 3;

export interface PhotoState {
  id: string;
  fileName: string;
  status: 'ocr' | 'done' | 'error';
  progress: number;
  preview: DownscaledImage | null;
  words: OcrWord[];
  width: number;
  height: number;
  autoTab: ScreenTab | null;
  tab: ScreenTab | null;
  candidates: OcrCandidate[];
  region: Box | null;
  mapping: Record<string, string>;
  manual: Record<string, string>;
  message: string;
}

function createPhoto(file: File): PhotoState {
  return {
    id: crypto.randomUUID(),
    fileName: file.name,
    status: 'ocr',
    progress: 0,
    preview: null,
    words: [],
    width: 0,
    height: 0,
    autoTab: null,
    tab: null,
    candidates: [],
    region: null,
    mapping: {},
    manual: {},
    message: '',
  };
}

function mappingFor(
  candidates: OcrCandidate[],
  tab: ScreenTab | null,
  words: OcrWord[] = [],
): Record<string, string> {
  if (tab === null) return {};
  const metrics = TAB_METRICS[tab];
  const mapping: Record<string, string> = {};
  const used = new Set<string>();

  // Cell-voted candidates already carry their metric name; trust it directly
  // instead of re-deriving it from a possibly noisy grid.
  for (const candidate of candidates) {
    if (metrics.includes(candidate.label) && !used.has(candidate.label)) {
      mapping[candidate.id] = candidate.label;
      used.add(candidate.label);
    }
  }

  const rest = assignCandidates(
    candidates.filter((candidate) => mapping[candidate.id] === undefined),
    tab,
    words,
  );
  for (const [id, metric] of Object.entries(rest)) {
    if (metric !== '' && !used.has(metric)) {
      mapping[id] = metric;
      used.add(metric);
    }
  }
  return mapping;
}

export function ScanView({
  onSaved,
  onManualEntry,
}: {
  onSaved?: () => void;
  onManualEntry?: () => void;
}) {
  const { db, refresh } = useApp();
  const [metrics, setMetrics] = useState<MetricDef[]>([]);
  const [photos, setPhotos] = useState<PhotoState[]>([]);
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

  const tabMetrics = useMemo(() => TAB_METRICS, []);

  const duplicateTabs = useMemo(() => {
    const counts: Record<ScreenTab, number> = { 1: 0, 2: 0, 3: 0 };
    for (const photo of photos) {
      if (photo.status === 'done' && photo.tab !== null) counts[photo.tab] += 1;
    }
    return new Set<ScreenTab>(([1, 2, 3] as ScreenTab[]).filter((tab) => counts[tab] > 1));
  }, [photos]);

  const photoBlocked = (photo: PhotoState) => {
    if (photo.status !== 'done' || photo.candidates.length === 0) return false;
    if (photo.tab === null) return true;
    return duplicateTabs.has(photo.tab);
  };

  const canSave = photos.length > 0
    && photos.every((photo) => photo.status !== 'ocr')
    && photos.every((photo) => !photoBlocked(photo))
    && photos.some((photo) =>
      Object.values(photo.mapping).some((metric) => metric !== '')
      || Object.values(photo.manual).some(
        (value) => value.trim() !== '' && parseNumber(value) !== null,
      ),
    );

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;
    const initial = files.slice(0, MAX_PHOTOS).map(createPhoto);
    setPhotos(initial);
    setMessage('');
    for (let i = 0; i < initial.length; i++) {
      const file = files[i];
      const id = initial[i].id;
      try {
        const image = await downscaleImage(file);
        setPhotos((current) =>
          current.map((p) => (p.id === id ? { ...p, preview: image } : p)),
        );
        const result = await scanGaugeAnyTab(
          { blob: image.blob, width: image.width, height: image.height },
          tabMetrics,
          (progress) => setPhotos((current) =>
            current.map((p) => (p.id === id ? { ...p, progress } : p)),
          ),
        );
        setPhotos((current) =>
          current.map((p) => {
            if (p.id !== id) return p;
            return {
              ...p,
              status: 'done',
              progress: 1,
              words: result.words,
              width: result.width,
              height: result.height,
              autoTab: result.tab,
              tab: result.tab,
              candidates: result.candidates,
              region: result.region,
              mapping: mappingFor(result.candidates, result.tab, result.words),
              message: result.candidates.length === 0 ? 'No values found in this photo' : '',
            };
          }),
        );
      } catch (error) {
        setPhotos((current) =>
          current.map((p) => (p.id === id ? {
            ...p,
            status: 'error',
            message: error instanceof Error ? error.message : 'Could not read that photo',
          } : p)),
        );
      }
    }
  };

  const assignTab = (photoId: string, tab: ScreenTab) => {
    setPhotos((current) =>
      current.map((p) => {
        if (p.id !== photoId) return p;
        // Re-clicking the detected tab keeps the voted/close-up readings;
        // only a genuinely different tab re-derives candidates from words.
        const applied =
          tab === p.tab
            ? { candidates: p.candidates, region: p.region }
            : p.words.length > 0
              ? candidatesForTab(p.words, p.width, p.height, tab)
              : { candidates: p.candidates, region: p.region };
        return {
          ...p,
          tab,
          region: applied.region,
          candidates: applied.candidates,
          mapping: mappingFor(applied.candidates, tab, p.words),
          manual: {},
        };
      }),
    );
  };

  const reset = () => {
    setPhotos([]);
    setMessage('');
  };

  const setManual = (photoId: string, metric: string, value: string) => {
    setPhotos((current) =>
      current.map((photo) =>
        photo.id === photoId
          ? { ...photo, manual: { ...photo.manual, [metric]: value } }
          : photo,
      ),
    );
  };

  const metricOptionsFor = (photo: PhotoState) => {
    const tab = photo.tab ?? photo.autoTab ?? 1;
    const allowed = new Set(tabMetrics[tab]);
    return metrics.filter((metric) => allowed.has(metric.name));
  };

  const renderPhoto = (photo: PhotoState) => (
    <div className="card photo-card" key={photo.id}>
      <div className="photo-head">
        <span>{photo.fileName}</span>
        <span className="photo-status">{photo.status === 'ocr' ? 'Reading…' : photo.status === 'done' ? 'Done' : 'Error'}</span>
      </div>
      {photo.status === 'ocr' && (
        <div className="progress" aria-label="OCR progress">
          <div style={{ width: `${Math.round(photo.progress * 100)}%` }} />
        </div>
      )}
      {photo.preview && (
        <div className="preview-wrap">
          <img className="preview" src={photo.preview.previewUrl} alt={photo.fileName} />
          {photo.region && (
            <div
              className="gauge-region"
              data-testid="gauge-region"
              aria-hidden="true"
              style={{
                left: `${photo.region.x0 * 100}%`,
                top: `${photo.region.y0 * 100}%`,
                width: `${(photo.region.x1 - photo.region.x0) * 100}%`,
                height: `${(photo.region.y1 - photo.region.y0) * 100}%`,
              }}
            />
          )}
        </div>
      )}
      {photo.status === 'error' && <p className="error">{photo.message || 'Could not read that photo'}</p>}
      {photo.message && <p className="muted">{photo.message}</p>}
      {photo.status === 'done' && photo.tab !== null && (
        <div className="template-grid" data-testid="template-grid">
          {buildTemplate(photo.candidates, photo.mapping, photo.tab).map((cell) => {
            const candidate = cell.candidate;
            const manual = photo.manual[cell.metric] ?? '';
            const name = <div className="template-name">{cell.metric}</div>;
            const value = (
              <div className="template-value">
                {candidate
                  ? formatMetricValue(cell.metric, candidate.value)
                  : manual.trim() !== ''
                    ? manual
                    : '—'}
              </div>
            );
            return (
              <div
                className="template-cell"
                data-testid="template-cell"
                data-metric={cell.metric}
                key={cell.metric}
              >
                {photo.tab === 3 && cell.metric === 'Engine Load' ? (
                  <>
                    {value}
                    {name}
                  </>
                ) : (
                  <>
                    {name}
                    {value}
                  </>
                )}
                {candidate ? (
                  <select
                    aria-label={`Metric for ${formatMetricValue(cell.metric, candidate.value)}`}
                    value={photo.mapping[candidate.id] ?? ''}
                    onChange={(event) =>
                      setPhotos((current) =>
                        current.map((p) => {
                          if (p.id !== photo.id) return p;
                          return {
                            ...p,
                            mapping: { ...p.mapping, [candidate.id]: event.target.value },
                          };
                        }),
                      )
                    }
                  >
                    <option value="">Ignore</option>
                    {metricOptionsFor(photo).map((metric) => (
                      <option key={metric.name} value={metric.name}>
                        {metric.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    aria-label={`Enter value for ${cell.metric}`}
                    type="number"
                    inputMode="decimal"
                    placeholder="Enter"
                    value={manual}
                    onChange={(event) => setManual(photo.id, cell.metric, event.target.value)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
      {photo.status === 'done' && photo.candidates.length > 0 && photo.tab === null && (
        <div className="list">
          {photo.candidates.map((candidate) => (
            <div className="card candidate" key={candidate.id}>
              <div className="value">{formatMetricValue(candidate.label, candidate.value)}</div>
              <div className="muted">{candidate.label || 'Unknown label'}</div>
            </div>
          ))}
        </div>
      )}
      {photo.status === 'done' && (
        <div className="tab-picker">
          {photo.autoTab === null && photo.tab === null && (
            <p className="muted tab-question">Which tab is this photo?</p>
          )}
          <div className="tab-picker-buttons">
            <span className="muted tab-label">Tab:</span>
            {[1, 2, 3].map((tabValue) => (
              <button
                key={tabValue}
                className={photo.tab === tabValue ? 'active' : ''}
                onClick={() => assignTab(photo.id, tabValue as ScreenTab)}
              >
                {tabValue}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const save = async () => {
    const timestamp = Date.now();
    let saved = 0;
    for (const photo of photos) {
      if (photo.status !== 'done' || photo.tab === null || photoBlocked(photo)) continue;
      const saveValue = async (metric: string, value: number) => {
        const { firedAlerts } = await saveReadingWithAlerts(db, {
          metric,
          value,
          timestamp,
          source: 'photo',
          screenTab: photo.tab as ScreenTab,
        });
        for (const alert of firedAlerts) {
          showAlertNotification(alert.rule.metric, alert.value, alert.rule);
        }
        saved += 1;
      };

      const assigned = new Set<string>();
      for (const candidate of photo.candidates) {
        const metric = photo.mapping[candidate.id];
        if (!metric) continue;
        assigned.add(metric);
        await saveValue(metric, candidate.value);
      }

      for (const metric of tabMetrics[photo.tab]) {
        if (assigned.has(metric)) continue;
        const raw = photo.manual[metric]?.trim() ?? '';
        const value = parseNumber(raw);
        if (value === null) continue;
        await saveValue(metric, value);
      }
    }
    if (saved > 0) {
      refresh();
      onSaved?.();
      reset();
      setMessage(`Saved ${saved} reading${saved === 1 ? '' : 's'}`);
    }
  };

  return (
    <div className="page">
      <h1>Scan Gauge</h1>

      <label className="file-button" htmlFor="gauge-photos">
        {photos.some((photo) => photo.status === 'ocr')
          ? 'Reading photos…'
          : photos.length > 0
            ? 'Choose different photos'
            : 'Take or choose photos (up to 3)'}
      </label>
      <input
        ref={inputRef}
        id="gauge-photos"
        className="visually-hidden"
        type="file"
        accept="image/*"
        multiple
        aria-label="Gauge photos"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          void handleFiles(files);
          event.target.value = '';
        }}
      />

      {photos.length > 0 && (
        <div className="photo-grid">
          {photos.map(renderPhoto)}
        </div>
      )}

      <button className="primary" onClick={save} disabled={!canSave}>
        Save Readings
      </button>
      {photos.length > 0 && (
        <button className="error" onClick={reset}>
          Reset
        </button>
      )}
      {message && <p className="muted">{message}</p>}
      <button onClick={onManualEntry}>Enter manually</button>
    </div>
  );
}
