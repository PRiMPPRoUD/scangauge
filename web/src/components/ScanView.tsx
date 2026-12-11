import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { TAB_METRICS } from '../db/metrics';
import { allReadings } from '../db/readings';
import { saveReadingWithAlerts } from '../lib/saveReading';
import { showAlertNotification, showAnomalyNotification } from '../lib/notifications';
import { downscaleImage, type DownscaledImage } from '../lib/image';
import { scanGaugeAnyTab, candidatesForTab } from '../lib/ocr';
import { assignCandidates, buildTemplate } from '../lib/template';
import { formatMetricValue } from '../lib/format';
import { parseNumber } from '../lib/parse';
import { assessValue, baselinesForReadings } from '../lib/anomaly';
import type { Box, OcrCandidate, OcrWord, Reading, ScreenTab } from '../types';

const MAX_PHOTOS = 3;

/** Only Boost Pressure can be negative; its minus sign is fixed in the cell. */
const SIGNED_METRIC = 'Boost Pressure';

/** Metrics shown on more than one tab are averaged into a single reading. */
const AVERAGED_METRICS = new Set(['Boost Pressure', 'Engine Load']);

/** Values are edited as magnitudes; the sign is shown separately. */
function withoutSign(value: string): string {
  return value.replace(/-/g, '');
}

function toStoredValue(metric: string, value: number): number {
  return metric === SIGNED_METRIC ? -Math.abs(value) : value;
}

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
  draft: Record<string, { value: string; dirty: boolean }>;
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
    draft: {},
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
  const { db, refresh, revision, settings } = useApp();
  const [photos, setPhotos] = useState<PhotoState[]>([]);
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState<Reading[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    allReadings(db).then((loaded) => {
      if (!cancelled) setHistory(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [db, revision]);

  const baselines = useMemo(() => baselinesForReadings(history), [history]);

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

  /**
   * Values that would be saved for one photo, in the fixed gauge order.
   * An edit always wins over the OCR reading; clearing a cell omits it.
   */
  function resolvedValue(
    photo: PhotoState,
    metric: string,
    candidateValue: number | null,
  ): number | null {
    const draft = photo.draft[metric];
    if (draft?.dirty) {
      if (draft.value.trim() === '') return null;
      const parsed = parseNumber(draft.value);
      return parsed === null ? null : toStoredValue(metric, parsed);
    }
    const edited = photo.manual[metric];
    if (edited !== undefined) {
      if (edited.trim() === '') return null;
      const parsed = parseNumber(edited);
      return parsed === null ? null : toStoredValue(metric, parsed);
    }
    // Unedited OCR values for Boost Pressure may arrive positive when the
    // scanner drops the minus sign; the fixed-minus convention still applies.
    return candidateValue === null ? null : toStoredValue(metric, candidateValue);
  }

  function cellValues(photo: PhotoState): Map<string, number> {
    const values = new Map<string, number>();
    if (photo.tab === null) return values;
    for (const cell of buildTemplate(photo.candidates, photo.mapping, photo.tab)) {
      const value = resolvedValue(photo, cell.metric, cell.candidate?.value ?? null);
      if (value !== null) values.set(cell.metric, value);
    }
    return values;
  }

  const canSave = photos.length > 0
    && photos.every((photo) => photo.status !== 'ocr')
    && photos.every((photo) => !photoBlocked(photo))
    && photos.some((photo) => cellValues(photo).size > 0);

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
          draft: {},
        };
      }),
    );
  };

  const reset = () => {
    setPhotos([]);
    setMessage('');
  };

  const startEditing = (photoId: string, metric: string) => {
    setPhotos((current) =>
      current.map((photo) => {
        if (photo.id !== photoId) return photo;
        if (photo.draft[metric] !== undefined) return photo;
        return {
          ...photo,
          draft: { ...photo.draft, [metric]: { value: '', dirty: false } },
        };
      }),
    );
  };

  const setDraft = (photoId: string, metric: string, value: string) => {
    setPhotos((current) =>
      current.map((photo) => {
        if (photo.id !== photoId) return photo;
        return {
          ...photo,
          draft: { ...photo.draft, [metric]: { value: withoutSign(value), dirty: true } },
        };
      }),
    );
  };

  const commitDraft = (photoId: string, metric: string) => {
    setPhotos((current) =>
      current.map((photo) => {
        if (photo.id !== photoId) return photo;
        const draft = photo.draft[metric];
        if (draft === undefined) return photo;
        const nextDraft = { ...photo.draft };
        delete nextDraft[metric];
        if (!draft.dirty) return { ...photo, draft: nextDraft };
        return {
          ...photo,
          draft: nextDraft,
          manual: { ...photo.manual, [metric]: draft.value },
        };
      }),
    );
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
            const draft = photo.draft[cell.metric];
            const committed = photo.manual[cell.metric] !== undefined
              ? photo.manual[cell.metric]
              : candidate
                ? formatMetricValue(cell.metric, candidate.value)
                : '';
            const inputValue = draft !== undefined ? draft.value : withoutSign(committed);
            const valueNumber = resolvedValue(
              photo,
              cell.metric,
              candidate?.value ?? null,
            );
            const assessment =
              settings.anomalyDetection && valueNumber !== null
                ? assessValue(
                    cell.metric,
                    valueNumber,
                    baselines.get(cell.metric) ?? null,
                    settings.anomalySensitivity,
                  )
                : null;
            const suspect = assessment?.level === 'warn';
            const name = <div className="template-name">{cell.metric}</div>;
            const value = (
              <div className="template-value">
                {cell.metric === SIGNED_METRIC && (
                  <span className="sign-prefix" aria-hidden="true">−</span>
                )}
                <input
                  className="template-input"
                  aria-label={`Value for ${cell.metric}`}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="—"
                  value={inputValue}
                  onFocus={() => startEditing(photo.id, cell.metric)}
                  onBlur={() => commitDraft(photo.id, cell.metric)}
                  onChange={(event) => setDraft(photo.id, cell.metric, event.target.value)}
                />
              </div>
            );
            return (
              <div
                className={`template-cell${suspect ? ' template-cell--suspect' : ''}`}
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
                {suspect && (
                  <div
                    className="template-warning"
                    title={assessment?.reason ?? 'Check value'}
                    aria-label={assessment?.reason ?? 'Check value'}
                  >
                    ⚠ Check value
                  </div>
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
    const saveValue = async (metric: string, value: number, screenTab: ScreenTab) => {
      const { firedAlerts, anomaly } = await saveReadingWithAlerts(db, {
        metric,
        value,
        timestamp,
        source: 'photo',
        screenTab,
      });
      if (anomaly) {
        showAnomalyNotification(metric, value, anomaly.reason ?? 'Unusual reading');
      }
      for (const alert of firedAlerts) {
        showAlertNotification(alert.rule.metric, alert.value, alert.rule);
      }
      saved += 1;
    };

    // Boost Pressure and Engine Load appear on more than one tab, so one
    // multi-photo scan can read the same metric twice. Save the mean of those
    // duplicates once, under the first tab that shows the metric.
    const repeated = new Map<string, { sum: number; count: number; screenTab: ScreenTab }>();
    for (const photo of photos) {
      if (photo.status !== 'done' || photo.tab === null || photoBlocked(photo)) continue;
      for (const [metric, value] of cellValues(photo)) {
        if (!AVERAGED_METRICS.has(metric)) {
          await saveValue(metric, value, photo.tab);
          continue;
        }
        const existing = repeated.get(metric);
        if (existing) {
          existing.sum += value;
          existing.count += 1;
          existing.screenTab = Math.min(existing.screenTab, photo.tab) as ScreenTab;
        } else {
          repeated.set(metric, { sum: value, count: 1, screenTab: photo.tab });
        }
      }
    }
    for (const [metric, group] of repeated) {
      await saveValue(metric, group.sum / group.count, group.screenTab);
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
