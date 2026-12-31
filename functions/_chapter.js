/* Rozdily: розділ за посиланням (помічник на Cloudflare Pages, з 24.12.2026; коди замість номерів файлів — 2.14.0, 25.12.2026).

   Навіщо помічник. Коли посилання надсилають у Telegram, WhatsApp чи iMessage, месенджер сам відкриває сторінку й бере з її заголовка
   назву, опис і картинку. Скриптів він не виконує, тому звичайна сторінка (c.html) для всіх розділів виглядала б однаково. Помічник
   підставляє в ту саму сторінку назву, дати й обкладинку саме цього розділу. А ще він стоїть між читачем і Google Drive автора:
   номерів файлів, за якими Google називає власника, читач не отримує (див. _codes.js).

   Адреси (тут — усе, що стосується одного розділу; самі маршрути — r/ і c/):
     /r/<код розділу>              — сторінка розділу з превʼю
     /r/<код розділу>/<мітка>.jpg  — картинка превʼю (мітка змінюється разом із картинкою)
     /r/<код розділу>/doc          — вміст розділу для сторінки; номери файлів у ньому замінено на коди (?from=120 — продовження)
     /c/<номер файлу>…             — те саме для посилань, надісланих до 2.14.0

   Звідки дані. Нічого не зберігаємо й не записуємо: сторінка розділу лежить у Google Drive автора (chapters/links/), назва, дати й
   номер картинки — в її описі: {"chapters":1,"t":"назва","d":"дати","p":"номер картинки","v":"мітка"}. Автор закрив доступ —
   немає ні розділу, ні превʼю. */
import { ID, seal, ready } from './_codes.js';
import { googleKey, info, load, refusal, isPage } from './_google.js';

const PIC_MAX = 2 * 1024 * 1024;
const PIC_TTL = 600;         // картинка живе в кеші 10 хвилин: закрили доступ — скоро зникне й вона
const DOC_MAX = 40 * 1024 * 1024;
const PART = 120;            // стільки файлів розділу віддаємо за раз: на безкоштовному Cloudflare запит має вкластися в 10 мс роботи

export const base = { 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' };
export const none = (status = 404) => new Response(null, { status, headers: { ...base, 'cache-control': 'no-store' } });
export const only = request => request.method === 'GET' || request.method === 'HEAD' ? null : new Response(null, { status: 405, headers: { ...base, allow: 'GET, HEAD' } });

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const line = (s, n) => {
  const t = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  return [...t].length > n ? [...t].slice(0, n - 1).join('').trimEnd() + '…' : t;
};

// картка розділу: { gone } — закрита чи видалена; { info } — що показати; {} — Google зараз не відповів або картка стара
async function card(id, key) {
  const r = key && await info(id, 'description,trashed,mimeType', key);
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

async function page(id, here, url, env) {
  // «/c» — це c.html: Cloudflare Pages віддає сторінки без .html
  const src = await env.ASSETS.fetch(new URL('/c', url));
  if (!src.ok) return new Response('Rozdily', { status: 502, headers: base });
  // на GitHub сторінка лежить у папці сайту, тому адреси файлів у ній відносні; тут вона відкрита як /r/<код>
  let html = (await src.text()).replace(/ (href|src)="(?!https?:|\/|#|data:)/g, ' $1="/');
  const { info: c, gone } = id ? await card(id, await googleKey(env, url)) : { gone: true };
  if (c) {
    // «?2» у кінці — нове превʼю того самого розділу (cloudview.js, linkUrl): месенджер має вважати це окремою адресою
    const full = url.origin + here, mark = /^\?\d{1,4}$/.test(url.search) ? url.search : '', alt = c.d ? `${c.t}, ${c.d}` : c.t;
    const tags = [
      ['og:type', 'article'], ['og:site_name', 'Rozdily'], ['og:locale', 'uk_UA'], ['og:url', full + mark], ['og:title', c.t],
      ['og:description', c.d || 'Розділ у Rozdily'],
      ...(c.p ? [['og:image', `${full}/${c.v}.jpg`], ['og:image:type', 'image/jpeg'], ['og:image:width', '1200'], ['og:image:height', '630'], ['og:image:alt', alt]] : [])
    ].map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`).join('\n')
      + (c.p ? '\n<meta name="twitter:card" content="summary_large_image">' : '');
    html = html.replace(/<meta property="og:[^>]*>\s*/g, '')
      .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${esc(alt)}">\n${tags}`)
      .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(c.t)} · Rozdily</title>`);
  }
  return new Response(html, {
    status: gone ? 404 : 200,
    headers: { ...base, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-chapters': c ? 'card' : gone ? 'gone' : 'plain' }
  });
}

async function picture(id, url, env, ctx) {
  const cache = typeof caches !== 'undefined' && caches.default, key = new Request(url.origin + url.pathname);
  const hit = cache && await cache.match(key);
  if (hit) return hit;
  const k = await googleKey(env, url), { info: c } = id ? await card(id, k) : {};
  if (!c || !c.p) return none();
  // Google іноді на час не віддає файли мережам, з яких багато запитів, і відмовляє аж за 6–10 секунд (так було 23 і 24.12.2026
  // на звичайній адресі). Ту саму картинку він віддає й з адреси, з якої її показує сам Google Drive. Месенджер довго не чекає,
  // тому питаємо обидва шляхи одразу й беремо того, хто відповів першим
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
      load(c.p, k).then(r => take('key', r)),
      fetch(`https://lh3.googleusercontent.com/d/${encodeURIComponent(c.p)}=w1200`, { signal: AbortSignal.timeout(8000) }).then(r => take('lh3', r))
    ]);
  } catch (_) { return none(); }
  const out = new Response(got.body, { headers: { ...base, 'content-type': got.type, 'cache-control': `public, max-age=${PIC_TTL}`, 'x-chapters': got.via } });
  if (cache) ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}

/* --- вміст розділу. Сторінка розділу в Google Drive — це JSON: оформлення (body, буває великим) і список файлів (media) з номерами.
   Оформлення передаємо байтами як є, а розбираємо лише кінець, від слова "media": так помічник встигає навіть із великим розділом --- */
const MEDIA = new TextEncoder().encode('"media"'), HEAD = /^\s*\{\s*"chapters_link"\s*:\s*1\s*,/;
const KINDS = { bg: 'p', img: 'p', vthumb: 'p', vid: 'v', aud: 'a', doc: 'd' };  // який код дати файлу: p — картинка, v — відео, a — голосове, d — документ PDF
// де починається останнє "media": […]. Усередині рядків лапки завжди з «\», тому з оформленням це слово не сплутати
function mediaAt(b) {
  for (let i = b.length - MEDIA.length; i > 0; i--) {
    if (b[i] !== 34 || !MEDIA.every((c, n) => b[i + n] === c)) continue;
    let n = i + MEDIA.length;
    while (b[n] === 32 || b[n] === 58) n++;  // пропуски й двокрапка
    if (b[n] === 91) return i;
  }
  return -1;
}
async function sealed(env, m) {
  const kind = m && KINDS[m.k], o = { k: String((m && m.k) || '') };
  if (!kind) return o;
  if (ID.test(m.id || '')) o.f = await seal(env, kind, m.id);
  if (ID.test(m.p || '')) o.p = await seal(env, 'p', m.p);
  if (m.t) o.t = String(m.t).slice(0, 60);
  if (kind === 'd' && m.n > 0) o.n = Math.floor(Number(m.n)) || 0;  // розмір документа: сторінка знає, брати його цілим чи частинами
  return o;
}
async function content(id, url, env) {
  if (!ready(env)) return none(503);  // секрет ще не вставлено в налаштування Cloudflare
  if (!id) return none();
  const key = await googleKey(env, url), r = await load(id, key);
  if (!r || !r.ok || isPage(r)) {
    let why = await refusal(r);
    // Google не віддає файл, але про нього каже: якщо доступ уже закрито, марно радити спробувати пізніше
    if (why !== 404) { const i = await info(id, 'id', key); if (i && i.status === 404) why = 404; }
    return none(why);
  }
  const b = new Uint8Array(await r.arrayBuffer()), at = b.length <= DOC_MAX && HEAD.test(new TextDecoder().decode(b.subarray(0, 60))) ? mediaAt(b) : -1;
  let tail = null; try { if (at > 0) tail = JSON.parse('{' + new TextDecoder().decode(b.subarray(at))); } catch (_) {}
  if (!tail || !Array.isArray(tail.media)) return none(415);  // відкритий файл, але не розділ Rozdily
  const from = Math.max(0, Number(url.searchParams.get('from')) || 0), total = tail.media.length;
  const media = await Promise.all(tail.media.slice(from, from + PART).map(m => sealed(env, m)));
  const headers = { ...base, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (from) return new Response(JSON.stringify({ media, total }), { headers });
  const { media: _, made, updated, ...rest } = tail;  // коли розділ зробили й оновили, читачеві не потрібно
  const end = new TextEncoder().encode(JSON.stringify({ media, total, ...rest }).slice(1)), all = new Uint8Array(at + end.length);
  all.set(b.subarray(0, at)); all.set(end, at);
  return new Response(all, { headers });
}

// один розділ. id — номер його сторінки в Google Drive ('' — код хибний), here — адреса на нашому сайті, rest — що після неї
export async function chapter(ctx, id, here, rest) {
  const { request, env } = ctx, url = new URL(request.url), [what, more] = rest, no = only(request);
  if (no) return no;
  let res;
  if (more !== undefined) res = none();
  else if (what === undefined) res = await page(id, here, url, env);
  else if (what === 'doc') res = await content(id, url, env);
  else if (/^[A-Za-z0-9]{1,24}\.jpg$/.test(what)) res = await picture(id, url, env, ctx);
  else res = none();
  return request.method === 'HEAD' ? new Response(null, res) : res;
}
