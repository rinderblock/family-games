// Service worker: precache everything, serve cache-first. Bump VERSION on any change.
const VERSION = 'v11';
const CACHE = 'family-games-' + VERSION;
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'backgammon/backgammon.css',
  'backgammon/backgammon.js',
  'backgammon/engine.js',
  'backgammon/',
  'backgammon/index.html',
  'common/cards.css',
  'common/cards.js',
  'common/hairline-kernel.js',
  'common/hairline.css',
  'common/motion.js',
  'common/theme.js',
  'cribbage/cribbage.css',
  'cribbage/cribbage.js',
  'cribbage/',
  'cribbage/index.html',
  'dice/dice.css',
  'dice/dice.js',
  'dice/',
  'dice/index.html',
  'gems/gems.css',
  'gems/gems.js',
  'gems/',
  'gems/index.html',
  'hearts/hearts.css',
  'hearts/hearts.js',
  'hearts/',
  'hearts/index.html',
  'home/backgammon.js',
  'home/cribbage.js',
  'home/dice.js',
  'home/gems.js',
  'home/hearts.js',
  'home/maze.js',
  'home/solitaire.js',
  'home/spades.js',
  'home/sudoku.js',
  'home/tienlen.js',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'maze/',
  'maze/index.html',
  'maze/maze.css',
  'maze/maze.js',
  'setup/',
  'setup/index.html',
  'solitaire/',
  'solitaire/index.html',
  'solitaire/solitaire.css',
  'solitaire/solitaire.js',
  'spades/',
  'spades/index.html',
  'spades/spades.css',
  'spades/spades.js',
  'sudoku/engine.js',
  'sudoku/',
  'sudoku/index.html',
  'sudoku/sudoku.css',
  'sudoku/sudoku.js',
  'tienlen/',
  'tienlen/index.html',
  'tienlen/tienlen.css',
  'tienlen/tienlen.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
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
