/* Rozdily: розділ за посиланням (2.10.0). Сторінку c.html відкриває людина, якій надіслали посилання на розділ, — без входу
   в Google і без застосунку. Адреса — /r/<код розділу> (у надісланих до 2.14.0 — /c/<номер>), віддає її помічник (functions/).
   Розділ і його файли лежать у Google Drive автора, але сторінка бере їх не там, а в помічника: вміст розділу — …/doc, відео,
   голосові й документи — /f/<код>. Фото йдуть прямо з Google за тимчасовими адресами (/pics). Ключа Google і номерів файлів, за якими можна
   дізнатися, хто автор, сторінка не знає (2.14.0). Оформлення й скрипт розділу — ті самі, що в застосунку, у файлі розділу й у
   програмі на комп’ютері (chapter-page.css, chapter-page.js), тож розділ виглядає так само.
   Вміст розділу приходить ззовні, тому перед показом лишаємо в ньому тільки те, з чого складається сторінка розділу:
   без скриптів, форм, вбудованих сторінок і чужих адрес файлів. */
(function () {
'use strict';
const VER = (/\?v=\d+$/.exec((document.currentScript || {}).src || '') || [''])[0];  // номер версії: ?v=…
const HERE = /^\/(?:r|c)\/[A-Za-z0-9_-]{8,300}(?=\/?$)/.exec(location.pathname);  // адреса цього розділу
const HOME = 'https://my.rozdily.workers.dev/';  // де працює помічник: сюди ведуть і перші посилання — …/c.html#<номер> (2.10.0)
const CODE = /^[pvadPVAD][A-Za-z0-9_-]{24,280}$/;  // код файлу (functions/_codes.js)
const PHOTO = /^https:\/\/lh[3-6]\.googleusercontent\.com\/[A-Za-z0-9_\/.=-]+$/;  // тимчасова адреса фото в Google
const fileUrl = code => '/f/' + code;
const getFile = (code, opt) => fetch(fileUrl(code), opt);

/* Тимчасові адреси фото (2.14.0): питаємо в помічника одразу про сорок — ті, що потрібні зараз, і наступні за порядком, щоб під час
   гортання вже не чекати. Адреса живе кілька годин; за годину питаємо нову. Немає її чи фото за нею не відкрилося — беремо /f/<код> */
const PICS = 40, PIC_OLD = 3600e3;
const addr = new Map();                       // код → { t: коли спитали, p: обіцянка адреси або '' }
let line = [], want = [], timer = 0;          // line — усі фото розділу за порядком, want — які питаємо зараз
function picAddr(code) {
  const a = addr.get(code);
  if (a && Date.now() - a.t < PIC_OLD) return a.p;
  const x = { code }; x.p = new Promise(res => { x.res = res; });
  addr.set(code, { t: Date.now(), p: x.p }); want.push(x);
  if (!timer) timer = setTimeout(askPics, 15);
  return x.p;
}
async function askPics() {
  timer = 0;
  while (want.length < PICS && line.length) { const c = line.shift(); if (!addr.has(c)) picAddr(c); }
  clearTimeout(timer); timer = 0;
  const now = want.splice(0, PICS); let u = [];
  if (want.length) timer = setTimeout(askPics, 0);
  try { const r = await fetch('/pics?f=' + now.map(x => x.code).join('.'), { cache: 'no-store' }); if (r.ok) u = (await r.json()).u || []; } catch (_) {}
  now.forEach((x, i) => x.res(typeof u[i] === 'string' && PHOTO.test(u[i]) ? u[i] : ''));
}
/* Маленькі квадратні знімки розділу для прольоту (2.21.0, open.js, link): щонайбільше 39, рівномірно з тих, що вже відомі. Разом з
   обкладинкою це якраз один запит про адреси. Перемалювати фото з Google сторінка може лише з позначкою crossOrigin */
async function small(code) {
  const u = await picAddr(code);
  if (!u) throw new Error('none');
  const im = new Image(); im.crossOrigin = 'anonymous'; im.src = u.replace(/=[a-z0-9-]+$/, '=s192-c'); await im.decode();
  return im;
}
function squares(media, cover) {
  const all = [...new Set(media.map(m => !m ? '' : m.k === 'vid' ? m.p : m.k === 'img' || m.k === 'vthumb' ? m.f : ''))].filter(c => c && c !== cover), n = Math.min(PICS - 1, all.length);
  return Array.from({ length: n }, (_, i) => small(all[Math.floor(i * all.length / n)]));
}
let miss = 0;  // скільки фото поспіль Google не віддав, а через помічника вони відкрилися: після двох питаємо спершу помічника
async function either(code, fn) {  // fn(адреса) показує фото й каже, чи вийшло
  const via = () => fn(fileUrl(code));
  if (miss > 1) {
    try { return await via(); }
    catch (e) { const u = await picAddr(code); if (!u) throw e; const r = await fn(u); miss = 0; return r; }
  }
  const u = await picAddr(code);
  if (!u) return via();
  try { const r = await fn(u); miss = 0; return r; }
  catch (e) { const r = await via().catch(() => { throw e; }); miss++; return r; }
}

function msg(title, text, retry) {
  document.title = 'Rozdily';
  const box = document.createElement('div'); box.className = 'lv-msg';
  const b = document.createElement('b'); b.textContent = title; box.append(b);
  if (text) { const p = document.createElement('p'); p.textContent = text; box.append(p); }
  if (retry) { const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Спробувати ще раз'; btn.onclick = () => location.reload(); box.append(btn); }
  document.body.replaceChildren(box); if (window.CSLink) window.CSLink.quit();  // заставка вже не потрібна
}

// чому не вийшло взяти файл: 'net' — немає інтернету, 'gone' — файлу немає або доступ до нього закрито, 'busy' — він є, а Google його не віддає
async function whyNot(code) {
  try { const r = await getFile(code, { method: 'HEAD', cache: 'no-store' }); return r.status === 404 ? 'gone' : 'busy'; }
  catch (_) { return 'net'; }
}
// відео чи голосове, яке ввімкнули, не відкрилося: кажемо чому (до 2.11.2 сторінка мовчала)
const WHY = {
  net: 'Немає зв’язку з інтернетом.', gone: 'Цей файл недоступний: можливо, автор його видалив.', bad: 'Це відео не відтворюється на цьому пристрої.',
  busy: 'Google тимчасово не віддає відео й голосові. Спробуйте трохи пізніше.'
};
async function sorry(code, known) {
  const why = known || await whyNot(code);
  let n = document.querySelector('.lv-note');
  if (!n) { n = document.createElement('p'); n.className = 'lv-note'; n.setAttribute('role', 'status'); document.body.append(n); }
  n.textContent = WHY[why];
  n.classList.add('on'); clearTimeout(sorry.t); sorry.t = setTimeout(() => n.classList.remove('on'), 8000);
}

/* --- що можна мати на сторінці розділу: теги й атрибути, з яких її складають застосунок і програма на комп’ютері --- */
const TAGS = new Set(['header', 'nav', 'main', 'footer', 'section', 'article', 'aside', 'div', 'span', 'p', 'b', 'i', 'em', 'small', 'strong', 'br',
  'h1', 'h2', 'h3', 'h4', 'a', 'button', 'figure', 'figcaption', 'label', 'input', 'img', 'video', 'audio', 'svg', 'path']);
const ATTRS = new Set(['class', 'id', 'style', 'alt', 'loading', 'type', 'hidden', 'popover', 'popovertarget', 'popovertargetaction', 'aria-label',
  'href', 'target', 'rel', 'aria-hidden', 'data-s', 'data-d', 'data-g', 'data-doc', 'data-yt', 'data-t', 'crossorigin', 'controls', 'playsinline', 'webkit-playsinline', 'preload', 'viewbox', 'd', 'src', 'poster']);
const DATA_IMG = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;  // маленька обкладинка, яку зробив телефон
const YT_IMG = /^https:\/\/i\.ytimg\.com\/vi\/[A-Za-z0-9_-]{11}\/hqdefault\.jpg$/;  // обкладинка відео YouTube (2.27.0)
const BAD_CSS = /url\s*\(|expression|@import|javascript:|behavior|\\|<|>/i;
const OK_ATTR = {
  href: v => /^#[A-Za-z0-9_-]{1,80}$/.test(v) || /^https?:\/\/[^\s"'<>\\]+$/i.test(v),
  src: v => DATA_IMG.test(v) || YT_IMG.test(v), poster: v => DATA_IMG.test(v),
  style: v => !BAD_CSS.test(v),
  id: v => /^[A-Za-z0-9_-]{1,80}$/.test(v), popovertarget: v => /^[A-Za-z0-9_-]{1,80}$/.test(v),
  'data-g': v => /^\d{1,6}$/.test(v), 'data-doc': v => /^\d{1,6}$/.test(v), 'data-d': v => /^\d{1,6}(\.\d{1,3})?$/.test(v), 'data-s': v => v.length <= 200,
  'data-yt': v => /^[A-Za-z0-9_-]{11}$/.test(v), 'data-t': v => /^\d{1,5}$/.test(v), crossorigin: v => v === 'anonymous',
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
const KINDS = new Set(['bg', 'img', 'vthumb', 'vid', 'aud', 'doc']);
const TYPE_RE = /^(audio|video)\/[a-z0-9.+-]{1,40}$/;
const item = x => x && KINDS.has(x.k) ? { k: x.k, f: CODE.test(x.f || '') ? x.f : '', p: CODE.test(x.p || '') ? x.p : '', t: TYPE_RE.test(x.t || '') ? x.t : '', n: x.n > 0 ? Math.floor(x.n) : 0 } : null;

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

/* --- документи PDF (2.23.0): дотик до картки відкриває файл на весь екран над розділом, як у застосунку (pdf-view.js). Потрібне для цього
   завантажуємо, лише коли в розділі є документ. Великий файл беремо частинами: тільки те, що потрібно сторінкам на екрані --- */
function papers(get) {
  if (!document.querySelector('.pdf[data-doc]')) return;
  const add = (tag, at) => new Promise((res, rej) => { const n = document.createElement(tag); Object.assign(n, at); n.onload = res; n.onerror = () => { n.remove(); rej(Object.assign(new Error('net'), { code: 'net' })); }; document.head.append(n); });
  let got = null; const tools = () => got || (got = Promise.all([add('link', { rel: 'stylesheet', href: '/pdf-view.css' + VER }), add('script', { src: '/pdf-doc.js' + VER }), add('script', { src: '/pdf-view.js' + VER })]).catch(e => { got = null; throw e; }));
  const part = async (code, opt) => { const r = await fetch(fileUrl(code), opt); if (!r.ok) throw Object.assign(new Error('http ' + r.status), { status: r.status }); return r; };
  // файл: { size, all(хід) → увесь, read(від, до) → шматок, pour(від, put, signal) → увесь потоком } — див. pdf-doc.js.
  // Шматки в пам’ять браузера не кладемо: інакше Chrome ставить запити до того самого файлу в чергу. А весь файл браузер може й запам’ятати
  async function source(it) {
    let size = it.n; const code = it.f;
    if (!size) { const r = await part(code, { headers: { Range: 'bytes=0-0' } }); size = Number((/\/(\d+)$/.exec(r.headers.get('content-range') || '') || [])[1]) || Number(r.headers.get('content-length')) || 0; if (r.body) r.body.cancel().catch(() => {}); }
    return { size, read: async (a, b) => { const r = await part(code, { headers: { Range: `bytes=${a}-${b - 1}` }, cache: 'no-store' }), u = await r.arrayBuffer(); return r.status === 206 ? u : u.slice(a, b); },
      pour: async (a, put, signal) => window.PdfDoc.drain(await part(code, { headers: a ? { Range: `bytes=${a}-` } : {}, signal }), a, put),
      all: async on => {
        const r = await part(code), all = Number(r.headers.get('content-length')) || size; if (!on || !r.body) return new Blob([await r.arrayBuffer()], { type: 'application/pdf' });
        const rd = r.body.getReader(), list = []; let n = 0; for (;;) { const x = await rd.read(); if (x.done) break; list.push(x.value); on(n += x.value.length, all); } return new Blob(list, { type: 'application/pdf' });
      } };
  }
  window.chapterDoc = async (el, o) => {
    const i = Number(el.dataset.doc), name = (el.querySelector('.pt b') || el).textContent;
    try { await tools(); } catch (_) { return sorry('', 'net'); }
    const it = await get(i).catch(() => null); if (!it || !it.f) return sorry('', 'gone');
    window.PdfView.open(Object.assign({ file: () => source(it), name, href: fileUrl(it.f), you: true }, o));
  };
  setTimeout(() => tools().catch(() => {}), 2500);  // наперед, але вже після самого розділу
}

/* --- файли сторінки: що видно (і трохи нижче) — одразу; відео — коли його вмикають, і грає воно одразу, частинами.
   Голосове завантажуємо цілим (воно маленьке): так видно його довжину і воно грає на будь-якому телефоні --- */
function loader(media, more) {
  const jobs = new Map();
  const queue = list => { for (const m of list) { const c = !m || m.k === 'aud' || m.k === 'doc' ? '' : m.k === 'vid' ? m.p : m.f; if (c && !line.includes(c)) line.push(c); } };
  queue(media);
  // великий розділ: решта списку файлів приходить, поки людина вже дивиться початок
  if (more) more = more.then(list => { media.push(...list); more = null; queue(list); });
  // файл цілком. guess — Google не знає, що це за файл (старі голосові): вид беремо з розділу
  const getBlob = async it => {
    const r = await getFile(it.f);
    if (!r.ok) throw new Error('http ' + r.status);
    const b = await r.blob(), known = b.type.startsWith(it.k === 'aud' ? 'audio/' : 'video/') && r.headers.get('x-chapters') !== 'guess';
    return it.t && !known ? new Blob([b], { type: it.t }) : b;
  };
  // фото: адреса, за якою воно справді відкрилося
  const picUrl = code => either(code, u => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(u); im.onerror = () => rej(new Error('img')); im.src = u; }));
  const roleOf = (it, want) => it.k === 'bg' ? 'bg' : it.k === 'vid' && want !== 'full' ? 'poster' : 'src';
  function job(el, it, role, twin) {
    if (role === 'bg') return picUrl(it.f).then(u => { el.style.backgroundImage = `url("${u}")`; });
    if (role === 'poster') return it.p ? picUrl(it.p).then(u => { el.setAttribute('poster', u); }) : Promise.resolve();
    if (it.k === 'aud') return getBlob(it).then(b => {
      el.setAttribute('src', URL.createObjectURL(b));
      const ap = el.closest('.ap');
      if (ap && !ap.dataset.d) audioDur(b).then(d => { if (d && !ap.dataset.d) { ap.dataset.d = String(d); el.dispatchEvent(new Event('durationchange')); } });
    });
    if (it.k === 'vid') {
      // відео, відкрите на весь екран, — окремий програвач (twin): грає він, а на сторінці лишаємо адресу, щоб наступного разу не питати
      const v = twin || el, all = twin ? [twin, el] : [el]; if (twin) el.preload = 'none';
      const play = u => { all.forEach(x => x.setAttribute('src', u)); if (!v.isConnected) return; try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (_) {} };  // ще під час натискання: так iPhone дозволяє звук
      // не вийшло грати частинами (буває в старих браузерах) — завантажуємо файл цілком і граємо його; не вийшло й так — кажемо чому,
      // а наступне натискання починає спочатку
      const failed = fn => v.addEventListener('error', fn, { once: true });
      const back = why => { all.forEach(x => { x.pause(); x.removeAttribute('src'); x.load(); }); jobs.delete(el.dataset.g + ':src'); return sorry(it.f, why); };
      failed(() => getBlob(it).then(b => { failed(() => back('bad')); play(URL.createObjectURL(b)); }, () => back()));
      play(fileUrl(it.f));
      return Promise.resolve();
    }
    // фото й обкладинка відео без самого відео
    const put = u => new Promise((res, rej) => {
      const done = ok => { el.removeEventListener('load', yes); el.removeEventListener('error', no); if (ok) res(); else rej(new Error('img')); }, yes = () => done(true), no = () => done(false);
      el.addEventListener('load', yes); el.addEventListener('error', no); el.setAttribute('src', u);
    });
    return either(it.f, put);
  }
  function load(el, want, twin) {
    const i = Number(el.dataset.g), it = media[i];
    if (more && i >= media.length) return more.then(() => load(el, want, twin));
    if (!it || !it.f) return Promise.reject(new Error('none'));
    const role = roleOf(it, want);
    if (role === 'src' && el.getAttribute('src')) return Promise.resolve();
    const key = i + ':' + role;
    if (!jobs.has(key)) {
      const p = job(el, it, role, twin);
      p.catch(() => {
        jobs.delete(key);
        if (role === 'bg') { const h = el.style.getPropertyValue('--h'); el.className = 'hero'; el.removeAttribute('style'); if (h) el.style.setProperty('--h', h); }  // обкладинка не відкрилась: як розділ без фото
      });
      jobs.set(key, p);
    }
    return jobs.get(key);
  }
  papers(async i => { if (more && i >= media.length) await more; return media[i]; });
  // те, що ввімкнули чи відкрили на весь екран. Голосове не відкрилося — кажемо чому (про відео каже job)
  window.chapterNeed = (el, twin) => load(el, el.tagName === 'VIDEO' ? 'full' : 'show', twin).catch(e => { const it = media[Number(el.dataset.g)]; if (it && it.f && it.k === 'aud') sorry(it.f); throw e; });
  const show = el => {
    if (el.matches('.car, .ap')) el.querySelectorAll('[data-g]').forEach(x => load(x, 'show').catch(() => {}));
    else load(el, 'show').catch(() => {});
  };
  const cov = document.querySelector('header.hero[data-g]');
  const first = cov ? load(cov, 'show').catch(() => {}) : Promise.resolve();
  const targets = [...new Set([...document.querySelectorAll('[data-g]')].map(el => el.closest('.car, .ap') || el))].filter(el => el !== cov);
  // за 1200 точок до того, як до файлу догорнули; root: document — щоб так було й тоді, коли сторінку відкрито у вбудованому вікні
  let io = null;
  const cb = es => es.forEach(en => { if (en.isIntersecting) { io.unobserve(en.target); show(en.target); } });
  try { io = new IntersectionObserver(cb, { root: document, rootMargin: '1200px 0px' }); }
  catch (_) { try { io = new IntersectionObserver(cb, { rootMargin: '1200px 0px' }); } catch (x) { io = null; } }
  // заставку знімає проліт (open.js). Поки він збирається, решта фото чекає: обкладинка й маленькі знімки мають прийти першими
  const rise = window.CSLink ? window.CSLink.show(first, () => squares(media, cov && (media[Number(cov.dataset.g)] || {}).f)).catch(() => {}) : Promise.resolve();
  rise.then(() => document.querySelectorAll('body > .fly').forEach(el => el.remove()));  // що б не сталося з прольотом, розділ видно
  Promise.race([rise, new Promise(r => setTimeout(r, 3500))]).then(() => targets.forEach(el => { if (io) io.observe(el); else show(el); }));
}

// чому не відкрився сам розділ: число від помічника → що сказати
const NO = {
  404: ['Розділ недоступний', 'Можливо, автор закрив доступ до нього або посилання скопіювалося не повністю.'],
  415: ['Розділ не відкрився', 'За цим посиланням немає розділу Rozdily.'],
  429: ['Забагато переглядів', 'Google тимчасово обмежив перегляди. Спробуйте за кілька хвилин.', true],
  503: ['Сторінка ще налаштовується', 'Спробуйте відкрити посилання трохи пізніше.', true]
};
// файли, які не вмістилися в першу відповідь помічника (у ній до 120): решту питаємо одразу, усі частини разом
function rest(doc) {
  const n = doc.media.length, total = Math.min(Number(doc.total) || 0, 20000), parts = [];
  if (!n || total <= n) return null;
  const part = async (from, tries) => {
    try { const r = await fetch(HERE[0] + '/doc?from=' + from, { cache: 'no-store' }), m = r.ok && (await r.json()).media; if (Array.isArray(m)) return m; } catch (_) {}
    return tries ? part(from, tries - 1) : [];
  };
  for (let from = n; from < total; from += n) parts.push(part(from, 1).then(m => Array.from({ length: Math.min(n, total - from) }, (_, i) => item(m[i]))));
  return Promise.all(parts).then(a => a.flat());
}
async function main() {
  if (!HERE) {  // перші посилання: номер розділу стоїть після «#»
    const id = decodeURIComponent((location.hash || '').slice(1)).trim();
    if (!/^[A-Za-z0-9_-]{10,200}$/.test(id)) return msg('Посилання неповне', 'Схоже, посилання скопіювалося не повністю. Попросіть надіслати його ще раз.');
    location.replace((/\.github\.io$/.test(location.hostname) ? HOME : location.origin + '/') + 'c/' + id);
    return;
  }
  let r, doc = null;
  try { r = await fetch(HERE[0] + '/doc', { cache: 'no-store' }); } catch (_) { return msg('Немає зв’язку з інтернетом', 'Перевірте інтернет і спробуйте ще раз.', true); }
  if (!r.ok) return msg(...(NO[r.status] || ['Розділ не відкрився', 'Зараз його не вдається прочитати. Спробуйте трохи пізніше.', true]));
  try { doc = await r.json(); } catch (_) {}
  if (!doc || doc.chapters_link !== 1 || typeof doc.body !== 'string' || !Array.isArray(doc.media)) return msg('Розділ не відкрився', 'За цим посиланням немає розділу Rozdily.');
  document.documentElement.dataset.theme = doc.theme === 'paper' ? 'light' : ['auto', 'dark', 'light'].includes(doc.theme) ? doc.theme : 'dark';  // тему «Папір» прибрано у 2.20.0
  document.title = String(doc.title || 'Розділ').slice(0, 200);
  const parsed = new DOMParser().parseFromString('<!doctype html><html><body>' + doc.body, 'text/html');
  dropComments(parsed.body);
  clean(parsed.body);
  if (document.readyState === 'loading') await Promise.race([new Promise(r => document.addEventListener('DOMContentLoaded', r)), new Promise(r => setTimeout(r, 1500))]);  // open.js ще йде
  document.body.replaceChildren(...[...parsed.body.childNodes].map(n => document.adoptNode(n)), ...document.querySelectorAll('body > .fly'));  // заставка лишається зверху
  loader(doc.media.map(item), rest(doc));
  if (typeof window.chapterInit === 'function') window.chapterInit();
}
main().catch(() => msg('Розділ не відкрився', 'Спробуйте ще раз.', true));
})();
