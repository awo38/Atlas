// Service Worker: App offline verfügbar machen
// Bei Änderungen an CSS/JS: ?v= in index.html, js/app.js und hier zusammen mit VERSION erhöhen, sonst mischt der Browser alte und neue Dateien.
const VERSION = 'atlas-v4';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest',
  'css/app.css?v=4', 'js/app.js?v=4', 'js/store.js', 'js/sync.js', 'js/map.js?v=4', 'js/demo.js',
  'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css',
  'data/land.geojson', 'data/lines.geojson', 'data/airports.json',
  'fonts/mona-sans-latin-standard-normal.woff2', 'fonts/mona-sans-latin-ext-standard-normal.woff2',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
];
const TILES = 'atlas-tiles';
const MAX_TILES = 1500;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== TILES).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname === 'api.github.com' || url.hostname === 'photon.komoot.io') return; // nie cachen

  // Kartenkacheln: erst Cache, im Hintergrund aktualisieren
  if (url.hostname.endsWith('openfreemap.org')) {
    e.respondWith(caches.open(TILES).then(async (c) => {
      const hit = await c.match(e.request);
      const net = fetch(e.request).then((r) => {
        if (r.ok) { c.put(e.request, r.clone()).then(() => trim(c)); }
        return r;
      }).catch(() => hit);
      return hit || net;
    }));
    return;
  }

  // App-Dateien: Netz zuerst (damit Updates ankommen), sonst Cache
  if (url.origin === self.location.origin) {
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))));
  }
});

let trimming = false;
async function trim(c) {
  if (trimming) return; trimming = true;
  try {
    const keys = await c.keys();
    if (keys.length > MAX_TILES) await Promise.all(keys.slice(0, keys.length - MAX_TILES).map((k) => c.delete(k)));
  } finally { trimming = false; }
}
