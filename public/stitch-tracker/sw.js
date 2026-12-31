// Keeps the app usable without a connection. Fresh files win; the copy is only for when the network fails.
const CACHE = 'stitch-tracker-2';
const FILES = ['./', 'style.css', 'app.js', 'engine.js', 'store.js', 'sample.js', 'text.js', 'dmc.js', 'manifest.json', 'icon-192.png', 'vendor/pdf.js', 'vendor/pdf.worker.js'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('stitch-tracker-') && n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    // ask the server each time whether a file changed: the browser may otherwise mix old and new files for hours
    fetch(e.request, new URL(e.request.url).origin === location.origin ? { cache: 'no-cache' } : undefined)
      .then((r) => {
        if (r.ok && !r.redirected) {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return r;
      })
      .catch(() => caches.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }).then((r) => r || Response.error())),
  );
});
