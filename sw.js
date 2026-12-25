const V = 'chapters-m-68';

const CORE_SHELL = [
  './',
  './index.html',
  './styles.css',
  './config.js',
  './clean-media.js',
  './googleDriveProvider.js',
  './auth.js',
  './preview-card.js',
  './cloudview.js',
  './app.js',
  './chapter-view.html',
  './chapter-page.css',
  './chapter-page.js',
  './manifest.webmanifest'
];

const OPT_SHELL = [
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './start-sample.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(V);
    await cache.addAll(CORE_SHELL);
    await Promise.allSettled(
      OPT_SHELL.map((url) =>
        fetch(url, { cache: 'no-cache' }).then((res) => {
          if (res.ok) return cache.put(url, res);
        })
      )
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((k) => k !== V).map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(V);
    try {
      const fresh = await fetch(req, { cache: 'no-cache' });
      if (fresh && fresh.ok) {
        cache.put(req, fresh.clone());
      }
      return fresh;
    } catch {
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;
      if (req.mode === 'navigate') {
        const fallback = await cache.match('./index.html');
        if (fallback) return fallback;
      }
      return Response.error();
    }
  })());
});
