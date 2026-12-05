import type { DB } from './database';
import type { AlertRule } from '../types';

export async function allRules(db: DB): Promise<AlertRule[]> {
  return db.getAll('alertRules');
}

export async function saveRule(db: DB, rule: AlertRule): Promise<number> {
  return db.put('alertRules', rule);
}

export async function deleteRule(db: DB, id: number): Promise<void> {
  await db.delete('alertRules', id);
}
