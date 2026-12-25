/* ZENG HUB PRO — Dedicated Scoped Service Worker (does NOT touch xsnd-static-* caches) */
const ZENG_CACHE = 'zenghub-pro-v1';
const ZENG_PRECACHE = [
  './iisstart.htm',
  './zenghub-manifest.json',
  './zenghub-icon-192.png',
  './zenghub-icon-512.png',
  './zenghub-icon-maskable-512.png',
  './zenghub-apple-touch-icon.png',
  './epub-reader.html'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(ZENG_CACHE)
      .then((cache) => Promise.allSettled(ZENG_PRECACHE.map((u) => cache.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k.startsWith('zenghub-pro-') && k !== ZENG_CACHE)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch { return; }
  // Only handle same-origin assets; let cross-origin CDNs/YouTube/MQTT bypass cleanly
  if (url.origin !== self.location.origin) return;

  const isHtml = req.mode === 'navigate'
    || url.pathname.endsWith('iisstart.htm')
    || url.pathname.endsWith('epub-reader.html');

  if (isHtml) {
    // Network-first so latest updates always show online, fallback to cache offline
    event.respondWith(
      fetch(req).then((resp) => {
        if (resp && resp.status === 200) {
          const copy = resp.clone();
          caches.open(ZENG_CACHE).then((c) => c.put(req, copy));
        }
        return resp;
      }).catch(() => caches.match(req).then((c) => c || caches.match('./iisstart.htm')))
    );
    return;
  }

  // Stale-while-revalidate for local static PWA assets (icons, manifest)
  if (url.pathname.includes('zenghub-')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const net = fetch(req).then((resp) => {
          if (resp && resp.status === 200) {
            const copy = resp.clone();
            caches.open(ZENG_CACHE).then((c) => c.put(req, copy));
          }
          return resp;
        }).catch(() => cached);
        return cached || net;
      })
    );
  }
});
