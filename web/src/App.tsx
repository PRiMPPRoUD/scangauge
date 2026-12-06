import { useState } from 'react';
import { AppProvider } from './state/AppProvider';
import { useApp } from './state/AppContext';
import type { DB } from './db/database';
import { Onboarding } from './components/Onboarding';
import { Dashboard } from './components/Dashboard';
import { ScanView } from './components/ScanView';
import { ChartsView } from './components/ChartsView';
import { SettingsView } from './components/SettingsView';
import { ManualEntry } from './components/ManualEntry';
import { TabBar, type Tab } from './components/TabBar';
import { AlertBanner } from './components/AlertBanner';

export default function App({ db }: { db: DB }) {
  return (
    <AppProvider db={db}>
      <Shell />
    </AppProvider>
  );
}

function Shell() {
  const { settings, updateSettings } = useApp();
  const [tab, setTab] = useState<Tab>('dashboard');
  const [showManual, setShowManual] = useState(false);

  if (!settings.onboardingDone) {
    return <Onboarding onDone={() => updateSettings({ onboardingDone: true })} />;
  }

  return (
    <div className="app-shell">
      <AlertBanner />
      <main>
        {tab === 'dashboard' && (
          <Dashboard
            onAddPhoto={() => setTab('scan')}
            onManualEntry={() => setShowManual(true)}
          />
        )}
        {tab === 'scan' && (
          <ScanView
            onSaved={() => setTab('dashboard')}
            onManualEntry={() => setShowManual(true)}
          />
        )}
        {tab === 'charts' && <ChartsView />}
        {tab === 'settings' && <SettingsView />}
      </main>

      <TabBar tab={tab} onChange={setTab} />

      {showManual && (
        <div className="modal-overlay" onClick={() => setShowManual(false)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <ManualEntry onClose={() => setShowManual(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
