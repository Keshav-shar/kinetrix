import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { Splash } from './Splash.tsx';
import './styles.css';

if (import.meta.env.DEV && new URLSearchParams(location.search).has('preview')) {
  import('./preview.tsx'); // dev-only local session preview (no backend)
} else {
  createRoot(document.getElementById('root')!).render(<StrictMode><ErrorBoundary><App /></ErrorBoundary><Splash /></StrictMode>);
}
