// src/client/main.tsx
import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource/space-grotesk/latin-600.css';
import '@fontsource/space-grotesk/latin-700.css';
import '@fontsource/space-mono/latin-700.css';
import './styles/theme.css';
import { App } from './App';

// Register Workbox injectManifest Service Worker and auto-refresh stale iOS/PWA tabs cleanly
if ('serviceWorker' in navigator) {
  let hadController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    // Avoid disrupting active Parchi photo capture/picker return flow
    if (document.querySelector('[data-snap-modal-open="true"]')) {
      return;
    }
    if (!refreshing) {
      refreshing = true;
      window.location.reload();
    }
  });

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const checkForUpdate = () => {
        if (navigator.onLine && !document.querySelector('[data-snap-modal-open="true"]')) {
          void registration.update();
        }
      };
      checkForUpdate();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          checkForUpdate();
        }
      });
    },
  });
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
