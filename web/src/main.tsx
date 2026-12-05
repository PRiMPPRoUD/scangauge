import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { openDatabase } from './db/database';
import { seedIfNeeded } from './db/metrics';
import './styles.css';

async function start() {
  const db = await openDatabase();
  await seedIfNeeded(db);

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App db={db} />
    </StrictMode>,
  );
}

start();
