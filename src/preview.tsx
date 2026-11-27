/**
 * Entry for the single-file shareable preview (`npm run build:preview`):
 * no service worker, in-memory routing, fonts from Google Fonts.
 */
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App router="memory" />
  </StrictMode>,
);
