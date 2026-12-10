import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../state/AppContext';
import { allRules, deleteRule, saveRule } from '../db/alertRules';
import { allMetrics } from '../db/metrics';
import { allReadings, deleteAllReadings } from '../db/readings';
import { downloadReport } from '../lib/pdf';
import { requestNotificationPermission } from '../lib/notifications';
import type { AlertOp, AlertRule, AnomalySensitivity, MetricDef } from '../types';

const OPERATORS: AlertOp[] = ['>', '<', '>=', '<='];

export function SettingsView() {
  const { db, revision, refresh, settings, updateSettings } = useApp();
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [metrics, setMetrics] = useState<MetricDef[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [newMetric, setNewMetric] = useState('');
  const [newOp, setNewOp] = useState<AlertOp>('>');
  const [newThreshold, setNewThreshold] = useState('');
  const [error, setError] = useState('');
  const [permission, setPermission] = useState<string>(
    typeof Notification === 'undefined' ? 'unavailable' : Notification.permission,
  );

  const load = useCallback(async () => {
    const [loadedRules, loadedMetrics] = await Promise.all([
      allRules(db),
      allMetrics(db),
    ]);
    setRules(loadedRules);
    setMetrics(loadedMetrics);
    setNewMetric((current) => current || loadedMetrics[0]?.name || '');
    setLoaded(true);
  }, [db]);

  useEffect(() => {
    load();
  }, [load, revision]);

  const addRule = async () => {
    const threshold = Number(newThreshold);
    if (newThreshold.trim() === '' || !Number.isFinite(threshold)) {
      setError('Enter a valid threshold');
      return;
    }
    if (!newMetric) {
      setError('Choose a metric');
      return;
    }

    await saveRule(db, {
      metric: newMetric,
      op: newOp,
      threshold,
      isEnabled: true,
      isAlerted: false,
    });
    setShowAdd(false);
    setNewThreshold('');
    setError('');
    await load();
  };

  const toggleRule = async (rule: AlertRule) => {
    await saveRule(db, { ...rule, isEnabled: !rule.isEnabled });
    await load();
  };

  const removeRule = async (rule: AlertRule) => {
    if (rule.id === undefined) return;
    await deleteRule(db, rule.id);
    await load();
  };

  const enableNotifications = async () => {
    await requestNotificationPermission();
    setPermission(typeof Notification === 'undefined' ? 'unavailable' : Notification.permission);
  };

  const exportReport = async () => {
    downloadReport(await allReadings(db));
  };

  const clearData = async () => {
    if (!window.confirm('Delete all readings? This cannot be undone.')) return;
    await deleteAllReadings(db);
    refresh();
  };

  if (!loaded) {
    return (
      <div className="page">
        <h1>Settings</h1>
        <p className="muted">Loading…</p>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Settings</h1>

      <section className="card">
        <h2>Alerts</h2>

        <div className="list">
          {rules.length === 0 && <p className="muted">No alert rules yet.</p>}
          {rules.map((rule) => (
            <div className="rule-row" key={rule.id}>
              <label className="checkbox">
                <input
                  type="checkbox"
                  aria-label={`${rule.metric} alert enabled`}
                  checked={rule.isEnabled}
                  onChange={() => toggleRule(rule)}
                />
                <span>
                  {rule.metric} {rule.op} {rule.threshold}
                </span>
              </label>
              <button onClick={() => removeRule(rule)} aria-label={`Delete ${rule.metric} rule`}>
                Delete
              </button>
            </div>
          ))}
        </div>

        {showAdd ? (
          <div className="form">
            <label>
              Rule metric
              <select
                aria-label="Rule metric"
                value={newMetric}
                onChange={(event) => setNewMetric(event.target.value)}
              >
                {metrics.map((metric) => (
                  <option key={metric.name} value={metric.name}>
                    {metric.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Rule operator
              <select
                aria-label="Rule operator"
                value={newOp}
                onChange={(event) => setNewOp(event.target.value as AlertOp)}
              >
                {OPERATORS.map((op) => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Rule threshold
              <input
                aria-label="Rule threshold"
                inputMode="decimal"
                value={newThreshold}
                onChange={(event) => setNewThreshold(event.target.value)}
              />
            </label>

            {error && <p className="error">{error}</p>}

            <div className="row">
              <button className="primary" onClick={addRule}>
                Save rule
              </button>
              <button onClick={() => setShowAdd(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setShowAdd(true)}>Add rule</button>
        )}
      </section>

      <section className="card">
        <h2>Anomaly detection</h2>
        <label className="checkbox">
          <input
            type="checkbox"
            aria-label="Detect unusual readings"
            checked={settings.anomalyDetection}
            onChange={(event) =>
              void updateSettings({ anomalyDetection: event.target.checked })
            }
          />
          <span>Detect unusual readings</span>
        </label>
        <label>
          Sensitivity
          <select
            aria-label="Sensitivity"
            value={settings.anomalySensitivity}
            onChange={(event) =>
              void updateSettings({
                anomalySensitivity: event.target.value as AnomalySensitivity,
              })
            }
          >
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
          </select>
        </label>
        <p className="muted">
          Uses this device's own reading history. Nothing leaves the phone.
        </p>
      </section>

      <section className="card">
        <h2>Notifications</h2>
        <p className="muted">Current permission: {permission}</p>
        <button onClick={enableNotifications}>Enable notifications</button>
      </section>

      <section className="card">
        <h2>Report</h2>
        <button onClick={exportReport}>Export PDF</button>
      </section>

      <section className="card">
        <h2>Data</h2>
        <button className="danger" onClick={clearData}>
          Clear all data
        </button>
      </section>

      <section className="card">
        <h2>Install</h2>
        <p className="muted">On iPhone: Share → Add to Home Screen.</p>
      </section>
    </div>
  );
}
