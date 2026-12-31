/* Rozdily: /look?u=<адреса сторінки, base64url> — картинка й назва сторінки для рядка посилання в застосунку (2.24.0, 31.12.2026).

   Навіщо помічник. Браузер не дає застосунку прочитати чужу сторінку, тож картинку й назву бере помічник: відкриває адресу один раз, як
   це роблять месенджери, знаходить у її заголовку og:title і og:image й одразу передає картинку далі. Нічого не зберігає й не записує:
   маленьку картинку зберігає сам телефон (links.js).

   Відповідь: тіло — картинка як є (jpeg, png, webp, gif, avif, до 6 МБ), заголовок x-look — base64url від { t: назва, s: сайт }.
   200 — картинка є; 204 — сторінку прочитали, а картинки немає; 502 — сторінка не відповіла чи не пускає; 400 — це не адреса сторінки.

   Обережність. Відкриваємо лише звичайні адреси http(s): без паролів, чужих портів, голих номерів і внутрішніх назв, і те саме
   перевіряємо після кожного переадресування. Саму сторінку не віддаємо ніколи, лише картинку й назву. */
import { base, chapter, only } from './_chapter.js';
import { ID, ready, unseal } from './_codes.js';

const APP = 'https://pavlenkodesigns.github.io';        // застосунок живе тут; іншим сайтам відповідь браузер не покаже. Буде власний домен — змінити
const UA = 'Mozilla/5.0 (compatible; LinkPreview/1.0)';
const HTML_MAX = 700 * 1024, PIC_MAX = 6 * 1024 * 1024, HOPS = 5, PAGE_MS = 9000, PIC_MS = 9000;
const PIC = /^image\/(jpeg|pjpeg|jpg|png|webp|gif|avif)$/, INNER = /(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|private|test|invalid|onion|arpa)$/;

const td = new TextDecoder();
const unpack = s => td.decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
const pack = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const type = r => (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
const shut = r => { try { if (r && r.body) r.body.cancel().catch(() => {}); } catch (_) {} };

// адреса, яку можна відкрити, або null
export function good(s, from) {
  let u; try { u = new URL(s, from); } catch (_) { return null; }
  const h = u.hostname.replace(/\.$/, '');
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port || u.href.length > 4000) return null;
  if (!h.includes('.') || /[[\]:]/.test(h) || /^[\d.]+$/.test(h) || INNER.test(h)) return null;
  u.hash = ''; return u;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\u2019', nbsp: ' ', laquo: '«', raquo: '»', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bdquo: '„', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™' };
const chr = n => { try { return n > 31 ? String.fromCodePoint(n) : ' '; } catch (_) { return ''; } };
const plain = s => String(s || '').replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/gi, (m, x, d, k) => x ? chr(parseInt(x, 16)) : d ? chr(+d) : ENT[k.toLowerCase()] || m).replace(/[\s\u0000-\u001f\u200b\ufeff]+/g, ' ').trim();
const cut = (s, n) => [...s].length > n ? [...s].slice(0, n - 1).join('').trimEnd() + '…' : s;
const attrs = tag => { const a = {}; for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) a[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? ''; return a; };

// замість сторінки — вхід або перевірка «чи ти не робот»: така назва лише заплутає, у рядку лишиться адреса сайту
const WALL = /^(увійти|увійдіть|вхід|войти|вход|log ?in|login|sign ?in|just a moment|attention required|access denied|are you (a )?(human|robot)|robot check|captcha)(?![\p{L}\d])/iu;
// назва, сайт і адреси картинок із заголовка сторінки
export function parse(html, from) {
  const meta = {}, pics = [], icons = [];
  for (const [tag] of html.matchAll(/<meta\b[^>]{0,6000}>/gi)) { const a = attrs(tag), k = (a.property || a.name || a.itemprop || '').toLowerCase(); if (k && a.content && !(k in meta)) meta[k] = plain(a.content); }
  for (const [tag] of html.matchAll(/<link\b[^>]{0,3000}>/gi)) { const a = attrs(tag), k = (a.rel || '').toLowerCase(); if (!a.href) continue; if (k === 'image_src') pics.push(plain(a.href)); else if (/^apple-touch-icon/.test(k)) icons.push(plain(a.href)); }
  let t = meta['og:title'] || meta['twitter:title'] || ''; if (!t) { t = plain((/<title\b[^>]*>([^<]{1,2000})/i.exec(html) || [])[1]); if (WALL.test(t)) t = ''; }
  const all = [meta['og:image:secure_url'], meta['og:image'], meta['og:image:url'], meta['twitter:image'], meta['twitter:image:src'], meta.image, meta.thumbnailurl, ...pics, ...icons].filter(Boolean).map(x => good(x, from)).filter(Boolean).map(u => u.href);
  return { t: /\ufffd/.test(t) ? '' : cut(t, 200), s: cut(meta['og:site_name'] || '', 80), pics: [...new Set(all)].slice(0, 4) };
}

// початок сторінки: до кінця її заголовка. Кодування — з відповіді або з самої сторінки (старі українські сайти — windows-1251)
async function head(r) {
  const rd = r.body.getReader(), dec = new TextDecoder(), parts = []; let n = 0, s = '';
  while (n < HTML_MAX) {
    const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; const at = Math.max(0, s.length - 8); s += dec.decode(value, { stream: true });
    if ((s.indexOf('</head', at) >= 0 || s.indexOf('<body', at) >= 0) && s.includes('og:image')) break;
  }
  rd.cancel().catch(() => {});
  const cs = ((/charset=["']?([\w-]+)/i.exec(r.headers.get('content-type') || '') || /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(s.slice(0, 5000)) || [])[1] || 'utf-8').toLowerCase();
  if (!/^(utf-?8|us-ascii)$/.test(cs)) { try { const d = new TextDecoder(cs); s = parts.map(p => d.decode(p, { stream: true })).join(''); } catch (_) {} }
  return s;
}

// відкрити адресу, самі йдемо за переадресуваннями. Повертає { r, u } або null
async function go(u, accept, ms) {
  const signal = AbortSignal.timeout(ms);
  for (let i = 0; u && i <= HOPS; i++) {
    const r = await fetch(u.href, { redirect: 'manual', signal, headers: { 'user-agent': UA, accept, 'accept-language': 'uk,en;q=0.8' } });
    const to = r.status > 299 && r.status < 400 && r.headers.get('location'); if (!to) return { r, u };
    shut(r); u = good(to, u.href);
  }
  return null;
}
const json = async url => { const x = await go(good(url), 'application/json', PAGE_MS); if (!x || !x.r.ok) { shut(x && x.r); return null; } try { return await x.r.json(); } catch (_) { return null; } };

// сайти, які самі кажуть назву й картинку коротшим шляхом (oEmbed): їхні сторінки великі, а роботам часто відмовляють
const TUBE = /^\/(?:watch\/?\?(?:[^#]*&)?v=|shorts\/|live\/|embed\/)([\w-]{11})(?![\w-])/;
async function known(u) {
  const h = u.hostname.replace(/^(www|m|music)\./, ''), v = h === 'youtu.be' ? (/^\/([\w-]{11})(?![\w-])/.exec(u.pathname) || [])[1] : h === 'youtube.com' ? (TUBE.exec(u.pathname + u.search) || [])[1] : '';
  if (v) { const j = await json('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + v)); return { t: cut(plain(j && j.title), 200), s: 'YouTube', pics: [`https://i.ytimg.com/vi/${v}/mqdefault.jpg`] }; }  // ця картинка — без чорних смуг
  if (/(^|\.)tiktok\.com$/.test(h)) { const j = await json('https://www.tiktok.com/oembed?url=' + encodeURIComponent(u.href)); if (j && j.thumbnail_url) return { t: cut(plain(j.title || j.author_name), 200), s: 'TikTok', pics: [j.thumbnail_url] }; }
  return null;
}

// розділ Rozdily за посиланням: питати власну адресу через інтернет не можна, тож беремо просто тут
async function ours(ctx, u, host) {
  if (u.hostname !== host && !/(^|\.)(my-chapters\.pages\.dev|rozdily\.workers\.dev)$/.test(u.hostname)) return null;
  const [, kind, code] = /^\/([rc])\/([\w-]{10,300})\/?$/.exec(u.pathname) || [], x = kind === 'r' ? ready(ctx.env) && await unseal(ctx.env, 'c', code) : kind && ID.test(code) ? { id: code } : null;
  if (!x) return { t: '', s: 'Rozdily', pics: [] };
  const here = `/${kind}/${code}`, r = await chapter(ctx, x.id, here, []); if (!r.ok) return { t: '', s: 'Rozdily', pics: [] };
  const p = parse(await r.text(), u.href), pic = p.pics[0] && /\/([A-Za-z0-9]{1,24}\.jpg)$/.exec(p.pics[0]);
  return { t: p.t, s: 'Rozdily', pics: [], pic: pic && await chapter(ctx, x.id, here, [pic[1]]) };
}

export async function onRequest(ctx) {
  const { request } = ctx, url = new URL(request.url), no = only(request); if (no) return no;
  const own = { ...base, 'cache-control': 'no-store', 'access-control-allow-origin': APP, 'access-control-expose-headers': 'x-look' };
  const say = (status, look, r) => new Response(r ? r.body : null, { status, headers: { ...own, ...(look ? { 'x-look': pack(JSON.stringify({ t: look.t, s: look.s })) } : {}), ...(r ? { 'content-type': type(r), 'content-security-policy': "default-src 'none'" } : {}) } });
  let u = null; try { u = good(unpack(url.searchParams.get('u') || '')); } catch (_) {}
  if (!u) return say(400);
  if (request.method === 'HEAD') return say(204);
  let look = null;
  try {
    look = await ours(ctx, u, url.hostname) || await known(u);
    if (!look) {
      const x = await go(u, 'text/html,application/xhtml+xml,image/webp,image/jpeg,image/png;q=0.9,*/*;q=0.5', PAGE_MS); if (!x) return say(502);
      if (!x.r.ok) { shut(x.r); return say(502); }
      if (PIC.test(type(x.r)) && !(Number(x.r.headers.get('content-length')) > PIC_MAX)) return say(200, { t: '', s: '' }, x.r);  // посилання на саму картинку
      if (!/html|xml/.test(type(x.r)) || !x.r.body) { shut(x.r); return say(204, { t: '', s: '' }); }
      look = parse(await head(x.r), x.u.href);
    }
  } catch (_) { return say(502); }
  if (look.pic && look.pic.ok) return say(200, look, look.pic);
  for (const p of look.pics) {
    try {
      const x = await go(good(p), 'image/webp,image/jpeg,image/png,image/*;q=0.6', PIC_MS); if (!x) continue;
      if (x.r.ok && x.r.body && PIC.test(type(x.r)) && !(Number(x.r.headers.get('content-length')) > PIC_MAX)) return say(200, look, x.r);
      shut(x.r);
    } catch (_) {}
  }
  return say(204, look);
}
