/* InviteFlow's minimal gate-only offline shell.
 *
 * Only static Next.js assets and the explicitly prepared offline-gate route
 * are cached. NO API responses, invitation pages, QR codes or credentials
 * are stored here. The roster/queue lives in a separate encrypted IndexedDB.
 */
/* global self, caches, fetch */
const CACHE = 'inviteflow-offline-gate-shell-v1';
const route = path => /^\/dashboard\/events\/[a-f0-9-]{36}\/check-in\/offline\/?$/.test(path);
const staticAsset = path => path.startsWith('/_next/static/');

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k =>
      k.startsWith('inviteflow-offline-gate-shell-') && k !== CACHE)
      .map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!route(url.pathname) && !staticAsset(url.pathname)) return;
  if (staticAsset(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        await cache.put(request, response.clone());
      }
      return response;
    })());
    return;
  }
  // Only pre-warmed gate HTML may be shown when offline. Never cache
  // API routes or arbitrary authenticated pages.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        await cache.put(new Request(url.pathname), response.clone());
      }
      return response;
    } catch {
      return await cache.match(new Request(url.pathname)) ??
        new Response('Gate page not cached. Prepare offline access before the event.', {
          status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
    }
  })());
});
self.addEventListener('message', event => {
  if (event.data?.type === 'PREPARE_ASSETS' &&
      Array.isArray(event.data.paths)) {
    event.waitUntil((async () => {
      const cache = await caches.open(CACHE);
      for (const path of event.data.paths.slice(0, 100)) {
        if (typeof path !== 'string') continue;
        const url = new URL(path, self.location.origin);
        if (url.origin !== self.location.origin || !staticAsset(url.pathname)) continue;
        try {
          const response = await fetch(url.toString(), { cache: 'reload' });
          if (response.ok && response.type === 'basic') await cache.put(url.toString(), response);
        } catch { /* Offline prewarm is best effort; user should test the route. */ }
      }
    })());
    return;
  }
  if (event.data?.type !== 'PREPARE_GATE' ||
      typeof event.data.path !== 'string' ||
      !route(event.data.path)) return;
  event.waitUntil((async () => {
    const response = await fetch(event.data.path, {
      credentials: 'include', cache: 'reload',
    });
    if (!response.ok || response.redirected || response.type !== 'basic') return;
    const cache = await caches.open(CACHE);
    await cache.put(new Request(event.data.path), response);
  })());
});
