import { useEffect, useState, type ReactNode } from 'react';
import type { DB } from '../db/database';
import type { AppSettings } from '../types';
import { getSettings, updateSettings as writeSettings } from '../db/settings';
import { AppContext } from './AppContext';

export function AppProvider({
  db,
  children,
  initialSettings,
}: {
  db: DB;
  children: ReactNode;
  initialSettings?: AppSettings;
}) {
  const [settings, setSettings] = useState<AppSettings | null>(initialSettings ?? null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (initialSettings) return;
    let cancelled = false;
    getSettings(db).then((loaded) => {
      if (!cancelled) setSettings(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [db, initialSettings]);

  const updateSettings = async (patch: Partial<Omit<AppSettings, 'id'>>) => {
    const next = await writeSettings(db, patch);
    setSettings(next);
  };

  const refresh = () => setRevision((value) => value + 1);

  if (!settings) {
    return <div className="loading">Loading…</div>;
  }

  return (
    <AppContext.Provider value={{ db, settings, updateSettings, revision, refresh }}>
      {children}
    </AppContext.Provider>
  );
}
