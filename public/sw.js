// SBAI Studio service worker — minimal, correct (J.8).
// Precache the shell; /api/* is NEVER cached (no-store contract, H.3); static is cache-first.
const V = 'sbai-v2';
const SHELL = ['/', '/index.html', '/app.js', '/styles.css', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) =>
    Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.pathname.startsWith('/api/') || e.request.method !== 'GET') return;  // /api never cached
  if (u.origin !== location.origin) return;                                   // don't cache cross-origin opaquely
  e.respondWith(
    caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(V).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => (e.request.mode === 'navigate'
      ? caches.match('/index.html')
      : Response.error())))
  );
});
