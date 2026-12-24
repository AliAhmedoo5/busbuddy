import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { AppShell } from './App';
import { AppProvider } from './state/AppProvider';
import { fetchKarachiWeather } from './services/weather';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Missing #root mount element');
}

createRoot(rootEl).render(
  <StrictMode>
    <AppProvider weatherFetcher={fetchKarachiWeather}>
      <AppShell />
    </AppProvider>
  </StrictMode>
);
