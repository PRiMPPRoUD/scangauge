import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { openDatabase } from './db/database';
import { seedIfNeeded } from './db/metrics';
import { normalizeBoostReadings } from './db/readings';
import { reloadOnControllerChange } from './lib/swUpdate';
import './styles.css';

async function start() {
  reloadOnControllerChange();
  const db = await openDatabase();
  await seedIfNeeded(db);
  await normalizeBoostReadings(db);

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App db={db} />
    </StrictMode>,
  );
}

start();
