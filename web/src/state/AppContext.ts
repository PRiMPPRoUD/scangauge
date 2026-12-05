import { createContext, useContext } from 'react';
import type { DB } from '../db/database';
import type { AppSettings } from '../types';

export interface AppContextValue {
  db: DB;
  settings: AppSettings;
  updateSettings: (patch: Partial<Omit<AppSettings, 'id'>>) => Promise<void>;
  revision: number;
  refresh: () => void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return value;
}
