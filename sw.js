// Сервіс-воркер: зберігає статичну оболонку застосунку, щоб він відкривався без мережі.
// Запити до Google API / Worker (інший домен) і динамічні запити не кешуються.
const V = 'chapters-m-8';
const CORE_SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'config.js', 'googleDriveProvider.js', 'auth.js', 'cloudview.js', 'manifest.webmanifest'];
const OPT_SHELL = ['icons/icon-192.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
const ALL_SHELL = CORE_SHELL.concat(OPT_SHELL);

function isShellRequest(url) {
  const base = self.location.href.replace(/[^/]*$/, '');
  const rel = url.href.startsWith(base) ? url.href.slice(base.length).split('?')[0].split('#')[0] : '';
  return ALL_SHELL.includes(rel || './');
}

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(async c => {
    await c.addAll(CORE_SHELL);
    await Promise.allSettled(OPT_SHELL.map(async u => {
      const res = await fetch(u);
      if (res.ok) await c.put(u, res);
    }));
  }).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const url = new URL(r.url);
  if (url.origin !== location.origin) return;

  if (r.mode === 'navigate') {
    e.respondWith(caches.open(V).then(async c => {
      try {
        const res = await fetch(r);
        if (res.ok) c.put('index.html', res.clone());
        return res;
      } catch (err) {
        return (await c.match('index.html')) || (await c.match('./')) || new Response('Немає мережі', { status: 503 });
      }
    }));
    return;
  }

  if (!isShellRequest(url)) return;

  e.respondWith(caches.open(V).then(async c => {
    const hit = await c.match(r, { ignoreSearch: true });
    const net = fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; }).catch(() => null);
    return hit || (await net) || new Response('Немає мережі', { status: 503 });
  }));
});
