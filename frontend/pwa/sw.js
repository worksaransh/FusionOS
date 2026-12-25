/* FusionOS service worker.
 *
 * Rules:
 * - /api/* is NEVER cached. It is tenant data (finance, stock, people), so API
 *   requests always go to the network; when offline they get a JSON 503 so the
 *   app shows a clear error instead of stale numbers.
 * - Page navigations are network-first and fall back to the cached app shell,
 *   so the installed app still opens offline.
 * - Hashed build assets (/assets/*) never change, so they are cache-first.
 * - Other same-origin static files (icons, manifest) are stale-while-revalidate.
 *
 * __BUILD_VERSION__ and __PRECACHE__ are filled in by the Vite build (vite.config.ts).
 */
const VERSION = '__BUILD_VERSION__';
const PRECACHE = __PRECACHE__;
const SHELL_CACHE = `fusionos-shell-${VERSION}`;
const ASSET_CACHE = 'fusionos-assets';
const SHELL_URL = '/index.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE)));
  // Do not skipWaiting here: the page shows an "update ready" toast and asks first.
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('fusionos-shell-') && k !== SHELL_CACHE).map((k) => caches.delete(k)));
      // Remove caches from the earlier hand-written worker.
      await caches.delete('fusionos-shell-v1');
      await self.clients.claim();
    })(),
  );
});

function offlineApiResponse() {
  return new Response(JSON.stringify({ title: 'You are offline', status: 503, detail: 'Connect to the internet to load live data.' }), {
    status: 503,
    headers: { 'Content-Type': 'application/problem+json', 'Cache-Control': 'no-store' },
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // API: network only, never stored.
  if (url.pathname.startsWith('/api/')) {
    if (req.method === 'GET') event.respondWith(fetch(req).catch(offlineApiResponse));
    return;
  }

  if (req.method !== 'GET') return;

  // Page navigations: network first, cached shell when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req);
          if (res.ok) (await caches.open(SHELL_CACHE)).put(SHELL_URL, res.clone());
          return res;
        } catch {
          return (await caches.match(SHELL_URL)) || (await caches.match('/')) || Response.error();
        }
      })(),
    );
    return;
  }

  // Hashed build output: immutable, cache first.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res.ok) (await caches.open(ASSET_CACHE)).put(req, res.clone());
        return res;
      })(),
    );
    return;
  }

  // Downloads (installers) are large and not part of the shell.
  if (url.pathname.startsWith('/downloads/')) return;

  // Icons, manifest and other static files: stale-while-revalidate.
  event.respondWith(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      const cached = await cache.match(req);
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })(),
  );
});
