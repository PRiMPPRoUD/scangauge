import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AlertRule, AppSettings, MetricDef, Reading } from '../types';

export interface ScanGaugeDB extends DBSchema {
  readings: {
    key: number;
    value: Reading;
    indexes: { 'by-metric': string; 'by-timestamp': number };
  };
  metricDefs: {
    key: number;
    value: MetricDef;
    indexes: { 'by-order': number };
  };
  alertRules: {
    key: number;
    value: AlertRule;
  };
  settings: {
    key: string;
    value: AppSettings;
  };
}

export type DB = IDBPDatabase<ScanGaugeDB>;

export function openDatabase(name = 'scangauge'): Promise<DB> {
  return openDB<ScanGaugeDB>(name, 1, {
    upgrade(db) {
      const readings = db.createObjectStore('readings', {
        keyPath: 'id',
        autoIncrement: true,
      });
      readings.createIndex('by-metric', 'metric');
      readings.createIndex('by-timestamp', 'timestamp');

      const metrics = db.createObjectStore('metricDefs', {
        keyPath: 'id',
        autoIncrement: true,
      });
      metrics.createIndex('by-order', 'order');

      db.createObjectStore('alertRules', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('settings', { keyPath: 'id' });
    },
  });
}
