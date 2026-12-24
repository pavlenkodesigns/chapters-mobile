/* Chapters: помічник для посилань на розділ (працює в Cloudflare Pages, 24.12.2026).

   Навіщо. Коли посилання надсилають у Telegram, WhatsApp чи iMessage, месенджер сам відкриває сторінку й бере з її заголовка назву,
   опис і картинку. Скриптів він не виконує, тому звичайна сторінка (c.html) для всіх розділів виглядала б однаково. Помічник
   підставляє в ту саму сторінку назву, дати й обкладинку саме цього розділу. Людині відкривається той самий розділ, що й раніше.

   Адреси:
     /c/<id картки розділу в Google Drive>            — сторінка розділу з превʼю
     /c/<id картки розділу в Google Drive>/<мітка>.jpg — картинка превʼю (мітка змінюється разом із картинкою)

   Звідки дані. Нічого не зберігаємо й не записуємо: назва, дати й номер картинки лежать в описі картки розділу в Google Drive
   автора, картинка — поруч із карткою (chapters/links/). Читаємо їх тим самим ключем Google, що й сторінка (config.js): він бачить
   лише файли, відкриті «усім, у кого є посилання». Автор закрив доступ — немає ні розділу, ні превʼю.
   Секретів тут немає. Опис картки: {"chapters":1,"t":"назва","d":"дати","p":"id картинки","v":"мітка"}. */

const SITE = 'https://pavlenkodesigns.github.io/';   // сайт, для якого створено ключ Google: без цієї адреси він не відповідає
const API = 'https://www.googleapis.com/drive/v3/files/';           // відомості про файл
const LOAD = 'https://www.googleapis.com/download/drive/v3/files/'; // сам файл: на цій адресі Google не рахує завантажень (2.11.3)
const ID = /^[A-Za-z0-9_-]{10,200}$/;
const PIC_MAX = 2 * 1024 * 1024;
const PIC_TTL = 600;                                  // картинка живе в кеші 10 хвилин: закрили доступ — скоро зникне й вона

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const line = (s, n) => {
  const t = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  return [...t].length > n ? [...t].slice(0, n - 1).join('').trimEnd() + '…' : t;
};

async function googleKey(env, url) {
  const r = await env.ASSETS.fetch(new URL('/config.js', url));
  const m = r.ok && /googleApiKey:\s*'([A-Za-z0-9_-]{20,80})'/.exec(await r.text());
  return m ? m[1] : '';
}
// запит до Google: коротке очікування й одна повторна спроба, щоб месенджер не пішов без превʼю через випадковий збій
async function google(path, key, from = API) {
  let last = null;
  for (let n = 0; n < 2; n++) {
    try {
      const r = await fetch(from + path + (path.includes('?') ? '&' : '?') + 'key=' + key, { headers: { Referer: SITE }, signal: AbortSignal.timeout(4000) });
      if (r.ok || r.status === 404) return r;
      last = r;
    } catch (_) { last = null; }
  }
  return last;
}
// картка розділу: { gone } — закрита чи видалена; { info } — що показати; {} — Google зараз не відповів або картка стара
async function card(id, key) {
  const r = key && await google(encodeURIComponent(id) + '?fields=description,trashed,mimeType', key);
  if (!r) return {};
  if (r.status === 404) return { gone: true };
  if (!r.ok) return {};
  let j = null, d = null;
  try { j = await r.json(); } catch (_) { return {}; }
  if (j.trashed) return { gone: true };
  try { d = JSON.parse(j.description || ''); } catch (_) {}
  if (!d || d.chapters !== 1 || j.mimeType !== 'application/json') return {};
  return { info: { t: line(d.t, 200) || 'Розділ', d: line(d.d, 120), p: ID.test(d.p || '') ? d.p : '', v: /^[A-Za-z0-9]{1,24}$/.test(d.v || '') ? d.v : '1' } };
}

const base = { 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex' };

async function page(id, url, env) {
  // «/c» — це c.html: Cloudflare Pages віддає сторінки без .html
  const src = await env.ASSETS.fetch(new URL('/c', url));
  if (!src.ok) return new Response('Chapters', { status: 502, headers: base });
  // на GitHub сторінка лежить у папці сайту, тому адреси файлів у ній відносні; тут вона відкрита як /c/<id>
  let html = (await src.text()).replace(/ (href|src)="(?!https?:|\/|#|data:)/g, ' $1="/');
  const { info, gone } = await card(id, await googleKey(env, url));
  if (info) {
    // «?2» у кінці — нове превʼю того самого розділу (cloudview.js, linkUrl): месенджер має вважати це окремою адресою
    const here = `${url.origin}/c/${id}`, mark = /^\?\d{1,4}$/.test(url.search) ? url.search : '', alt = info.d ? `${info.t}, ${info.d}` : info.t;
    const tags = [
      ['og:type', 'article'], ['og:site_name', 'Chapters'], ['og:locale', 'uk_UA'], ['og:url', here + mark], ['og:title', info.t],
      ['og:description', info.d || 'Розділ у Chapters'],
      ...(info.p ? [['og:image', `${here}/${info.v}.jpg`], ['og:image:type', 'image/jpeg'], ['og:image:width', '1200'], ['og:image:height', '630'], ['og:image:alt', alt]] : [])
    ].map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`).join('\n')
      + (info.p ? '\n<meta name="twitter:card" content="summary_large_image">' : '');
    html = html.replace(/<meta property="og:[^>]*>\s*/g, '')
      .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${esc(alt)}">\n${tags}`)
      .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(info.t)} · Chapters</title>`);
  }
  return new Response(html, {
    status: gone ? 404 : 200,
    headers: { ...base, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-chapters': info ? 'card' : gone ? 'gone' : 'plain' }
  });
}

async function picture(id, url, env, ctx) {
  const cache = typeof caches !== 'undefined' && caches.default, key = new Request(url.origin + url.pathname);
  const hit = cache && await cache.match(key);
  if (hit) return hit;
  const k = await googleKey(env, url), { info } = await card(id, k);
  const none = () => new Response(null, { status: 404, headers: { ...base, 'cache-control': 'no-store' } });
  if (!info || !info.p) return none();
  // Google іноді на час не віддає файли мережам, з яких багато запитів, і відмовляє аж за 6–10 секунд (так було 23 і 24.12.2026
  // на звичайній адресі). Ту саму картинку він віддає й з адреси, з якої її показує сам Google Drive. Месенджер довго не чекає,
  // тому питаємо обидва шляхи одразу й беремо того, хто відповів першим
  const file = encodeURIComponent(info.p);
  const take = async (via, r) => {
    const type = (r && r.ok && r.headers.get('content-type') || '').split(';')[0];
    if (!/^image\/(jpeg|png|webp)$/.test(type) || Number(r.headers.get('content-length')) > PIC_MAX) throw new Error(via);
    const body = await r.arrayBuffer();
    if (!body.byteLength || body.byteLength > PIC_MAX) throw new Error(via);
    return { via, type, body };
  };
  let got;
  try {
    got = await Promise.any([
      google(file + '?alt=media', k, LOAD).then(r => take('key', r)),
      fetch(`https://lh3.googleusercontent.com/d/${file}=w1200`, { signal: AbortSignal.timeout(8000) }).then(r => take('lh3', r))
    ]);
  } catch (_) { return none(); }
  const out = new Response(got.body, {
    headers: { ...base, 'content-type': got.type, 'cache-control': `public, max-age=${PIC_TTL}`, 'x-chapters': got.via }
  });
  if (cache) ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}

export async function onRequest(ctx) {
  const { request, env, params } = ctx, url = new URL(request.url), [id, pic, more] = [].concat(params.path || []);
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  let res;
  if (!id) res = await env.ASSETS.fetch(request);                               // /c — звичайна c.html
  else if (!ID.test(id) || more !== undefined) res = new Response('Chapters: немає такої сторінки', { status: 404, headers: { ...base, 'content-type': 'text/plain; charset=utf-8' } });
  else if (pic === undefined) res = await page(id, url, env);
  else if (/^[A-Za-z0-9]{1,24}\.jpg$/.test(pic)) res = await picture(id, url, env, ctx);
  else res = new Response(null, { status: 404, headers: base });
  return request.method === 'HEAD' ? new Response(null, res) : res;
}
