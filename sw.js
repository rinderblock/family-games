// Service worker: precache everything, serve cache-first. Bump VERSION on any change.
const VERSION = 'v2';
const CACHE = 'family-games-' + VERSION;
const FILES = [
  './', 'index.html', 'manifest.webmanifest',
  'solitaire/', 'solitaire/index.html', 'solitaire/solitaire.css', 'solitaire/solitaire.js',
  'dice/', 'dice/index.html', 'dice/dice.css', 'dice/dice.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('family-games-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    })).catch(() => caches.match('index.html'))
  );
});
