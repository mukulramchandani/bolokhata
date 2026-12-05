/// <reference lib="webworker" />
// src/client/sw.ts
// Workbox injectManifest Service Worker implementing Section 4.2 Caching Matrix

import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

self.skipWaiting();
clientsClaim();

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// SPA Navigation Shell
const navHandler = createHandlerBoundToURL('/index.html');
registerRoute(
  new NavigationRoute(navHandler, {
    denylist: [/^\/api\//],
  })
);

// Read-Only Ledger/Master Endpoints: NetworkFirst (2.5s timeout)
const READ_API_PATHS = new Set([
  '/api/bootstrap',
  '/api/parties',
  '/api/job-cards',
  '/api/inventory',
  '/api/galla/today',
]);

registerRoute(
  ({ request, url }) =>
    request.method === 'GET' &&
    (READ_API_PATHS.has(url.pathname) ||
      url.pathname.startsWith('/api/parties/') ||
      url.pathname.startsWith('/api/analytics/') ||
      url.pathname.startsWith('/api/transactions')),
  new NetworkFirst({
    cacheName: 'bk-api-read-v1',
    networkTimeoutSeconds: 2.5,
    plugins: [
      new ExpirationPlugin({
        maxEntries: 50,
        maxAgeSeconds: 7 * 24 * 60 * 60,
        purgeOnQuotaError: true,
      }),
    ],
  })
);

// Authenticated Immutable R2 Proofs: CacheFirst
registerRoute(
  ({ request, url }) => request.method === 'GET' && url.pathname.startsWith('/api/media/shops/'),
  new CacheFirst({
    cacheName: 'bk-r2-proofs-v1',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 150,
        maxAgeSeconds: 30 * 24 * 60 * 60,
        purgeOnQuotaError: true,
      }),
    ],
  })
);

// Workbox BackgroundSync Listener (Android Chrome)
// Delegates FIFO Dexie flush to active client window or wakes on next foreground
self.addEventListener('sync', (event: Event) => {
  const syncEvent = event as ExtendableEvent & { tag?: string };
  if (syncEvent.tag === 'bolokhata-fifo-flush') {
    syncEvent.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: 'FLUSH_OUTBOUND_QUEUE' });
        }
      })
    );
  }
});
