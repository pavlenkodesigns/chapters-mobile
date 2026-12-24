/* Chapters: розділ за посиланням (2.10.0). Сторінку c.html відкриває людина, якій надіслали посилання на розділ, — без входу
   в Google і без застосунку. Розділ лежить у Google Drive автора (chapters/links/<id розділу>.json), доступ до нього й до його фото,
   відео та голосових відкрито «усім, у кого є посилання». Сторінка читає їх ключем Google (googleApiKey у config.js): він дозволяє
   лише читати відкриті за посиланням файли. Оформлення й скрипт розділу — ті самі, що в застосунку, у файлі розділу й у програмі
   на комп’ютері (chapter-page.css, chapter-page.js), тож розділ виглядає так само.
   Вміст розділу приходить ззовні, тому перед показом лишаємо в ньому тільки те, з чого складається сторінка розділу:
   без скриптів, форм, вбудованих сторінок і чужих адрес файлів. Файли беремо лише з Google Drive за їхнім id. */
(function () {
'use strict';
const KEY = String((window.CHAPTERS_CONFIG || {}).googleApiKey || '').trim();
const API = 'https://www.googleapis.com/drive/v3/files/';
const ID_RE = /^[A-Za-z0-9_-]{10,200}$/;
const fileUrl = id => API + encodeURIComponent(id) + '?alt=media&key=' + encodeURIComponent(KEY);
/* Другий шлях до файлу (2.11.0). Google іноді на час не віддає файли за ключем мережі, з якої багато запитів («схоже на
   автоматичні запити», так було 23 і 24.12.2026), і відмовляє аж за 6–10 секунд. Той самий файл, відкритий за посиланням, він
   віддає й звідти, звідки його показує сам Google Drive: фото — lh3, решту — drive.usercontent. Спершу питаємо ключем; не вийшло —
   беремо другим шляхом, і далі всі файли сторінки — одразу тим шляхом, який спрацював */
let way = 0;  // 0 — ключем, 1 — другим шляхом
const urlOf = (id, w, img) => !w ? fileUrl(id) : img ? 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(id) + '=w1600'
  : 'https://drive.usercontent.google.com/download?export=download&confirm=t&id=' + encodeURIComponent(id);
async function either(fn) {
  const first = way;
  try { return await fn(first); }
  catch (e) { const r = await fn(1 - first).catch(() => { throw e; }); way = 1 - first; return r; }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function msg(title, text, retry) {
  document.title = 'Chapters';
  const box = document.createElement('div'); box.className = 'lv-msg';
  const b = document.createElement('b'); b.textContent = title; box.append(b);
  if (text) { const p = document.createElement('p'); p.textContent = text; box.append(p); }
  if (retry) { const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Спробувати ще раз'; btn.onclick = () => location.reload(); box.append(btn); }
  document.body.replaceChildren(box);
}

/* --- що можна мати на сторінці розділу: теги й атрибути, з яких її складають застосунок і програма на комп’ютері --- */
const TAGS = new Set(['header', 'nav', 'main', 'footer', 'section', 'article', 'aside', 'div', 'span', 'p', 'b', 'i', 'em', 'small', 'strong', 'br',
  'h1', 'h2', 'h3', 'h4', 'a', 'button', 'figure', 'figcaption', 'label', 'input', 'img', 'video', 'audio', 'svg', 'path']);
const ATTRS = new Set(['class', 'id', 'style', 'alt', 'loading', 'type', 'hidden', 'popover', 'popovertarget', 'popovertargetaction', 'aria-label',
  'href', 'target', 'rel', 'data-s', 'data-d', 'data-g', 'controls', 'playsinline', 'webkit-playsinline', 'preload', 'viewbox', 'd', 'src', 'poster']);
const DATA_IMG = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;  // маленька обкладинка, яку зробив телефон
const BAD_CSS = /url\s*\(|expression|@import|javascript:|behavior|\\|<|>/i;
const OK_ATTR = {
  href: v => /^#[A-Za-z0-9_-]{1,80}$/.test(v) || /^https?:\/\/[^\s"'<>\\]+$/i.test(v),
  src: v => DATA_IMG.test(v), poster: v => DATA_IMG.test(v),
  style: v => !BAD_CSS.test(v),
  id: v => /^[A-Za-z0-9_-]{1,80}$/.test(v), popovertarget: v => /^[A-Za-z0-9_-]{1,80}$/.test(v),
  'data-g': v => /^\d{1,6}$/.test(v), 'data-d': v => /^\d{1,6}(\.\d{1,3})?$/.test(v), 'data-s': v => v.length <= 200,
  target: v => v === '_blank', type: v => v === 'button' || v === 'checkbox', d: v => /^[0-9MmLlHhVvCcSsQqTtAaZz .,-]{1,2000}$/.test(v)
};
function clean(root) {
  for (const el of [...root.children]) {
    const tag = el.localName;
    if (!TAGS.has(tag) || (tag === 'input' && (el.getAttribute('type') || '').toLowerCase() !== 'checkbox')) { el.remove(); continue; }
    for (const at of [...el.attributes]) {
      const n = at.name.toLowerCase(), chk = OK_ATTR[n];
      if (!ATTRS.has(n) || (chk && !chk(at.value))) el.removeAttribute(at.name);
    }
    if (tag === 'a' && el.hasAttribute('href') && !el.getAttribute('href').startsWith('#')) { el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noopener noreferrer'); }
    clean(el);
  }
}
function dropComments(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT), out = [];
  while (w.nextNode()) out.push(w.currentNode);
  out.forEach(n => n.remove());
}
const KINDS = new Set(['bg', 'img', 'vthumb', 'vid', 'aud']);
const TYPE_RE = /^(audio|video)\/[a-z0-9.+-]{1,40}$/;
const item = x => x && KINDS.has(x.k) ? { k: x.k, id: ID_RE.test(x.id || '') ? x.id : '', p: ID_RE.test(x.p || '') ? x.p : '', t: TYPE_RE.test(x.t || '') ? x.t : '' } : null;

// довжина голосового з самого файлу (на iPhone плеєр не знає її, поки голосове не ввімкнули) — як у застосунку
async function audioDur(blob) {
  const C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!blob || !C || blob.size > 12 * 1024 * 1024) return 0;
  try {
    const buf = await blob.arrayBuffer();
    let ctx; try { ctx = new C(1, 1, 8000); } catch (_) { ctx = new C(1, 1, 44100); }
    const ab = await new Promise((res, rej) => { const p = ctx.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); });
    return ab && isFinite(ab.duration) && ab.duration > 0 ? Math.round(ab.duration * 10) / 10 : 0;
  } catch (_) { return 0; }
}

/* --- файли сторінки: що видно (і трохи нижче) — одразу; відео — коли його вмикають, і грає воно одразу, частинами.
   Голосове завантажуємо цілим (воно маленьке): так видно його довжину і воно грає на будь-якому телефоні --- */
function loader(media) {
  const jobs = new Map();
  const getBlob = id => either(async w => {
    const r = await fetch(urlOf(id, w), { credentials: 'omit' });
    if (!r.ok || /^text\/html/i.test(r.headers.get('content-type') || '')) throw new Error('http ' + r.status);  // сторінка замість файлу — це відмова
    return r.blob();
  });
  // фото: адреса, за якою воно справді відкрилося
  const picUrl = id => either(w => new Promise((res, rej) => { const im = new Image(), u = urlOf(id, w, true); im.onload = () => res(u); im.onerror = () => rej(new Error('img')); im.src = u; }));
  const typed = (b, t, kind) => t && !new RegExp('^' + kind + '/', 'i').test(b.type || '') ? new Blob([b], { type: t }) : b;
  const roleOf = (it, want) => it.k === 'bg' ? 'bg' : it.k === 'vid' && want !== 'full' ? 'poster' : 'src';
  function job(el, it, role) {
    if (role === 'bg') return picUrl(it.id).catch(() => getBlob(it.id).then(b => URL.createObjectURL(b))).then(u => { el.style.backgroundImage = `url("${u}")`; });
    if (role === 'poster') return it.p ? picUrl(it.p).then(u => { el.setAttribute('poster', u); }) : Promise.resolve();
    if (it.k === 'aud') return getBlob(it.id).then(b => {
      const t = typed(b, it.t, 'audio');
      el.setAttribute('src', URL.createObjectURL(t));
      const ap = el.closest('.ap');
      if (ap && !ap.dataset.d) audioDur(t).then(d => { if (d && !ap.dataset.d) { ap.dataset.d = String(d); el.dispatchEvent(new Event('durationchange')); } });
    });
    if (it.k === 'vid') {
      const first = way; let step = 0;
      const play = u => { el.setAttribute('src', u); try { const p = el.play(); if (p && p.catch) p.catch(() => {}); } catch (_) {} };  // ще під час натискання: так iPhone дозволяє звук
      const start = w => { if (w) el.crossOrigin = 'anonymous'; else el.removeAttribute('crossorigin'); play(urlOf(it.id, w)); };  // другий шлях грає лише з crossorigin
      el.addEventListener('error', () => {
        step++;
        if (step === 1) start(1 - first);  // не вийшло — другим шляхом
        // не вийшло грати частинами (буває в старих браузерах) — завантажуємо файл цілком і граємо його
        else if (step === 2) getBlob(it.id).then(b => play(URL.createObjectURL(typed(b, it.t, 'video')))).catch(() => {});
      });
      el.addEventListener('loadedmetadata', () => { if (step === 1) way = 1 - first; }, { once: true });
      start(first);
      return Promise.resolve();
    }
    // фото й обкладинка відео без самого відео
    const put = u => new Promise((res, rej) => {
      const done = ok => { el.removeEventListener('load', yes); el.removeEventListener('error', no); if (ok) res(); else rej(new Error('img')); }, yes = () => done(true), no = () => done(false);
      el.addEventListener('load', yes); el.addEventListener('error', no); el.setAttribute('src', u);
    });
    return either(w => put(urlOf(it.id, w, true))).catch(() => getBlob(it.id).then(b => put(URL.createObjectURL(b))));
  }
  function load(el, want) {
    const i = Number(el.dataset.g), it = media[i];
    if (!it || !it.id) return Promise.reject(new Error('none'));
    const role = roleOf(it, want);
    if (role === 'src' && el.getAttribute('src')) return Promise.resolve();
    const key = i + ':' + role;
    if (!jobs.has(key)) {
      const p = job(el, it, role);
      p.catch(() => {
        jobs.delete(key);
        if (role === 'bg') { el.className = 'hero minimal'; el.removeAttribute('style'); }  // обкладинка не відкрилась: як розділ без обкладинки
      });
      jobs.set(key, p);
    }
    return jobs.get(key);
  }
  window.chapterNeed = el => load(el, el.tagName === 'VIDEO' ? 'full' : 'show');
  const show = el => {
    if (el.matches('.car, .ap')) el.querySelectorAll('[data-g]').forEach(x => load(x, 'show').catch(() => {}));
    else load(el, 'show').catch(() => {});
  };
  const cov = document.querySelector('header.hero[data-g]');
  if (cov) load(cov, 'show').catch(() => {});
  const targets = [...new Set([...document.querySelectorAll('[data-g]')].map(el => el.closest('.car, .ap') || el))].filter(el => el !== cov);
  // за 1200 точок до того, як до файлу догорнули; root: document — щоб так було й тоді, коли сторінку відкрито у вбудованому вікні
  let io = null;
  const cb = es => es.forEach(en => { if (en.isIntersecting) { io.unobserve(en.target); show(en.target); } });
  try { io = new IntersectionObserver(cb, { root: document, rootMargin: '1200px 0px' }); }
  catch (_) { try { io = new IntersectionObserver(cb, { rootMargin: '1200px 0px' }); } catch (x) { io = null; } }
  targets.forEach(el => { if (io) io.observe(el); else show(el); });
}

// адреса з превʼю в месенджерах — /c/<id> (її обслуговує functions/c), перша адреса — c.html#<id>: старі посилання відкриваються й далі
const byPath = /^\/c\/([A-Za-z0-9_-]{10,200})\/?$/.exec(location.pathname);
const OLD = 'https://pavlenkodesigns.github.io/chapters-mobile/c.html#';

// сторінка розділу: { doc } або { no: чому не вдалося }. Google не відповів ключем за 2,5 секунди чи відмовив — водночас беремо її
// другим шляхом: що прийде першим, те й показуємо
async function openDoc(id) {
  const opt = { cache: 'no-store', credentials: 'omit' };
  const byKey = (async () => {
    let r; try { r = await fetch(fileUrl(id), opt); } catch (_) { return { no: 'net' }; }
    if (r.ok) { try { return { doc: await r.json() }; } catch (_) { return { doc: null }; } }
    if (r.status === 404) return { no: 'gone' };
    let reason = '', site = false;
    try {
      const j = await r.json(), e = j && j.error; reason = String((e && e.errors && e.errors[0] && e.errors[0].reason) || (e && e.status) || '');
      site = /API_KEY_HTTP_REFERRER_BLOCKED|"ACCESS_DENIED"/.test(JSON.stringify((e && e.details) || ''));
    } catch (_) {}
    return { no: r.status === 403 && site ? 'site' : r.status === 429 || /rate|quota/i.test(reason) ? 'busy' : 'other' };
  })();
  const sure = a => a && (!a.no || a.no === 'gone' || a.no === 'site');
  const first = await Promise.race([byKey, sleep(2500)]);
  if (sure(first)) return first;
  const second = (async () => {
    const r = await fetch(urlOf(id, 1), opt), doc = r.ok ? await r.json() : null;
    if (!doc || doc.chapters_link !== 1) throw new Error('none');
    return { doc, way: 1 };
  })().catch(() => null);
  const a = await new Promise(res => { byKey.then(k => { if (sure(k)) res(k); else second.then(s => res(s || k)); }); second.then(s => { if (s) res(s); }); });
  if (a.way) way = 1;
  return a;
}

async function main() {
  const id = byPath ? byPath[1] : decodeURIComponent((location.hash || '').slice(1)).trim();
  if (!KEY) return msg('Сторінка ще налаштовується', 'Спробуйте відкрити посилання трохи пізніше.');
  if (!ID_RE.test(id)) return msg('Посилання неповне', 'Схоже, посилання скопіювалося не повністю. Попросіть надіслати його ще раз.');
  const a = await openDoc(id);
  // ключ Google ще не дозволено для нової адреси: показуємо той самий розділ на першій адресі
  if (a.no === 'site' && byPath) { location.replace(OLD + id); return; }
  if (a.no === 'gone') return msg('Розділ недоступний', 'Можливо, автор закрив доступ до нього або посилання скопіювалося не повністю.');
  if (a.no === 'busy') return msg('Забагато переглядів', 'Google тимчасово обмежив перегляди. Спробуйте за кілька хвилин.', true);
  if (a.no === 'net') {
    // (2.10.3) збій буває не лише без інтернету: коли Google на час не віддає файли цій мережі, браузер теж бачить лише збій.
    // Відомості про файл він при цьому віддає: якщо на них є хоч якась відповідь, інтернет є, а файл не віддає Google
    let online = false;
    try { await fetch(API + encodeURIComponent(id) + '?fields=id&key=' + encodeURIComponent(KEY), { cache: 'no-store', credentials: 'omit' }); online = true; } catch (e) {}
    if (online) return msg('Google тимчасово не віддає файли', 'У цій мережі Google на час обмежив перегляд. Спробуйте трохи пізніше або через мобільний інтернет.', true);
    return msg('Немає зв’язку з інтернетом', 'Перевірте інтернет і спробуйте ще раз.', true);
  }
  if (a.no) return msg('Розділ не відкрився', 'Зараз його не вдається прочитати. Спробуйте трохи пізніше.', true);
  const doc = a.doc;
  if (!doc || doc.chapters_link !== 1 || typeof doc.body !== 'string' || !Array.isArray(doc.media)) return msg('Розділ не відкрився', 'За цим посиланням немає розділу Chapters.');
  document.documentElement.dataset.theme = ['auto', 'dark', 'light', 'paper'].includes(doc.theme) ? doc.theme : 'dark';
  document.title = String(doc.title || 'Розділ').slice(0, 200);
  const parsed = new DOMParser().parseFromString('<!doctype html><html><body>' + doc.body, 'text/html');
  dropComments(parsed.body);
  clean(parsed.body);
  document.body.replaceChildren(...[...parsed.body.childNodes].map(n => document.adoptNode(n)));
  loader(doc.media.map(item));
  if (typeof window.chapterInit === 'function') window.chapterInit();
}
main().catch(() => msg('Розділ не відкрився', 'Спробуйте ще раз.', true));
})();
