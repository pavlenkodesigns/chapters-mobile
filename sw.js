// Rozdily: застосунок відкривається з пам’яті телефона, не чекаючи інтернету (2.16.0).
// Файли однієї версії лежать в одній коробці V, тому старі з новими не змішуються.
// Нова версія тихо завантажується, поки застосунок відкритий, і з’являється після наступного відкриття.
const V = 'chapters-m-89', Q = '?v=' + V.slice(11);

// без цих файлів застосунок не працює: або складаємо всі разом, або лишаємося на попередній версії
const SHELL = [
  './',
  './config.js',
  ...['styles.css', 'parts.css', 'pdf-view.css', 'wide.css', 'open.js', 'clean-media.js', 'pdf-doc.js', 'pdf-view.js', 'pdf-clean.js', 'docs.js', 'lite-video.js', 'keeper.js', 'covers.js', 'googleDriveProvider.js', 'auth.js', 'preview-card.js', 'parts.js', 'wide.js', 'cards.js', 'crop.js', 'making.js', 'develop.js', 'links.js', 'folders.js', 'voice-rec.js', 'frost.js', 'cloudview.js', 'app.js', 'guide-film.js', 'guide.js', 'guide.css',
    'chapter-view.html', 'chapter-page.css', 'chapter-page.js'].map((f) => './' + f + Q)
];
const EXTRA = [
  './manifest.webmanifest',
  './icons/icon-192.png' + Q,
  './icons/apple-touch-icon.png' + Q,
  './icons/favicon-32.png' + Q,
  './start-sample.jpg'
];
const PHOTOS = './fly-days-1.webp';  // готові фото для анімації відкриття: великий файл, тож зі старої коробки переносимо, а не качаємо знову

// бібліотека, яка показує документи PDF (2.23.0, папка pdfjs/): велика, тож завантажується, лише коли вперше знадобилася, і лежить у власній
// коробці — нова версія застосунку її не викидає. Змінюється сама бібліотека — змінюється й назва папки, і назва коробки
const LIBS = 'rozdily-lib-pdf-', LIB = LIBS + '6.5.438';
// так само фото для інструкції «Як це працює» (2.28.0, папка guide/): їх видно лише в ній. Змінюються самі фото — змінюється й число в назві
const PICS = 'rozdily-pics-guide-', PIC = PICS + '1';
async function own(req, name) {
  let box = null; const url = req.url.split('?')[0];
  try { box = await caches.open(name); const hit = await box.match(url); if (hit) return hit; } catch {}
  const r = await net(req);
  if (box && r.status === 200) box.put(url, r.clone()).catch(() => {});
  return r;
}

// сайт мовчить 20 секунд — вважаємо, що інтернету немає: завислий запит не дав би увімкнутися новій версії
async function net(what) {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 20000);
  try { return await fetch(what, { cache: 'no-cache', signal: stop.signal }); } finally { clearTimeout(t); }
}

async function fill() {
  const box = await caches.open(V);
  const got = await Promise.all(SHELL.map(async (f) => {
    const r = await net(f);
    if (!r.ok) throw new Error(f + ' ' + r.status);
    // тестова версія на Cloudflare: звідти chapter-view.html приходить після переадресації, а таку відповідь браузер у вікні не відкриє.
    // Кладемо ту саму сторінку як звичайну (2.29.0)
    return [f, r.redirected ? new Response(await r.blob(), { headers: { 'content-type': r.headers.get('content-type') || 'text/html' } }) : r];
  }));
  // сайт ще роздає сторінку іншої версії: нічого не складаємо, спробуємо наступного разу
  if (!(await got[0][1].clone().text()).includes('app.js' + Q)) throw new Error('інша версія');
  await Promise.all(got.map(([f, r]) => box.put(f, r)));
  await Promise.allSettled([
    ...EXTRA.map(async (f) => { const r = await net(f); if (r.ok) await box.put(f, r); }),
    (async () => { const r = (await caches.match(PHOTOS)) || (await fetch(PHOTOS)); if (r.ok) await box.put(PHOTOS, r); })()
  ]);
}

self.addEventListener('install', (event) => {
  event.waitUntil(fill().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => (k.startsWith('chapters-m-') && k !== V) || (k.startsWith(LIBS) && k !== LIB) || (k.startsWith(PICS) && k !== PIC)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

let refill = null;
self.addEventListener('fetch', (event) => {
  const req = event.request, url = new URL(req.url), root = new URL('./', self.location.href).pathname;
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  for (const [dir, name] of [['pdfjs/', LIB], ['guide/', PIC]]) if (url.pathname.startsWith(root + dir)) { event.respondWith(own(req, name)); return; }
  const home = req.mode === 'navigate' && (url.pathname === root || url.pathname === root + 'index.html');

  event.respondWith((async () => {
    let box = null;
    try {
      box = await caches.open(V);
      const hit = await box.match(home ? './' : req);  // свої файли впізнаємо разом із позначкою ?v=
      if (hit) return hit;
    } catch {}
    // решта (політика, перевірка зв’язку, розділ за посиланням) і все, чого в коробці немає, — з інтернету
    try {
      const fresh = await net(req);
      // телефон почистив свою пам’ять: складаємо коробку знову
      if (home && fresh.ok && !refill) refill = fill().catch(() => {}).then(() => { refill = null; });
      return fresh;
    } catch {
      const old = box && ((await box.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' && (await box.match('./'))));
      return old || Response.error();
    }
  })());
  if (home) event.waitUntil((async () => { await new Promise((r) => setTimeout(r, 1500)); await refill; })());
});
