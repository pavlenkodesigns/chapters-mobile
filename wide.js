/* Rozdily на комп’ютері (2.17.0). Коли вікно ширше за 900 пікселів, застосунок має інший вигляд: ліворуч календар зі знімками й меню,
   поруч «Хронологія» і «День», розділи й майстер — на все вікно. Дані, відправка, вхід і посилання — ті самі, що на телефоні
   (googleDriveProvider.js, cloudview.js, app.js); тут лише те, як це показати на великому екрані. Вигляд — wide.css.
   K («набір») — те, що cloudview.js дає сюди зі своїх частин: плеєри, назви, розділи, посилання */
(() => {
'use strict';
const MQ = '(min-width: 901px) and (min-height: 480px)';  // та сама умова, що в index.html біля wide.css і в styles.css (only-wide)
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const wait = ms => new Promise(r => setTimeout(r, ms)), frame = () => new Promise(r => requestAnimationFrame(() => r()));

/* маленькі знімки для календаря лежать у браузері окремо: щоб кожного відкриття не качати їх знову */
const TILES = 'rozdily-days';
let dbp = null;
const db = () => dbp || (dbp = new Promise((res, rej) => {
  const q = indexedDB.open(TILES, 1);
  q.onupgradeneeded = () => q.result.createObjectStore('t', { keyPath: 'd' });
  q.onsuccess = () => { q.result.onversionchange = () => { q.result.close(); dbp = null; }; res(q.result); };
  q.onerror = () => rej(q.error);
}).catch(e => { dbp = null; throw e; }));
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('t', mode), q = fn(t.objectStore('t')); t.oncomplete = () => res(q && q.result); t.onerror = t.onabort = () => rej(t.error); }); };

const CSWide = window.CSWide = { ref: null, MQ, mount: K => (CSWide.ref = mount(K)), forget() { if (CSWide.ref) CSWide.ref.clear(); store.set('cs_tl_snap_v1', null); return tx('readwrite', s => s.clear()).catch(() => {}); } };

const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.flat().filter(x => x != null && x !== false && x !== '')); return n; };
const btn = (cls, label, fn, ...kids) => { const b = el('button', cls, ...kids); b.type = 'button'; if (label) { b.setAttribute('aria-label', label); if (!b.textContent) b.title = label; } if (fn) b.onclick = fn; return b; };
const DOT = '<g fill="currentColor" stroke="none">';
const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>', cal: '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  cards: '<rect x="3" y="7.5" width="13" height="13.5" rx="3.2"/><path d="M8.5 3H17a4 4 0 0 1 4 4v9.5"/>', find: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  photo: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>', file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>', prev: '<path d="m15 5-7 7 7 7"/>', next: '<path d="m9 5 7 7-7 7"/>', down: '<path d="m6 9 6 6 6-6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', full: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  side: '<rect x="3" y="4" width="18" height="16" rx="3.5"/><path d="M9.5 4v16"/>', save: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  dots: DOT + '<circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></g>', play: DOT + '<path d="M8 5.14v14l11-7-11-7z"/></g>', pause: DOT + '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></g>'
};
const ic = n => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'w-i'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = ICONS[n]; return s; };

function mount(K) {
  const cloud = K.cloud, app = K.app, MON = K.CH_MONTHS, MONTH = K.CH_MONTHS_N, WEEK = K.CH_WEEKDAYS;
  const iso = K.isoDay, at = d => new Date(d + 'T12:00'), today = () => iso(new Date()), add = (d, n) => { const t = at(d); t.setDate(t.getDate() + n); return iso(t); };
  const long = d => `${at(d).getDate()} ${MON[at(d).getMonth()]}`, fully = d => `${long(d)} ${d.slice(0, 4)}`;
  const many = (n, f) => `${n} ${K.chPlural(n, f)}`, daysOf = n => many(n, ['день', 'дні', 'днів']), notesOf = n => many(n, ['запис', 'записи', 'записів']);
  const big = matchMedia(MQ), root = document.documentElement;
  let on = big.matches, live = false, built = false;  // live — людина ввійшла, стрічку вже показували

  /* ---------- дані: список днів і самі дні ---------- */
  let D = [], pos = new Map(), listed = false;  // [{date, count}], найновіші вгорі
  const doc = new Map(), byId = new Map();      // день → {date, entries, error}; номер запису → {e, d}
  const seen = d => ((doc.get(d) || {}).entries || []).filter(e => !K.isDeletedLocal(e.id));
  const count = d => doc.has(d) && !doc.get(d).error ? seen(d).length : pos.has(d) ? D[pos.get(d)].count : 0;
  const entry = id => { const x = byId.get(id); return x && x.e; };
  function setDates(list) { D = list; pos = new Map(D.map((x, i) => [x.date, i])); }
  // дні без жодного запису (усе видалили тут) у стрічці й стрілках не рахуємо
  const alive = x => !doc.has(x.date) || !!doc.get(x.date).error || seen(x.date).length > 0;
  function got(d, r) {
    const was = doc.get(d);
    if (was) was.entries.forEach(e => { const x = byId.get(e.id); if (x && x.d === d) byId.delete(e.id); });
    const x = { date: d, entries: (r && r.entries) || [], error: r && r.error && !(r.entries || []).length ? r.error : null };
    doc.set(d, x); x.entries.forEach(e => byId.set(e.id, { e, d }));
    tileCheck(d);
    return x;
  }
  const readDay = (d, opt) => cloud.getDay(d, opt).catch(e => ({ date: d, entries: [], error: { code: (e && e.code) || 'error', msg: 'Цей день не завантажився.' } })).then(r => got(d, r));
  // кілька справ одночасно, але не всі разом
  async function pool(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } })); }

  /* ---------- фото: що показати і якої воно форми ---------- */
  const sizes = new Map(), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const ratio = m => { const s = sizes.get(m.id) || (m.w > 0 && m.h > 0 ? m : null); return s ? clamp(s.w / s.h, .45, 3) : 4 / 3; };
  const known = m => (m.w > 0 && m.h > 0) || sizes.has(m.id);
  const measure = src => new Promise(res => { const i = new Image(); i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => res(null); i.src = src; });
  // форму фото з телефона беремо з його маленької копії ще до показу: тоді сторінка не стрибає, коли фото завантажиться
  async function shape(m) {
    if (known(m)) return;
    const u = K.isPoster(m.poster) ? m.poster : m.blob && m.kind === 'image' ? URL.createObjectURL(m.blob) : '';
    if (!u) return;
    const s = await Promise.race([measure(u), wait(1500)]); if (u !== m.poster) URL.revokeObjectURL(u);
    if (s && s.w) sizes.set(m.id, s);
  }
  const visual = e => (e.media || []).filter(m => K.isVisual(m, e));
  const shapes = d => pool(seen(d).flatMap(visual), 6, shape);
  // не більше шести файлів разом; першим іде те, що попросили останнім: воно ближче до очей
  const queue = []; let going = 0;
  function pump() { while (going < 6 && queue.length) { const [fn, res, rej] = queue.pop(); going++; Promise.resolve().then(fn).then(res, rej).finally(() => { going--; pump(); }); } }
  const later = fn => new Promise((res, rej) => { queue.push([fn, res, rej]); pump(); });
  const onlyFull = m => m.kind === 'image' && !m.view && !m.thumb && m.full && (m.size || 0) < 2e7 ? m.full : '';  // копій немає, лежить самий оригінал
  const hasPic = m => !!(m.blob || K.ownCover(m) || m.view || m.thumb || K.isPoster(m.poster) || onlyFull(m));
  const tiny = m => m.kind === 'image' && m.w > 0 && m.w < 420;  // іконки й старі картинки з месенджерів на всю стрічку не розтягуємо: були б мутні
  // показова копія фото: з цього комп’ютера, з Google Drive (view, далі thumb), на крайній випадок — маленька копія, яку зробив телефон
  async function picture(m, small) {
    if (m.blob && m.kind === 'image') return m.blob;
    for (const p of [K.ownCover(m, small ? 't' : ''), ...(small ? [m.thumb, m.view, onlyFull(m)] : [m.view, m.thumb, onlyFull(m)])]) if (p && !K.isVidPath(p)) { try { return await cloud.getMedia(p); } catch (e) { if (e && e.code === 'offline' && !K.isPoster(m.poster)) throw e; } }
    return K.isPoster(m.poster) ? K.posterBlob(m.poster) : null;
  }
  const watcher = root => 'IntersectionObserver' in window ? new IntersectionObserver((es, o) => es.forEach(x => { if (x.isIntersecting) { o.unobserve(x.target); const f = x.target._near; x.target._near = null; if (f) f(); } }), { root: root || null, rootMargin: '1100px 0px' }) : null;
  const eyes = watcher(); let env = null;  // env — картку робимо не для архіву, а для хронології розділу в майстрі: { eyes, acts(e) } (2.26.0)
  const near = (n, fn) => { const o = env ? env.eyes : eyes; if (!o) { fn(); return n; } n._near = fn; o.observe(n); return n; };
  // прибираємо зі сторінки разом із картинками, які вона тримала в пам’яті
  function drop(n) { if (growth) (n.matches('.w-e') ? [n] : $$('.w-e', n)).forEach(c => growth.unobserve(c)); $$('.vp', n).forEach(x => x._off && x._off()); $$('img[src^="blob:"],video[src^="blob:"]', n).concat(n.matches('img[src^="blob:"]') ? [n] : []).forEach(x => { if (x.tagName === 'VIDEO') x.pause(); URL.revokeObjectURL(x.src); }); n.remove(); }

  /* ---------- ліва колонка: календар, під ним меню ---------- */
  let side, unfold, calBox, sync, arch, modes, ruler, feed, one, here, chapters, shelf, search, found, qbox;
  function build() {
    if (built) return; built = true;
    const q = el('i', 'q', '?'); q.hidden = true; q.setAttribute('aria-hidden', 'true');  // видно до першого натискання (app.js, drawHint)
    const logo = btn('w-logo', 'Rozdily. Як це працює', () => app.fromLogo(), el('b', '', 'Rozdily'), q);
    const item = (name, icon, text, cls) => { const b = btn(cls || '', '', () => go(name), ic(icon), el('span', '', text)); b.dataset.go = name; return b; };
    const nav = el('nav', '', item('arch', 'cal', 'Архів'), item('chapters', 'cards', 'Розділи'), item('search', 'find', 'Пошук'), item('settings', 'gear', 'Налаштування', 'w-low'));
    nav.setAttribute('aria-label', 'Навігація');
    calBox = el('div'); calBox.id = 'w-cal'; calBox.setAttribute('role', 'group'); calBox.setAttribute('aria-label', 'Календар'); calBox.onclick = calClick;
    const plus = btn('w-white', '', () => addNew(), ic('plus'), el('span', '', 'Новий запис')); plus.id = 'w-add';
    const fold = btn('w-ico', 'Сховати панель', () => setFold(true), ic('side')); fold.id = 'w-fold';
    sync = el('div'); sync.id = 'w-sync'; sync.setAttribute('role', 'status');
    side = el('aside', 'only-wide', el('div', 'w-brand', logo, fold), calBox, plus, nav, sync); side.id = 'w-side';
    unfold = btn('w-ico only-wide', 'Показати панель', () => setFold(false), ic('side')); unfold.id = 'w-unfold';

    const tab = (m, text) => { const b = btn('', '', () => { if (mode !== m) show(m); }, text); b.dataset.mode = m; return b; };
    const seg = el('div', 'w-seg', tab('feed', 'Хронологія'), tab('day', 'День')); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Вигляд архіву');
    modes = el('div', '', seg); modes.id = 'w-modes';
    feed = el('div'); feed.id = 'w-feed';
    here = el('div'); here.id = 'w-here';
    one = el('section', '', el('header'), el('div', 'w-stuff')); one.id = 'w-one'; one.hidden = true;
    ruler = el('i'); ruler.id = 'w-rule';  // порожня лінійка завширшки зі стрічку: за нею бачимо, що змінилася ширина вікна
    arch = el('div', 'only-wide', modes, here, ruler, feed, one); arch.id = 'w-arch';

    shelf = el('div'); shelf.id = 'w-shelf';
    const extra = btn('w-ico', 'Новий розділ', () => addNew(), ic('plus')); extra.id = 'w-plus';  // видно лише тоді, коли панель із кнопкою «+» сховали
    chapters = el('div', 'only-wide', el('header', 'w-top', el('h1', '', 'Розділи'), extra), shelf); chapters.id = 'w-chapters';
    qbox = el('input'); qbox.type = 'search'; qbox.id = 'w-q'; qbox.placeholder = 'Слово, місяць або рік'; qbox.autocomplete = 'off'; qbox.setAttribute('aria-label', 'Пошук в архіві');
    found = el('div'); found.id = 'w-found';
    search = el('div', 'only-wide', el('label', 'w-find', ic('find'), qbox), found); search.id = 'w-search';

    document.body.append(side, unfold);
    $('#tab-arch').append(arch); $('#tab-chapters').append(chapters); $('#tab-search').append(search);
    $('#tab-settings').prepend(el('header', 'w-top only-wide', el('h1', '', 'Налаштування')));
    root.classList.toggle('w-folded', store.get(FOLD) === '1');
    if (window.ResizeObserver) new ResizeObserver(keepSpot).observe(ruler);
    addEventListener('scroll', () => { if (on && !raf) raf = requestAnimationFrame(() => { raf = 0; bar(); follow(); note(); edges(); }); }, { passive: true });
    addEventListener('resize', () => { if (on) edges(); });
    document.addEventListener('click', e => { if (on && !e.target.closest('.w-more,.w-pop')) shut(); });
    document.addEventListener('keydown', keys);
    feed.addEventListener('scroll', reelMoved, true); one.addEventListener('scroll', reelMoved, true);
    qbox.oninput = () => { clearTimeout(qt); qt = setTimeout(hunt, 260); };
    buildComposer(); buildDrop(); setMode(mode);
    status(); app.drawHint();
  }
  const FOLD = 'cs_w_fold';
  function setFold(v) { slide(() => root.classList.toggle('w-folded', v)); store.set(FOLD, v ? '1' : null); (v ? unfold : $('#w-fold')).focus({ preventScroll: true }); }
  // панель ховається або повертається: архів одразу стає на нове місце, а око бачить, як він туди плавно переїжджає разом із нею
  let glide = null;
  function slide(fn) {
    const n = () => mode === 'day' ? one : feed, mid = () => { const r = n().getBoundingClientRect(); return (r.left + r.right) / 2; }, a = atHome() ? mid() : 0; if (glide) glide.cancel(); fn(); if (!atHome()) return;
    keepSpot(); const d = a - mid(); if (Math.abs(d) > 1 && !calm.matches && arch.animate) glide = arch.animate([{ transform: `translateX(${d}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }

  // рядок унизу колонки: чи все вже в Google Drive
  function status() {
    if (!built || !on) return;
    const s = cloud.state ? cloud.state() : {}, q = s.sending, n = s.pending || 0;
    let cls = '', head = 'Усе збережено', small = 'у твоєму Google Drive', act = null, p = 0;
    if (s.status === 'signed_out' || s.status === 'signing_in') { sync.hidden = s.status === 'signed_out'; cls = 'off'; head = 'Вхід через Google'; small = ''; }
    else if (s.status === 'expired' && !s.renewing) { cls = 'warn'; head = 'Google просить увійти'; small = 'Щоб бачити й надсилати нове'; act = ['Увійти', () => cloud.resume()]; }
    else if (s.online === false) { cls = 'off'; head = 'Немає інтернету'; small = n ? 'Записи надішлються самі' : 'Видно збережене раніше'; }
    else if (s.failed) { cls = 'warn'; head = 'Не надіслано: ' + s.failed; small = 'Запис чекає в цьому браузері'; act = ['Повторити', () => cloud.retryFailed()]; }
    else if (n) { cls = 'busy'; const lite = q && q.lite != null, make = q && q.make != null; p = q && q.total ? Math.floor((lite ? q.lite : make ? q.make : q.sent / q.total) * 100) : 0; head = lite ? `Готую легку копію ${p}%` : make ? `Готую копію ${p}%` : q && q.total > 1e6 ? `Надсилаю ${p}%` : 'Надсилаю'; small = n > 1 ? `Лишилося: ${n}. Не закривай вкладку` : 'Не закривай вкладку'; }
    else if (s.tidy && s.tidy.m > 3) { cls = 'busy'; p = Math.floor(s.tidy.n / s.tidy.m * 100); head = 'Впорядковую архів'; small = `${s.tidy.n} з ${s.tidy.m}`; }  // програми на ПК немає: по днях розкладає сам застосунок (2.18.0)
    root.classList.toggle('w-warn', cls === 'warn'); unfold.title = cls === 'warn' ? head : 'Показати панель'; arch.hidden = !!(K.signedOut && K.signedOut());
    const key = [cls, head, small, act && act[0]].join('|');
    if (s.status !== 'signed_out') sync.hidden = false;
    sync.style.setProperty('--p', Math.max(4, p));
    if (sync._k === key) return; sync._k = key; sync.className = cls;
    sync.replaceChildren(el('i'), el('div', '', el('b', '', head), small && el('small', '', small), act && btn('', '', act[1], act[0])));
  }

  /* ---------- календар ---------- */
  let mode = 'feed', cur = today(), shown = cur.slice(0, 7), pick = 0, hold = 0;  // pick — рік, відкритий у виборі місяця
  const tiles = new Map(), URLS = new Map();  // день → {d, n, id, b}: знімок для клітинки; URLS — їхні адреси в пам’яті
  const newest = () => (D.find(alive) || { date: today() }).date;
  const tileUrl = d => { const t = tiles.get(d); if (!t || !t.b || !count(d)) return ''; if (!URLS.has(d)) URLS.set(d, URL.createObjectURL(t.b)); return URLS.get(d); };
  const monthDates = k => D.filter(x => x.date.startsWith(k)).map(x => x.date).reverse();
  function cal() {
    if (!built) return;
    const t = today(), lo = D.length ? D[D.length - 1].date.slice(0, 7) : t.slice(0, 7), hi = t.slice(0, 7), [y, m] = shown.split('-').map(Number), home = mode === 'day' ? t : newest();
    const head = (name, first, last) => {
      const a = btn('name', '', null, el('b', '', name), ic('down')), n = btn('now', '', null, 'Сьогодні');
      a.dataset.pick = ''; a.setAttribute('aria-expanded', String(!!pick)); a.title = pick ? 'Повернутися до днів' : 'Обрати інший місяць';
      n.dataset.now = ''; n.hidden = !!pick || (cur === home && shown === hi);
      const ar = (i, v, off, label) => { const b = btn('ar', label, null, ic(i)); b.dataset.m = v; b.disabled = off; return b; };
      return el('div', 'w-chead', a, n, ar('prev', -1, first, pick ? 'Попередній рік' : 'Попередній місяць'), ar('next', 1, last, pick ? 'Наступний рік' : 'Наступний місяць'));
    };
    const cell = (cls, text, url) => { const b = btn('w-c' + cls, '', null, el('span', '', text)); if (url) { b.classList.add('has'); const i = el('i'); i.style.backgroundImage = `url("${url}")`; b.prepend(i); } return b; };
    // день із записами — папка, та сама, що в календарі на телефоні (folders.js): число на язичку, скільки записів — у куті, зсередини визирає знімок
    const folder = (cls, n, c, url) => btn('w-c fd' + cls, '', null, el('i', 'fd-in', url && peep(url)), window.CSFolders.front(), el('b', '', String(n)), el('small', '', c > 99 ? '99+' : String(c)));
    const out = [];
    if (pick) {
      out.push(head(String(pick), pick <= +lo.slice(0, 4), pick >= +hi.slice(0, 4)), el('div', 'w-mons', MONTH.map((name, i) => {
        const k = `${pick}-${K.pad(i + 1)}`, l = monthDates(k).filter(count), u = l.map(tileUrl).find(Boolean), b = cell((l.length ? ' some' : '') + (k === shown ? ' cur' : ''), name, u); b.dataset.k = k; b.disabled = k > hi; return b;
      })));
    } else {
      const first = (new Date(y, m - 1, 1).getDay() + 6) % 7, last = new Date(y, m, 0).getDate(), cells = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'].map(w => el('small', '', w));
      for (let i = 0; i < first; i++) cells.push(el('span'));
      for (let n = 1; n <= last; n++) {
        const d = `${shown}-${K.pad(n)}`, c = count(d), cls = (d === cur ? ' cur' : '') + (d === t ? ' today' : ''), b = c ? folder(cls, n, c, tileUrl(d)) : cell(cls, String(n));
        b.dataset.d = d; b.disabled = d > t; b.setAttribute('aria-label', long(d) + (c ? ', ' + notesOf(c) : '')); cells.push(b);
      }
      out.push(head(`${MONTH[m - 1]} ${y}`, shown <= lo, shown >= hi), el('div', 'w-grid', cells));
    }
    const f = document.activeElement, back = calBox.contains(f) ? ['pick', 'now', 'm', 'd', 'k'].filter(k => k in f.dataset).map(k => `[data-${k}="${f.dataset[k]}"]`)[0] : '';
    calBox.replaceChildren(...out);
    if (back) { const x = $(back, calBox); if (x) x.focus({ preventScroll: true }); }
    tileMonth();
  }
  const peep = (url, soft) => { const i = el('img', soft ? 'new' : ''); i.alt = ''; i.decoding = 'async'; i.src = url; return i; };
  function mark(d) {
    const m = d.slice(0, 7); cur = d;
    if (m !== shown || pick) { shown = m; pick = 0; cal(); return; }
    const a = $('.cur', calBox), b = $(`[data-d="${d}"]`, calBox), n = $('.now', calBox);
    if (a) a.classList.remove('cur'); if (b) b.classList.add('cur'); if (n) n.hidden = d === (mode === 'day' ? today() : newest()) && m === today().slice(0, 7);
  }
  function calClick(e) {
    const b = e.target.closest('button'); if (!b) return; const n = +(b.dataset.m || 0), d = b.dataset.d;
    if (n) { if (pick) pick += n; else shown = iso(new Date(+shown.slice(0, 4), +shown.slice(5) - 1 + n, 1, 12)).slice(0, 7); return cal(); }
    if ('pick' in b.dataset) { pick = pick ? 0 : +shown.slice(0, 4); return cal(); }
    if (b.dataset.k) { shown = b.dataset.k; pick = 0; return cal(); }
    if ('now' in b.dataset) return mode === 'day' && atHome() ? show('day', today()) : jump(newest());
    // порожній день відкривається в «Дні»: там одразу можна написати
    if (d) { mode === 'feed' && count(d) ? jump(d) : show('day', d); }
  }

  /* знімок для клітинки: перше фото дня, а якщо фото немає — обкладинка відео. Приватні записи в календар не потрапляють.
     Робимо лише для місяця, який на екрані, по три дні одразу; готове лежить у браузері */
  const firstPic = list => { const a = list.filter(e => !e.private).flatMap(e => visual(e).filter(hasPic).map(m => ({ m, e }))); return a.find(x => x.m.kind === 'image') || a[0] || null; };
  const jobs = []; let making = 0; const tried = new Map(), tileId = p => p ? p.m.id + K.ownCover(p.m, 't') : '';  // інша обкладинка відео (2.27.0) — інший знімок
  async function mini(b) {
    const u = URL.createObjectURL(b);
    try {
      const i = new Image(); await new Promise((res, rej) => { i.onload = res; i.onerror = rej; i.src = u; });
      const c = document.createElement('canvas'), s = Math.min(i.naturalWidth, i.naturalHeight), k = 96; c.width = c.height = k;
      c.getContext('2d').drawImage(i, (i.naturalWidth - s) / 2, (i.naturalHeight - s) / 2, s, s, 0, 0, k, k);
      return await new Promise(r => c.toBlob(r, 'image/jpeg', .82));
    } finally { URL.revokeObjectURL(u); }
  }
  async function makeTile(d) {
    let r = doc.get(d); if (!r || r.error) { r = await cloud.getDay(d, { ttl: 600000 }); if (r.error && !(r.entries || []).length) return; }
    const list = (r.entries || []).filter(e => !K.isDeletedLocal(e.id)), p = firstPic(list), id = tileId(p);
    const old = tiles.get(d); if (old && old.id === id && (old.b || !p)) { if (old.n !== count(d)) { old.n = count(d); tx('readwrite', s => s.put(old)).catch(() => {}); } return; }
    let b = null;
    if (p) { let src = null; const t_ = K.ownCover(p.m, 't') || (!p.m.blob && p.m.thumb); if (t_) src = await cloud.getMedia(t_, { noCache: true }).catch(() => null); src = src || await picture(p.m, true).catch(() => null); b = src ? await mini(src).catch(() => null) : null; if (!b && !src) return; }
    const t = { d, n: count(d), id, b }; tiles.set(d, t); if (URLS.has(d)) { URL.revokeObjectURL(URLS.get(d)); URLS.delete(d); }
    tx('readwrite', s => s.put(t)).catch(() => {});
    if (!on) return;
    if (pick) { calSoon(); return; }
    const i = $(`[data-d="${d}"] .fd-in`, calBox), u = tileUrl(d); if (i) i.replaceChildren(...(u ? [peep(u, !i.firstChild)] : []));
  }
  let calT = 0; const calSoon = () => { clearTimeout(calT); calT = setTimeout(() => { if (on) cal(); }, 120); };
  function tileJob(d) { if (jobs.includes(d) || (tried.get(d) || 0) > 2) return; tried.set(d, (tried.get(d) || 0) + 1); jobs.push(d); runJobs(); }
  function runJobs() { while (making < 3 && jobs.length) { const d = jobs.shift(); making++; makeTile(d).then(() => tried.delete(d), () => {}).finally(() => { making--; runJobs(); }); } }
  // день прочитали заново: перше фото могло змінитися
  function tileCheck(d) { const t = tiles.get(d); if (!t || !on) return; const p = firstPic(seen(d)); if (tileId(p) !== t.id) { tried.delete(d); tileJob(d); } }
  const refilm = mids => { for (const d of new Set([...byId.values()].filter(x => (x.e.media || []).some(m => mids.includes(m.id))).map(x => x.d))) tileCheck(d); };  // у цих відео інша обкладинка
  let tileRun = 0;
  async function tileMonth() {
    const run = ++tileRun, k = pick ? String(pick) : shown;
    const have = await tx('readonly', s => s.getAll(IDBKeyRange.bound(k, k + '~'))).catch(() => []);
    if (run !== tileRun || !on) return;
    let fresh = false; (have || []).forEach(t => { if (!tiles.has(t.d)) { tiles.set(t.d, t); fresh = fresh || !!(t.b && count(t.d)); } });
    if (fresh) { cal(); return; }
    const st = cloud.state ? cloud.state() : {}; if (st.status && st.status !== 'ok' && st.status !== 'expired') return;
    jobs.length = 0;
    if (pick) { for (let i = 1; i < 13; i++) { const a = monthDates(`${pick}-${K.pad(i)}`); if (a.length && !a.some(d => tileUrl(d))) { const d = a.find(x => !tiles.has(x)); if (d) tileJob(d); } } return; }
    monthDates(k).reverse().forEach(d => { const t = tiles.get(d); if (!t || t.n !== count(d)) tileJob(d); });
  }

  /* ---------- один запис. Картка така сама, як у програмі на комп’ютері (ui/app.js, ui/styles.css): спершу знімок на всю її ширину, слова під ним ---------- */
  // текст із живими посиланнями
  function say(p, text) {
    String(text).split(/(https?:\/\/[^\s<]+)/).forEach((s, i) => {
      if (!(i % 2)) { if (s) p.append(s); return; }
      const t = /[.,;:!?)»”]+$/.exec(s), a = el('a', '', t ? s.slice(0, t.index) : s); a.href = a.textContent; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.append(a, t ? t[0] : '');
    });
    return p;
  }
  const words = e => K.textOf(e).trim();
  // слова запису й рядки його посилань з картинками — ті самі, що на телефоні й у розділі (cloudview.js, linksOf; 2.24.0)
  const split = e => { const x = K.linksOf(e, () => reflow(x.el)); return x; };
  const alink = (p, t) => { p.innerHTML = K.chLinkifyHtml(K.escHtml(t)); return p; };
  // довгий текст тане й розгортається так само, як на телефоні й у розділі (parts.js, 2.26.0). Поки він росте, картки під ним їдуть разом із ним
  // і не перестрибують в інші колонки (_still)
  const long_ = (cls, t, o) => { if (!t) return null; const p = alink(el('p', cls), t), home = () => p.closest('.w-stuff'); p._long = window.CSParts.tuck(p, Object.assign({ floor: () => HEAD, stop: () => { const s = home(); if (s) s._still = true; }, grown: () => { const s = home(); if (s && s._W) lay([s]); } }, o)); return p; };
  // підпис замітки: дрібний, неяскравий
  const cap = t => long_('w-cap', t, { seen: 150, long: 240, rows: 4, tall: 8, peek: 2.2 });
  // повний текст нотатки чи публікації
  const para = t => long_('w-word', t);
  // час і те, чи запис уже надісланий
  const WAY = { queued: 'очікує відправки', sending: 'надсилається', failed: 'не надіслано' };
  const stampText = e => [e.time ? e.time.slice(0, 5) : '', e.pending === 'sent' ? (K.hasPc() ? 'надіслано, чекає на ПК' : '') : WAY[e.pending] ? K.sentText(WAY[e.pending], e.pending, e.id) : ''].filter(Boolean).join(' · ');
  function restamp(n) { const e = entry(n.dataset.i); if (!e) return; const t = stampText(e); if (n.textContent !== t) n.textContent = t; n.classList.toggle('say', !!WAY[e.pending]); n.toggleAttribute('data-p', !!e.pending); }
  const stamp = e => { const n = el('span', 'w-time', stampText(e)); n.dataset.i = e.id; n.classList.toggle('say', !!WAY[e.pending]); n.toggleAttribute('data-p', !!e.pending); return n; };
  const lk = () => { const n = el('span', 'w-lk', ic('lock')); n.title = 'Не потрапляє до розділів'; return n; };
  const leaf = (e, cls, ...kids) => { const a = el('article', 'w-e ' + cls, ...kids, e.private && lk(), acts(e)); a.dataset.e = e.id; return a; };

  /* меню «⋯» */
  function shut() { $$('.w-more>.w-menu,.w-pop>.w-menu').forEach(m => { if (m.dataset.keep) m.hidden = true; else m.remove(); }); $$('.w-more>button[aria-expanded=true],.w-pop>button[aria-expanded=true]').forEach(b => b.setAttribute('aria-expanded', 'false')); }
  const menuOpen = () => $('.w-more>button[aria-expanded=true],.w-pop>button[aria-expanded=true]');
  function dots(label, list) {
    const b = btn('', label, null, ic('dots')), box = el('div', 'w-more', b); b.removeAttribute('title'); b.setAttribute('aria-expanded', 'false');
    b.onclick = ev => {
      ev.stopPropagation(); const was = b.getAttribute('aria-expanded') === 'true'; shut(); if (was) return;
      const m = el('div', 'w-menu', list().map(([t, fn, cls, off]) => { const x = btn(cls || '', '', e => { e.stopPropagation(); shut(); b.focus({ preventScroll: true }); fn(); }, t); x.disabled = !!off; return x; }));
      b.setAttribute('aria-expanded', 'true'); box.append(m);
      const r = m.getBoundingClientRect(); if (r.bottom > innerHeight - 8 && r.height < b.getBoundingClientRect().top) m.classList.add('up');
    };
    return box;
  }
  const acts = e => env ? env.acts(e) : dots('Дії з записом', () => [['Змінити', () => edit(e.id)], K.filmItem(entry(e.id) || e), ['Видалити', () => remove(e.id), 'w-bad']].filter(Boolean));

  // фото: рамка потрібної форми стоїть одразу, саме фото приходить, коли до нього догортали
  function shot(e, m) {
    const img = el('img'), b = btn('w-shot', words(e).slice(0, 140) || 'Відкрити фото', () => open(e.id, m.id), img);
    img.alt = ''; img.decoding = 'async'; b.removeAttribute('title'); b.dataset.m = m.id; b._m = m;
    b._load = () => { b._load = null; loadPic(b, img, m, e); };
    return b;
  }
  const wake = b => { if (b && b._load) b._load(); };
  // у смузі з кількох файлів поле довкола знімка іншої форми — його ж розмите продовження
  const haze = (b, u) => { if (b.closest('.w-tr')) b.style.setProperty('--pic', `url("${u}")`); };
  async function loadPic(b, img, m, e) {
    let src = null, off = false;
    try { src = await later(() => b.isConnected ? picture(m) : null); } catch (x) { off = !!x && (x.code === 'offline' || x.code === 'auth'); }
    if (!b.isConnected) return;
    if (!src) { if (off || navigator.onLine === false) { b._load = () => { b._load = null; loadPic(b, img, m, e); }; b.dataset.wait = ''; } else rawPic(b, m, e); return; }
    delete b.dataset.wait;
    const u = URL.createObjectURL(src);
    img.onload = () => shaped(b, m, img.naturalWidth, img.naturalHeight);
    img.onerror = () => { img.onerror = null; URL.revokeObjectURL(u); if (K.isPoster(m.poster)) { img.src = m.poster; haze(b, m.poster); } else rawPic(b, m, e); };
    img.src = u; haze(b, u); if (m.blob && window.CSDevelop) window.CSDevelop.on(b, img, e, m, () => cloud.state());
  }
  // показати нічого: оригінал ще лише в черзі Google Drive або цей браузер такого формату не вміє (наприклад, HEIC)
  function rawPic(b, m, e) {
    const own = m.blob && m.kind === 'image', p = el('p', '', own ? 'Фото збережено, але цей браузер такого формату не показує: ' + (m.name || '') : m.transit ? 'Фото · натисни, щоб відкрити' : 'Фото: ' + (m.name || ''));
    b.classList.add('w-raw'); b.replaceChildren(p, ...$$('.w-time', b)); b.onclick = null; if (own || !m.transit) return;
    b.onclick = async () => {
      if (b.dataset.busy) return; b.dataset.busy = '1'; p.textContent = 'Фото · завантажую…';
      try { const src = await K.transitMedia(m, e, x => x.view || x.full, { noCache: true }), u = URL.createObjectURL(src), s = await measure(u); URL.revokeObjectURL(u); if (!s) throw 0; sizes.set(m.id, s); m.blob = m.blob || src; const n = shot(e, m); n.append(...$$('.w-time', b)); steady(() => { b.replaceWith(n); refit(n); }); wake(n); }
      catch (x) { delete b.dataset.busy; p.textContent = 'Фото не завантажилось · спробувати ще раз'; }
    };
  }
  // відео: рамка стоїть одразу, плеєр (той самий, що на телефоні й у розділі) приходить, коли до неї догортали
  function film(e, m) {
    const b = el('div', 'w-shot w-film'); b.dataset.m = m.id; b._m = m;
    b._load = () => { b._load = null; if (b.isConnected) b.prepend(K.mediaEl(m, entry(e.id) || e, false)); };
    b.addEventListener('load', ev => { const i = ev.target; if (i.tagName !== 'IMG') return; haze(b, i.src); if (!known(m)) shaped(b, m, i.naturalWidth, i.naturalHeight); }, true);
    // справжня форма відома лише самому відео: якщо обкладинка збрехала, рамка підлаштується, і смуг по боках не буде
    b.addEventListener('loadedmetadata', ev => shaped(b, m, ev.target.videoWidth, ev.target.videoHeight), true);
    return b;
  }
  const lazy = b => near(b, () => wake(b));
  /* форма рамки. Одне фото чи відео — рівно своя, тож смуг по боках не буває. Кільком файлам форму задає перший; решту видно цілком, а якщо форма майже та сама, знімок просто заповнює рамку */
  function form(b) {
    const m = b._m, a = ratio(m), reel = b.closest('.w-reel');
    if (!reel) { b.style.setProperty('--ar', a.toFixed(4)); b.style.maxWidth = tiny(m) ? Math.round(Math.max(m.w * 1.5, 120)) + 'px' : ''; return; }
    const all = [...reel.firstChild.children], f = all[0]._m, A = clamp(ratio(f), .5625, 1.91); reel.style.setProperty('--ar', A.toFixed(4));
    all.forEach(x => x.classList.toggle('w-fit', known(x._m) && Math.abs(Math.log(ratio(x._m) / A)) > .15));
  }
  // форму підтверджує сам файл: якщо в записі вона інша, рамка підлаштується, і знімок не буде ні обрізаний, ні зі смугами
  function shaped(b, m, w, h) { if (w > 0 && h > 0 && (!known(m) || Math.abs(clamp(w / h, .45, 3) / ratio(m) - 1) > .03)) { sizes.set(m.id, { w, h }); refit(b); } }
  function refit(b) { steady(() => { form(b); const s = b.closest('.w-stuff'); if (s) lay([s]); }); }
  const isSeen = m => m.kind === 'video' || hasPic(m);
  // замітка: одне фото чи відео, під ним підпис
  function single(e, m) {
    const v = m.kind === 'video', b = v ? film(e, m) : shot(e, m), x = split(e); b.append(stamp(e)); form(b);
    const a = leaf(e, v ? 'w-vd' : 'w-ph', b, cap(x.txt), x.el);
    if (!isSeen(m)) rawPic(b, m, e); else lazy(b);
    return a;
  }
  // музика та звуки з назвою: назва стоїть над плеєром. У голосових ім’я файлу нічого не каже
  function tune(m, e) {
    const s = (m.name || '').replace(/\.\w+$/, '').replace(/^\d\d-\d\d-\d\d[_ ]?/, '').replace(/_/g, ' ').trim(), t = m.title || (/\.(mp3|flac|wav|aac)$/i.test(m.name || '') && /\p{L}{3}/u.test(s) ? s : '');
    return t && t !== words(e) ? t : '';
  }
  function sound(m, e) {
    if (m.kind === 'audio' && (m.blob || m.voice || m.full || m.transit)) { const t = tune(m, e); return el('div', 'w-pill' + (t ? ' w-tune' : ''), t && el('b', '', t), K.voicePlayerEl(m, e, true)); }
    const name = m.title || m.name || '', path = m.full || m.transit, p = el('p', '', (m.kind === 'audio' ? 'Аудіо: ' : '') + name); p.title = name;
    const get = m.blob || path ? btn('w-ico', 'Завантажити', () => save(m, get), ic('save')) : null;
    return el('div', 'w-pill w-file', ic('file'), p, get);
  }
  async function save(m, b) {
    b.disabled = true;
    try { const f = m.blob || await cloud.getMedia(m.full || m.transit, { noCache: true }), a = el('a'); a.href = URL.createObjectURL(f); a.download = m.name || 'file'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
    catch (x) { app.toast('Файл не завантажився. Спробуй ще раз.'); }
    b.disabled = false;
  }
  // документ PDF — та сама картка з обкладинкою, що на телефоні (docs.js, 2.23.0)
  const other = (m, e) => K.isCircleMedia(m, e) ? el('div', 'w-round', K.mediaEl(m, e, false)) : window.CSDocs.isPdf(m) ? K.docs.card(m, e) : sound(m, e);
  // публікація: одна картка. Угорі фото й відео (кілька гортаються вбік), під ними повний текст, далі голосові, файли й посилання
  function pub(e, vis, rest) {
    const n = vis.length, slides = vis.map(m => m.kind === 'video' ? film(e, m) : shot(e, m)), x = split(e), t = para(x.txt), l = x.el, some = t || l || rest.length; let top = slides[0], under = null;
    if (n > 1) {
      const track = el('div', 'w-tr', slides), go_ = d => track.scrollTo({ left: clamp((track._i || 0) + d, 0, n - 1) * (track.clientWidth + 2), behavior: calm.matches ? 'instant' : 'smooth' });
      const back_ = btn('go l', 'Попереднє', () => go_(-1), ic('prev')); back_.disabled = true;
      top = el('div', 'w-reel', track, back_, btn('go r', 'Наступне', () => go_(1), ic('next')), n > 10 && el('span', 'w-num', '1/' + n));
      if (n <= 10) under = el('div', 'w-dots', slides.map((_, i) => el('i', i ? '' : 'on')));
    }
    form(slides[0]); top.append(stamp(e));
    slides.forEach((b, i) => { if (!isSeen(vis[i])) rawPic(b, vis[i], e); });
    const a = leaf(e, 'w-pub' + (some || under ? '' : ' w-po'), top, under, t, rest.map(m => other(m, e)), l);
    near(top, () => { wake(slides[0]); wake(slides[1]); });
    return a;
  }
  function reelMoved(ev) {
    const t = ev.target; if (!t.classList || !t.classList.contains('w-tr')) return;
    const i = Math.round(t.scrollLeft / (t.clientWidth + 2)), s = [...t.children]; if ((t._i || 0) === i) return; t._i = i; const r = t.parentNode, d = r.nextElementSibling;
    if (d && d.matches('.w-dots')) [...d.children].forEach((x, n) => x.classList.toggle('on', n === i)); const n = $('.w-num', r); if (n) n.textContent = `${i + 1}/${s.length}`;
    $('.go.l', r).disabled = !i; $('.go.r', r).disabled = i >= s.length - 1;
    [i, i + 1, i - 1].forEach(k => wake(s[k])); s.forEach((x, k) => { if (k !== i) $$('video', x).forEach(v => v.pause()); });
  }
  // нотатка й запис без фото та відео: спершу слова, під ними голосові й файли
  const plain = (e, list) => { const x = split(e); return leaf(e, 'w-note', para(x.txt) || (!list.length && !x.el && el('p', 'w-cap', 'Порожній запис')), list.map(m => other(m, e)), x.el, stamp(e)); };
  // голосове, кружечок або файл, під ним підпис
  function quick(e, m) {
    const o = other(m, e), ring = K.isCircleMedia(m, e), x = split(e); if (ring) o.append(stamp(e));
    return leaf(e, ring ? 'w-ring' : 'w-voice', o, cap(x.txt), x.el, !ring && stamp(e));
  }

  /* ---------- записи одного дня ---------- */
  // яка копія файлу вже є: коли програма на комп’ютері чи відправка додає нову, а картинка й так на місці, запис не перемальовуємо.
  // Лише мутна маленька копія (lq) поступається місцем чіткій (2.18.0)
  const has = m => m.kind === 'image' ? (hasPic(m) ? (m.lq ? 3 : 1) : m.transit ? 2 : 0) : m.kind === 'video' ? (m.blob || m.lite || m.full || m.transit || K.isVidPath(m.view) ? 1 : 0) + (m.view || m.thumb || K.isPoster(m.poster) ? 2 : 0) : m.blob || m.voice || m.full || m.transit ? 1 : 0;
  const sig = e => JSON.stringify([K.lookOf(e), words(e), e.links || 0, e.time, !!e.private, (e.media || []).map(m => [m.id, m.kind, has(m)])]);
  const groups = list => list.map(e => {
    const ms = e.media || [], vis = visual(e), one_ = ms.length === 1 && (K.lookOf(e) === 'zam' || !words(e));
    return { k: e.id + sig(e), make: () => one_ && vis.length ? single(e, vis[0]) : vis.length ? pub(e, vis, ms.filter(m => !vis.includes(m))) : one_ ? quick(e, ms[0]) : plain(e, ms) };
  });
  // міняємо лише те, що справді змінилося: відео, яке грає поруч, не переривається
  function fill(stuff, list) {
    const was = new Map([...stuff.children].map(c => [c._k, c])), keep = new Set(list.map(g => g.k)); let moved = false;
    for (const [k, c] of was) if (!keep.has(k)) { drop(c); moved = true; }
    let next = stuff.firstElementChild;
    for (const g of list) {
      let c = was.get(g.k);
      if (c === next && c) { next = c.nextElementSibling; continue; }
      if (!c || !keep.has(g.k)) { c = g.make(); c._k = g.k; if (growth) growth.observe(c); } moved = true; stuff.insertBefore(c, next);
    }
    $$('.w-time[data-p]', stuff).forEach(restamp); if (moved) stuff._still = false;
    return moved;
  }

  /* ---------- місце карток. Як у програмі на комп’ютері: кілька колонок, кожна наступна картка стає туди, де вище вільно.
     Записів у дні менше, ніж колонок, — вони стоять посередині: стрічка тримається осі екрана, а не тулиться ліворуч ---------- */
  const GAP = 20, WANT = 320;  // WANT — ширина картки, до якої прагнемо: у програмі вона 305–336 (найбільшу дають #w-feed і #w-one у wide.css)
  let laying = false;
  function lay(list) { if (laying) return; laying = true; try { spread(list); } finally { laying = false; } }  // довгі тексти згортаються всередині самої розкладки: вдруге її не починаємо
  function spread(list) {  // спершу всі ширини, потім усі висоти: сторінка перераховується один раз, а не на кожну картку
    const work = [];
    for (const s of list) if (s) { s._W = s.clientWidth; const kids = s._W ? [...s.children].filter(c => c.matches('.w-e')) : []; if (kids.length) work.push({ s, kids }); else if (s._W) s.style.height = ''; }
    for (const x of work) { x.n = Math.max(1, Math.round((x.s._W + GAP) / (WANT + GAP))); x.w = Math.floor((x.s._W - GAP * (x.n - 1)) / x.n); if (x.s._n !== x.n) { x.s._n = x.n; x.s._still = false; } x.kids.forEach(c => { c.style.width = x.w + 'px'; }); }
    window.CSParts.measure(work.flatMap(x => x.kids).flatMap(c => $$('.w-word,.w-cap', c)).map(p => p._long).filter(Boolean));
    work.forEach(x => { x.h = x.kids.map(c => c.offsetHeight); });
    for (const x of work) {
      const col = Array(x.n).fill(0), aside = Math.max(0, x.n - x.kids.length) / 2;
      x.kids.forEach((c, i) => { let k = c._col; if (!x.s._still || !(k >= 0 && k < x.n)) { k = 0; col.forEach((y, j) => { if (y < col[k] - .5) k = j; }); } c._col = k; c.style.left = Math.round((k + aside) * (x.s._W + GAP) / x.n) + 'px'; c.style.top = col[k] + 'px'; c._h = x.h[i]; col[k] += x.h[i] + GAP; });
      x.s.style.height = Math.max(...col) - GAP + 'px';
    }
  }
  // картка сама стала вищою чи нижчою (розгорнули посилання): сусідні стають на нові місця, а її початок лишається на екрані
  function reflow(n) {
    const s = n.closest('.w-stuff'), c = n.closest('.w-e'), box = n.closest('#w-line'); if (!s) return; steady(() => lay([s]));
    const y = c.getBoundingClientRect().top - (box ? box.getBoundingClientRect().top : 0); if (y < 0) (box || window).scrollBy({ top: y - (box ? 20 : HEAD), behavior: 'instant' });
  }
  // дні, які малювали, поки їх не було видно, і всі дні, коли змінилася ширина вікна
  function relay() { const l = $$('.w-b:not([hidden]) .w-stuff', feed).concat($('.w-stuff', one)).filter(s => s.clientWidth && s.clientWidth !== s._W); if (l.length) lay(l); }
  // запобіжник: висота картки змінилася з іншої причини (прийшов рядок стану, фото виявилося іншої форми)
  const growth = window.ResizeObserver ? new ResizeObserver(es => { const l = new Set(es.map(x => x.target).filter(c => c.isConnected && c.offsetHeight && Math.abs(c.offsetHeight - (c._h || 0)) > 1).map(c => c.closest('.w-stuff'))); l.delete(null); if (l.size) steady(() => lay([...l])); }) : null;
  const bare = (s, n) => { s._late = true; s._W = 0; s.style.height = ''; s.replaceChildren(n); };

  /* ---------- «Хронологія»: у сторінці лежать лише дні поблизу, решта з’являється, коли догортали ---------- */
  const HEAD = 86, STEP = 7, MAX = 140, FRESH = 300000;
  let win = [], gen = 0, ver = 0, busy = { up: false, down: false };  // win — дні на сторінці, згори вниз; ver — номер останнього оновлення даних
  const rows = new Map();
  const atHome = () => view === 'arch', inFeed = () => on && atHome() && mode === 'feed';
  function block(d) {
    const t = at(d), old = rows.get(d); if (old) drop(old);
    const to = btn('to', '', () => show('day', d), el('b', '', String(t.getDate())), el('span', '', MON[t.getMonth()]), el('small', '', WEEK[t.getDay()]), d === today() && el('small', '', 'сьогодні')); to.title = 'Відкрити цей день';
    const box = el('div', 'w-b', el('section', 'w-day', el('header', 'w-date', to, btn('new', 'Додати в цей день', () => app.openComposer('note', d), ic('plus'))), el('div', 'w-stuff')));
    box.dataset.d = d; rows.set(d, box); paintDay(box); return box;
  }
  function paintDay(b) {
    const d = b.dataset.d, x = doc.get(d), stuff = $('.w-stuff', b); b._ver = ver;
    if (x && x.error) { if (!stuff.children.length || stuff._late) bare(stuff, late(x.error, () => retryDay(b))); b.hidden = false; return; }
    if (stuff._late) { stuff._late = false; stuff.replaceChildren(); }
    const list = seen(d); b.hidden = !list.length; fill(stuff, groups(list));
  }
  const late = (err, again) => el('p', 'w-late', err && err.code === 'offline' ? 'Цей день відкриється, коли буде інтернет.' : 'Цей день не завантажився.', btn('', '', again, 'Спробувати ще раз'));
  async function retryDay(b) { await readDay(b.dataset.d, { force: true }); await shapes(b.dataset.d); if (b.isConnected) steady(() => { paintDay(b); heads(); }); settle([b]); }
  // блоки стали на сторінку: тепер картки в них можна розставити
  const settle = list => lay(list.map(b => $('.w-stuff', b)));
  // назва місяця стоїть над його найновішим днем; над найновішим днем усього архіву її немає
  function heads() {
    let above = win.length && pos.get(win[0]) > 0 ? (D.slice(0, pos.get(win[0])).reverse().find(alive) || {}).date : '';
    for (const d of win) {
      const b = rows.get(d); if (!b || b.hidden) continue;
      const k = d.slice(0, 7), h = $('.w-mon', b);
      if (above && above.slice(0, 7) !== k) {
        const all = D.filter(x => x.date.startsWith(k) && alive(x)), name = MONTH[+k.slice(5) - 1] + (k.slice(0, 4) === today().slice(0, 4) ? '' : ' ' + k.slice(0, 4)), info = `${daysOf(all.length)}, ${notesOf(all.reduce((s, x) => s + count(x.date), 0))}`;
        if (!h) b.prepend(el('h2', 'w-mon', name, el('small', '', info))); else if ($('small', h).textContent !== info) $('small', h).textContent = info;
      } else if (h) h.remove();
      above = d;
    }
  }
  const load = list => pool(list, 4, async d => { const x = doc.get(d); if (!x || x.error) await readDay(d, { ttl: FRESH }); await shapes(d); });

  // що б не змінилося вище, те, на що людина дивиться, лишається на місці
  const items = () => $$('.w-b:not([hidden])>.w-mon,.w-b:not([hidden])>.w-day>.w-stuff>*', feed);
  const topItem = () => items().find(x => x.getBoundingClientRect().bottom > HEAD);
  function steady(fn) {
    if (!inFeed() || scrollY < 40) return fn();
    const a = topItem(), y = a && a.getBoundingClientRect().top; fn();
    if (a && a.isConnected) { const dy = a.getBoundingClientRect().top - y; if (Math.abs(dy) > .5) { scrollBy({ top: dy, behavior: 'instant' }); wasY = scrollY; } }
  }
  async function more(dir) {
    const k = dir > 0 ? 'down' : 'up'; if (busy[k] || !win.length) return;
    const i = pos.get(dir > 0 ? win[win.length - 1] : win[0]); if (i == null) return;
    const list = (dir > 0 ? D.slice(i + 1, i + 1 + STEP) : D.slice(Math.max(0, i - STEP), i)).map(x => x.date); if (!list.length) return;
    busy[k] = true; const g = gen;
    try {
      await load(list); if (g !== gen || !inFeed()) return;
      const add_ = list.filter(d => !win.includes(d)), blocks = add_.map(block);
      if (dir > 0) { feed.append(...blocks); win.push(...add_); heads(); settle(blocks); if (win.length > MAX) steady(() => trim(win.splice(0, win.length - MAX))); }
      else { steady(() => { feed.prepend(...blocks); win.unshift(...add_); heads(); settle(blocks); }); if (win.length > MAX) trim(win.splice(MAX)); }
    } finally { if (g === gen) busy[k] = false; }
    if (g === gen) { ahead(dir); edges(); }
  }
  function trim(list) { list.forEach(d => { const b = rows.get(d); if (b) drop(b); rows.delete(d); if (d !== cur) { const x = doc.get(d); if (x) x.entries.forEach(e => byId.delete(e.id)); doc.delete(d); } }); heads(); }
  // дані наступних двох тижнів беремо наперед, самі картинки — ні
  let aheadP = null;
  function ahead(dir) { if (aheadP || !win.length) return; const i = pos.get(dir > 0 ? win[win.length - 1] : win[0]); if (i == null) return; const list = (dir > 0 ? D.slice(i + 1, i + 15) : D.slice(Math.max(0, i - 14), i)).map(x => x.date).filter(d => !doc.has(d)); if (list.length) aheadP = load(list).catch(() => {}).finally(() => { aheadP = null; }); }
  let edgeT = 0;
  function edges() {
    if (!inFeed() || !win.length) return;
    if (Date.now() < hold) { clearTimeout(edgeT); edgeT = setTimeout(edges, hold - Date.now() + 40); return; }
    const r = feed.getBoundingClientRect(); if (!r.height) return;
    if (r.bottom < innerHeight * 3.5) more(1);
    if (r.top > -innerHeight * 1.5) more(-1);
    freshen();
  }
  // дні, прочитані до останнього оновлення, перечитуємо, коли вони знову поруч
  let freshP = null;
  function nearDays() { const h = innerHeight; return win.filter(d => { const b = rows.get(d); if (!b) return false; if (b.hidden) return true; const r = b.getBoundingClientRect(); return r.bottom > -h && r.top < h * 2; }); }
  function freshen() {
    if (freshP || !ver) return; const list = nearDays().filter(d => rows.get(d)._ver !== ver).slice(0, 12); if (!list.length) return;
    const g = gen; list.forEach(d => { rows.get(d)._ver = ver; });
    freshP = pool(list, 4, d => readDay(d).then(() => shapes(d))).then(() => { if (g === gen && on) redo(list); }).catch(() => {}).finally(() => { freshP = null; });
  }
  // день із новим записом стає на своє місце одразу. false — поруч із ним на сторінці нічого немає, треба перейти туди
  function place(d) {
    if (rows.has(d)) { redo([d]); return true; }
    const i = pos.get(d); if (i == null || !win.length) return false;
    const a = win.indexOf((D[i - 1] || {}).date), b = win.indexOf((D[i + 1] || {}).date); if (a < 0 && b < 0) return false;
    steady(() => { const n = block(d), k = b < 0 ? a + 1 : b; feed.insertBefore(n, rows.get(win[k]) || null); win.splice(k, 0, d); heads(); settle([n]); });
    return true;
  }
  const watched = fn => { if (!window.CSParts.full()) return false; window.CSParts.idle().then(fn); return true; };  // поки відео на весь екран, записи під ним не перемальовуємо
  function redo(list) { if (watched(() => redo(list))) return; steady(() => { const b = list.map(d => rows.get(d)).filter(Boolean); b.forEach(paintDay); heads(); settle(b); }); }

  function render(list) {
    gen++; busy = { up: false, down: false }; feed.getAnimations().forEach(a => a.cancel());
    [...feed.children].forEach(drop); rows.clear(); win = list.slice(); feed.append(...win.map(block)); heads(); settle([...rows.values()]);
  }
  const around = d => { const i = pos.get(d); return D.slice(Math.max(0, i - 2), i + STEP - 1).map(x => x.date); };
  const spinner = text => el('p', 'w-none', el('span', 'spinner'), text || '');

  let mark_ = 0;
  async function jump(d, id, atOnce) {
    if (!atHome()) go('arch'); if (mode !== 'feed') setMode('feed');
    const x = pos.has(d) && alive(D[pos.get(d)]) ? d : (D.find(y => y.date < d && alive(y)) || [...D].reverse().find(alive) || {}).date; if (!x) { if (!D.length) start(); return; }
    const run = ++mark_; mark(x); hold = Date.now() + 160;
    let b = rows.get(x), far = atOnce;
    if (!b || b.hidden) {
      const list = around(x), t = setTimeout(() => { feed.style.opacity = '.45'; }, 180);
      await load(list); clearTimeout(t); feed.style.opacity = ''; if (run !== mark_ || !inFeed()) return;
      render(list); b = rows.get(x); far = true; if (!b) return;
    }
    const e = id && $(`[data-e="${CSS.escape(id)}"]`, b), first = D.find(alive), top = first && first.date === x ? 0 : scrollY + b.getBoundingClientRect().top + ($('.w-mon', b) ? $('.w-day', b).offsetTop - b.offsetTop : 0) - HEAD;
    const y = Math.max(0, e && e.getBoundingClientRect().top - b.getBoundingClientRect().top > innerHeight * .6 ? scrollY + e.getBoundingClientRect().top - HEAD : top);
    far = far || Math.abs(y - scrollY) > innerHeight * 3; hold = Date.now() + (far || calm.matches ? 160 : 900); modes.classList.remove('away');
    scrollTo({ top: y, behavior: far || calm.matches ? 'instant' : 'smooth' });
    if (far && !calm.matches) feed.animate([{ opacity: 0 }, { opacity: 1 }], 320);
    $$('.w-flash', feed).forEach(n => n.classList.remove('w-flash')); void b.offsetWidth; $('.w-day', b).classList.add('w-flash');
    setTimeout(edges, hold - Date.now() + 40);
  }

  /* що видно під час гортання: день у календарі, перемикач угорі, місце в стрічці */
  let raf = 0, wasY = 0;
  function bar() { const y = scrollY; if (!atHome()) return; if (y < 90 || Date.now() < hold) modes.classList.remove('away'); else if (Math.abs(y - wasY) > 6) modes.classList.toggle('away', y > wasY); wasY = y; }
  function follow() {
    if (!inFeed() || Date.now() < hold || !win.length) return;
    const y = innerHeight * .4; let d = win.find(x => !rows.get(x).hidden);
    if (scrollY + innerHeight >= root.scrollHeight - 4 && win[win.length - 1] === D[D.length - 1].date) d = [...win].reverse().find(x => !rows.get(x).hidden);
    else for (const x of win) { const b = rows.get(x); if (b.hidden) continue; if (b.getBoundingClientRect().top > y) break; d = x; }
    if (d && (d !== cur || shown !== cur.slice(0, 7))) mark(d);
  }
  // місце в стрічці не губиться, коли міняється її ширина: потягли вікно
  let spot = null, girth = 0, still = -1;  // still — куди прокрутили самі: таке місце заново не запам’ятовуємо, щоб не набігали округлення
  const broad = () => feed.hidden ? 0 : ruler.getBoundingClientRect().width;  // ширина всього місця, а не самої стрічки: порожня стрічка ширша
  function note() {
    if (!inFeed() || broad() !== girth || Math.abs(scrollY - still) < 1) return; spot = null; still = -1; if (scrollY < 40) return;
    const e = topItem(); if (!e) return; const r = e.getBoundingClientRect(); spot = { e, k: Math.max(0, HEAD - r.top) / (r.height || 1), gap: Math.max(0, r.top - HEAD) };
  }
  function keepSpot() {
    relay(); const w = broad(); if (!w || w === girth) return;
    if (girth && spot && spot.e.isConnected) { const r = spot.e.getBoundingClientRect(); hold = Date.now() + 120; scrollBy({ top: r.top + spot.k * r.height - spot.gap - HEAD, behavior: 'instant' }); still = scrollY; }
    girth = w;
  }

  /* ---------- перший показ і тихі оновлення ---------- */
  let starting = null;
  function start() { return starting || (starting = start_().finally(() => { starting = null; })); }
  async function start_() {
    const s = D.length ? null : K.readTlSnap();
    if (s && s.dates && s.dates.length && s.days && s.days.length) {
      setDates(s.dates); s.days.forEach(x => got(x.date, x)); const list = s.days.map(x => x.date).filter(d => pos.has(d));
      await Promise.race([Promise.all(list.slice(0, 3).map(shapes)), wait(400)]);
      if (!on) return; home(); render(list); cal(); said(); listed = true; Promise.all(list.map(shapes)).then(() => 0); syncQuiet(); return;
    }
    if (!D.length) { feed.replaceChildren(spinner()); cal(); }
    const ld = await cloud.listDates({}); if (!on) return; listed = true;
    if (!(ld.dates || []).length) { setDates([]); render([]); feed.append(ld.error ? el('p', 'w-none', ld.error.code === 'auth' ? 'Записи з’являться тут після входу.' : ld.error.msg || 'Архів не завантажився.') : K.startBlock()); home(); cal(); said(); return; }
    setDates(ld.dates); const list = D.slice(0, STEP).map(x => x.date); await load(list); if (!on) return;
    render(list); home(); cal(); said(); snap(); if (!win.some(d => !rows.get(d).hidden)) emptyCheck(); edges();
  }
  const home = () => { cur = mode === 'day' ? cur : newest(); shown = cur.slice(0, 7); };
  const said = () => { if (K.onTimeline) K.onTimeline(mode === 'feed' && win.some(d => rows.get(d) && !rows.get(d).hidden)); };
  const snap = () => { const l = D.slice(0, STEP); if (l.length && l.every(x => doc.has(x.date) && !doc.get(x.date).error)) K.saveTlSnap(D, l.map(x => ({ date: x.date, entries: doc.get(x.date).entries }))); };
  // усе видалено або ще нічого немає: запрошення почати
  function emptyCheck() { const any = D.some(alive), s = $('.start', feed); if (any) { if (s) s.remove(); return; } if (!s) { render([]); feed.append(K.startBlock()); } }

  let quietP = null, again = null;
  function syncQuiet(force) {
    if (!on || !live) return Promise.resolve(); if (starting) return starting.then(() => syncQuiet(force));
    if (quietP) { again = again || force || 'soft'; return quietP; }
    return quietP = quietly(force === true).catch(() => {}).finally(() => { quietP = null; if (again) { const f = again === true; again = null; syncQuiet(f); } });
  }
  async function quietly(force) {
    const ld = await cloud.listDates({ force }), list = ld.dates || []; if (!on || (ld.error && !list.length)) return;
    const newV = ver + 1, need = new Set(list.slice(0, STEP).map(x => x.date)); nearDays().forEach(d => need.add(d)); if (mode === 'day') need.add(cur);
    const ids = new Set(list.map(x => x.date)), g = gen, y0 = scrollY;
    await pool([...need].filter(d => ids.has(d) || d === cur || doc.has(d)), 4, d => readDay(d, { force }).then(() => shapes(d)));
    if (window.CSOpen) await window.CSOpen.done;  // анімація відкриття ще летить до верхнього запису: хай спершу стане на місце
    await window.CSParts.idle();
    if (!on) return; ver = newV; const top = !win.length || !D.length || win[0] === D[0].date; setDates(list); listed = true;
    if (!list.length) { emptyCheck(); cal(); if (mode === 'day') paintOne(); return; }
    if (g !== gen) { cal(); return; }  // стрічку тим часом намалювали заново: вона вже свіжа
    if (!win.length || $('.start', feed)) { const l = D.slice(0, STEP).map(x => x.date); await load(l); if (!on) return; render(l); }
    else {
      const last = win[win.length - 1]; let want = D.filter(x => (top || x.date <= win[0]) && x.date >= last).map(x => x.date);
      const extra = want.filter(d => !win.includes(d));
      if (extra.length > 40) { if (y0 < 40) { const l = D.slice(0, STEP).map(x => x.date); await load(l); if (on) render(l); } }
      else {
        await load(extra); if (!on || g !== gen) return;
        steady(() => {
          win.filter(d => !want.includes(d)).forEach(d => { const b = rows.get(d); if (b) drop(b); rows.delete(d); }); win = want.slice();
          let next = feed.firstElementChild; const fresh = [];
          for (const d of win) { let b = rows.get(d); if (b && b === next) { next = b.nextElementSibling; } else { if (!b) { b = block(d); fresh.push(b); } feed.insertBefore(b, next); } if (need.has(d)) paintDay(b); }
          heads(); settle([...rows.values()].filter(b => need.has(b.dataset.d) || fresh.includes(b)));
        });
      }
    }
    emptyCheck(); $$('[data-wait]', arch).forEach(wake); snap(); cal(); said(); if (mode === 'day') paintOne(); edges();
  }

  /* ---------- «День» ---------- */
  function setMode(m) {
    mode = m; K.hush();
    $$('[data-mode]', modes).forEach(b => { b.classList.toggle('on', b.dataset.mode === m); b.setAttribute('aria-pressed', String(b.dataset.mode === m)); });
    feed.hidden = m !== 'feed'; one.hidden = m !== 'day'; relay(); seat(); trail();
  }
  function show(m, d, id) {
    const was = mode; d = d || cur; if (!atHome()) go('arch'); setMode(m);
    if (m === 'feed') { if (!listed && !D.length) { start(); return; } jump(d, null, was !== 'feed'); said(); return; }
    mark_++; mark(d); trail(); app.setDay(d); app.refresh(); drawOne(id); scrollTo({ top: 0, behavior: 'instant' }); if (K.onTimeline) K.onTimeline(false);
    if (!calm.matches) one.animate([{ opacity: 0 }, { opacity: 1 }], 220);
  }
  let oneD = '';
  async function drawOne(id) {
    const d = cur, same = oneD === d; if (!same) { const s = $('.w-stuff', one); [...s.children].forEach(drop); s._late = false; s.style.height = ''; oneD = d; }
    paintOne(!doc.has(d)); await readDay(d).then(() => shapes(d)); if (d !== cur || mode !== 'day' || !on) return;
    paintOne(); if (id) lit(id, one);
    const [a, b] = sides(); [a, b].forEach(x => { if (x && !doc.has(x) && pos.has(x)) readDay(x, { ttl: FRESH }); });
  }
  const sides = () => [(D.find(x => x.date < cur && alive(x)) || {}).date, ([...D].reverse().find(x => x.date > cur && alive(x)) || (cur < today() ? { date: today() } : {})).date];
  function paintOne(wait_) {
    if (mode !== 'day' || watched(() => paintOne(wait_))) return;
    const t = at(cur), n = count(cur), [a, b] = sides(), go_ = (d, i, label) => { const x = btn('w-ico', label, () => show('day', d), ic(i)); if (d) x.title = long(d); else x.disabled = true; return x; };
    const head = $('header', one), f = head.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : '';
    head.replaceChildren(el('b', '', String(t.getDate())), el('p', '', `${MON[t.getMonth()]} ${t.getFullYear()}`, el('small', '', WEEK[t.getDay()] + (cur === today() ? ', сьогодні' : '') + (n ? ' · ' + notesOf(n) : ''))), go_(a, 'prev', 'Попередній день'), go_(b, 'next', 'Наступний день'));
    if (f) { const x = $(`[aria-label="${f}"]`, head); if (x) x.focus({ preventScroll: true }); }
    const stuff = $('.w-stuff', one), x = doc.get(cur), list = seen(cur);
    if (wait_ && !list.length) { if (!stuff.children.length) { stuff._late = true; setTimeout(() => { if (stuff._late && !stuff.children.length) bare(stuff, spinner()); }, 250); } return; }
    if (stuff._late) { stuff._late = false; stuff.replaceChildren(); }
    if (x && x.error && !list.length) { bare(stuff, late(x.error, () => drawOne())); return; }
    if (!list.length) { bare(stuff, el('p', 'w-none', 'У цей день записів немає.')); return; }
    fill(stuff, groups(list)); lay([stuff]);
  }
  // щойно доданий запис на мить підсвічується
  function lit(id, box, stay) { const n = $(`[data-e="${CSS.escape(id)}"]`, box); if (!n) return; const r = n.getBoundingClientRect(); if (!stay && (r.bottom > innerHeight || r.top < HEAD)) n.scrollIntoView({ block: 'center', behavior: 'instant' }); $$('.w-new').forEach(x => x.classList.remove('w-new')); (n.matches('.w-ph') ? $('.w-shot', n) : n.matches('.w-ring') ? $('.w-round', n) : n).classList.add('w-new'); setTimeout(() => $$('.w-new').forEach(x => x.classList.remove('w-new')), 2000); }

  /* ---------- меню й розділи екрана ---------- */
  let view = 'arch'; const kept = {};
  function go(name) {
    if (name === 'arch' && atHome()) { if (mode === 'feed') { if (win.length && D.length && win[0] !== D[0].date) jump(newest()); else scrollTo({ top: 0, behavior: calm.matches || scrollY > innerHeight * 4 ? 'instant' : 'smooth' }); } else scrollTo({ top: 0, behavior: 'smooth' }); return; }
    app.showNav(name);
  }
  // showNav із app.js: до перемикання запам’ятовуємо місце, після — повертаємо
  function leave(name) { if (name === view) return; kept[view] = scrollY; K.hush(); shut(); }
  function nav(name) {
    const was = view; view = name; build();
    $$('nav [data-go]', side).forEach(b => { const x = b.dataset.go === name; b.classList.toggle('on', x); if (x) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }); $('#w-add span', side).textContent = name === 'chapters' ? 'Новий розділ' : 'Новий запис';
    relay(); seat(); trail(); if (name === 'search') { hunt(); qbox.focus({ preventScroll: true }); }
    if (name === was) return; hold = Date.now() + 120; scrollTo({ top: name === 'arch' ? kept.arch || 0 : 0, behavior: 'instant' }); if (name === 'arch') { wasY = scrollY; edges(); }
  }

  /* ---------- вікна ---------- */
  // поки відкрите вікно, сторінка під ним не гортається; розділ, майстер і фото займають усе вікно
  const guided = () => !!(window.CSGuide && window.CSGuide.on);  // відкрито «Як це працює» (guide.js)
  function lock() { const full = on && !!(viewer || reader || wiz), pdf = on && window.PdfView.on(), any = full || pdf || (on && (guided() || !!$('.w-back,.ch-share') || !sheet().hidden)); root.classList.toggle('w-lock', any); root.classList.toggle('w-full', full); [side, unfold, ...$$('main')].forEach(n => { if (n) n.inert = any; }); trail(); }
  addEventListener('pdfview', () => { if (built) lock(); });
  const back = () => { const f = document.activeElement; return () => { if (f && f.isConnected && f.focus) f.focus({ preventScroll: true }); }; };
  let asking = null;
  function ask(text, yes, no) {
    if (asking) asking(false);
    return new Promise(res => {
      const ret = back(), p = el('p', '', text), n = btn('w-chip', '', () => asking(false), no || 'Скасувати'), y = btn('w-chip w-bad', '', () => asking(true), yes || 'Видалити');
      const box = el('div', 'w-back only-wide', el('div', 'w-win small', p, el('footer', '', n, y))); box.id = 'w-ask'; box.firstChild.setAttribute('role', 'alertdialog'); box.firstChild.setAttribute('aria-label', text);
      box.onmousedown = e => { if (e.target === box) asking(false); };
      asking = v => { asking = null; box.remove(); lock(); ret(); res(v); };
      document.body.append(box); lock(); n.focus();
    });
  }

  /* змінити текст запису */
  let editing = null;
  // own — запис відкрито в майстрі розділу: { e, after() — текст змінили, out() — від запису без фото не лишилося нічого }
  function edit(id, own) {
    const e = own ? own.e : entry(id); if (!e) return; const ret = back(), old = words(e), t = el('textarea'), only = !(e.media || []).length;
    t.value = K.textOf(e); t.placeholder = only ? 'Текст запису' : 'Підпис'; t.setAttribute('aria-label', 'Текст запису'); grow(t);
    const ok = btn('w-white', '', () => done(), 'Зберегти'), box = el('div', 'w-back only-wide', el('div', 'w-win', el('header', '', el('b', '', 'Змінити запис')), t, el('footer', '', btn('w-chip', '', () => editing(), 'Скасувати'), ok))); box.id = 'w-edit';
    const close = () => { editing = null; box.remove(); lock(); ret(); };
    async function done() {
      const v = t.value.trim(); if (v === old) return close(); if (!v && only) { close(); if (own) own.out(); else remove(id); return; }
      ok.disabled = true; const now = (!own && entry(id)) || e;
      try { await cloud.editEntry(now, { text: t.value }); } catch (x) { ok.disabled = false; app.toast('Не вдалося зберегти. Спробуй ще раз.'); return; }
      close(); if (own) own.after(); touched(now.date || (byId.get(id) || {}).d); app.toast('Зміни збережено');
    }
    editing = async () => { if (t.value.trim() !== old && !(await ask('Закрити без змін?', 'Закрити'))) return; if (editing) close(); }; editing.dirty = () => t.value.trim() !== old;
    box.onmousedown = ev => { if (ev.target === box) editing(); };
    t.onkeydown = ev => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); done(); } };
    document.body.append(box); lock(); t.focus(); t.setSelectionRange(t.value.length, t.value.length);
  }
  async function remove(id) {
    const x = byId.get(id); if (!x || !(await ask(K.hasPc() ? 'Видалити запис? На комп’ютері з програмою він піде в кошик.' : 'Видалити запис?'))) return;
    K.markDeletedLocal(id); redraw(x.d); app.toast('Запис видалено');
    await cloud.deleteEntry(x.e).catch(() => {}); syncQuiet();
  }
  // день змінився тут: показуємо одразу, решту підтягне тихе оновлення
  function redraw(d) { if (rows.has(d)) redo([d]); if (mode === 'day' && cur === d) paintOne(); emptyCheck(); cal(); snap(); }
  async function touched(d) { if (!d) return syncQuiet(); await readDay(d).then(() => shapes(d)); if (on) redraw(d); }

  /* ---------- «Новий запис»: в архіві — поле просто на сторінці, над записами; звідусіль, де його не видно, — вікно. Сама форма одна, з app.js ---------- */
  let panel, txt, tall, pop, popText, popFile, popDay, boxed = false;  // boxed — архів відкрито, але форма тимчасово у вікні
  const inDay = () => on && atHome() && mode === 'day', sheet = () => $('#composer-sheet'), opened = () => sheet().classList.contains('is-open'), seated = () => !!panel && here.contains(panel);
  const taping = () => panel.classList.contains('is-voice') || !$('#circle-box').hidden, draft = () => !!txt.value.trim() || app.tray().length > 0 || taping();
  function buildComposer() {
    panel = $('#composer-sheet .comp-panel'); txt = $('#txt');
    // вікно закрили — форма повертається на сторінку разом із тим, що вже написано
    let was = false; new MutationObserver(() => { const o = opened(); if (o && !was && on) tall(); if (boxed && (sheet().hidden || (was && !o))) { boxed = false; seat(); } was = o; lock(); }).observe(sheet(), { attributes: true, attributeFilter: ['hidden', 'class'] });
    popText = el('span'); const b = btn('', '', null, popText, ic('down')); b.setAttribute('aria-expanded', 'false');
    popFile = btn('', '', () => { if (popFile._d) pickDay(popFile._d); }, 'День зйомки', el('small')); popFile.hidden = true;
    popDay = el('input'); popDay.type = 'date'; popDay.setAttribute('aria-label', 'Інший день'); popDay.onchange = () => { if (popDay.value) pickDay(popDay.value > today() ? today() : popDay.value); else dates(false); };
    const m = el('div', 'w-menu', btn('', '', () => pickDay(today()), 'Сьогодні'), popFile, el('label', '', 'Інший день', popDay)); m.hidden = true; m.dataset.keep = '1';
    pop = el('div', 'w-pop only-wide', b, m); $('.comp-ph', panel).append(pop);
    b.onclick = ev => { ev.stopPropagation(); dates(m.hidden); };
    popDay.onclick = () => { try { popDay.showPicker(); } catch (e) {} };
    const l = $('#day-label'), copy = () => { pop.classList.toggle('past', !!$('#day').value && $('#day').value !== today()); popText.textContent = $('#day').value === today() || !$('#day').value ? 'Сьогодні' : $('#day').value === add(today(), -1) ? 'Учора' : long($('#day').value) + ($('#day').value.slice(0, 4) === today().slice(0, 4) ? '' : ' ' + $('#day').value.slice(0, 4)); };
    new MutationObserver(copy).observe(l, { childList: true, characterData: true, subtree: true }); copy();
    $('.comp-tools-left', panel).append(el('small', 'w-hint only-wide', 'або перетягни файли просто сюди'));
    new MutationObserver(() => { widen(false); shotDay(); }).observe($('#tray'), { childList: true });
    txt.addEventListener('focus', () => { if (seated()) widen(true); }); txt.addEventListener('input', () => { if (seated()) widen(false); });
    tall = grow(txt);
    // клацнули повз порожнє поле: воно згортається ще до того, як спрацює сама кнопка, інакше перехід до дня рахував би старі місця
    document.addEventListener('click', e => { if (seated() && !panel.contains(e.target) && !e.target.closest('#w-add')) widen(false); }, true);
    panel.addEventListener('click', e => {
      if (on && !e.target.closest('.w-pop')) dates(false); if (!seated()) return; if (e.target.closest('#bmic')) widen(false); else if (e.target.closest('#bcircle,#ccancel')) setTimeout(() => widen(false), 0);
      if (!panel.classList.contains('w-open') && !e.target.closest('button')) txt.focus();  // поле згорнуте: писати можна, хоч де б у нього клацнули
    });
    panel.addEventListener('keydown', e => { if (on && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); app.save(); } });
  }
  function dates(v) {
    const m = $('.w-menu', pop), b = pop.firstChild; if (v) { shut(); popDay.max = today(); popDay.value = $('#day').value || today(); m.classList.toggle('up', seated() && b.getBoundingClientRect().bottom + 170 > innerHeight); } m.hidden = !v; b.setAttribute('aria-expanded', String(!!v));
  }
  function pickDay(d) { app.setDay(d); app.refresh(); dates(false); txt.focus({ preventScroll: true }); }
  // висота поля за текстом: Chrome вміє сам, у Safari й Firefox рахуємо тут
  const grow = t => { if (window.CSS && CSS.supports && CSS.supports('field-sizing', 'content')) return () => {}; const f = () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }; t.addEventListener('input', () => { if (on) f(); }); return f; };
  // чи поле на сторінці розкрите: коли пишуть, є файли або йде запис. Воно вже за верхнім краєм — стрічка під ним не зсувається
  function widen(v) {
    if (!panel) return; const o = !!(v || draft() || document.activeElement === txt), f = () => panel.classList.toggle('w-open', o);
    if (o !== panel.classList.contains('w-open')) { if (seated() && (!o || here.getBoundingClientRect().bottom < HEAD)) steady(f); else f(); }
    if (o && on) tall(); else txt.style.height = '';
    if (!o) { txt.scrollTop = 0; if (seated()) theDay(); }
  }
  // день, на який піде запис: у «Дні» — відкритий, у «Хронології» — сьогодні; розпочатий там запис тримає день, який уже обрали
  function theDay() { if (mode === 'day') app.setDay(cur); else if (!draft()) app.setDay(''); app.refresh(); }
  // форма переходить туди, де зараз потрібна: у «Хронології» — під перемикач, у «Дні» — під дату, на інших екранах — назад у вікно
  function seat() {
    if (!panel) return; const want = on && atHome() && !boxed, day = mode === 'day', s = sheet();
    steady(() => {
      if (here.parentNode !== (day ? one : arch)) (day ? $('header', one) : modes).after(here);
      if (want === seated()) return; app.stopRec();
      if (want) { if (opened()) app.closeComposer(); here.append(panel); $('#send').before(pop); } else { panel.classList.remove('w-open'); s.append(panel); $('.comp-ph', panel).append(pop); }
    });
    if (want) theDay(); else app.refresh(); widen(false);
  }
  // openComposer у app.js питає, чи показати форму тут. true — пишемо в полі на сторінці; воно далеко вгорі або запис на інший день — буде вікно, щоб місце в стрічці не загубилося
  function compose(preset) {
    if (reader) reader.close(); if (viewer) leaveView(); if (boxed || !on || !atHome()) return false;
    const mine = !preset || preset === (mode === 'day' ? cur : today()), near = here.getClientRects().length > 0 && (taping() || (mine && (mode === 'day' || here.getBoundingClientRect().bottom > -innerHeight / 2)));
    if (!near) { boxed = true; seat(); return false; }
    widen(true); scrollTo({ top: 0, behavior: calm.matches ? 'instant' : 'smooth' }); txt.focus({ preventScroll: true }); return true;
  }
  function addNew() { if (view === 'chapters') K.newChapter(); else app.openComposer('note'); }  // кнопка «+»: у «Розділах» — новий розділ (2.26.0)
  function composed() { if (seated()) { theDay(); txt.blur(); widen(false); } }  // форму щойно очистили після збереження
  function refit() { if (seated()) widen(false); }  // запис голосу згорнувся: порожнє поле знову стає одним рядком (2.24.0)
  const hint = () => { const d = $('#day').value; return on && d && d !== today() ? `Що було ${long(d)}?` : ''; };
  // запис збережено: показуємо його на своєму дні
  async function saved(d, id) {
    if (!on) return; const ld = await cloud.listDates({}).catch(() => null); if (ld && (ld.dates || []).length) setDates(ld.dates);
    await readDay(d).then(() => shapes(d)); if (!on) return;
    if (inDay()) { if (d === cur) { paintOne(); lit(id, one); } else show('day', d, id); cal(); syncQuiet(); return; }
    if (!atHome()) go('arch'); if (mode !== 'feed') setMode('feed'); place(d); cal();
    // новий запис уже перед очима: стрічка лишається на місці, інакше переходимо до його дня
    const n = rows.has(d) && id && $(`[data-e="${CSS.escape(id)}"]`, rows.get(d)), y = n ? n.getBoundingClientRect().top : -1, near = y >= HEAD && y < innerHeight * .75; if (near) mark(d); else await jump(d, id, true);
    await frame(); const b = rows.get(d); if (b && id) lit(id, b, near); emptyCheck(); said(); snap(); syncQuiet();
  }
  /* день зйомки: з самого фото, а для відео — з дати файлу */
  const days_ = new WeakMap();
  function dayOf(f) {
    if (days_.has(f)) return days_.get(f);
    const p = (async () => {
      let d = ''; const C = window.CleanMedia;
      if (C && C.plan && /^image\//.test(f.type || '')) { try { const r = await C.plan({ size: f.size, read: async (a, b) => new Uint8Array(await f.slice(a, b).arrayBuffer()) }), m = /^(\d{4}):(\d{2}):(\d{2})/.exec(r.date || ''); if (m) d = `${m[1]}-${m[2]}-${m[3]}`; } catch (e) {} }
      if (!d && f.lastModified) d = iso(new Date(f.lastModified)); return d && d <= today() && d > '1990' ? d : today();
    })(); days_.set(f, p); return p;
  }
  async function shotDay() {
    const t = app.tray(); popFile._d = ''; popFile.hidden = !t.length; popFile.disabled = true; const s = $('small', popFile); s.textContent = ''; if (!t.length) return;
    const f = (t.find(x => x.kind === 'image') || t[0]).file, d = await dayOf(f); if (!app.tray().some(x => x.file === f)) return; popFile._d = d; popFile.disabled = false; s.textContent = fully(d);
  }

  /* перетягнути файли у вікно або вставити скопійоване фото */
  let deep = 0, dropBox;
  const canBring = () => on && live && !K.signedOut() && !reader && !wiz && !editing && !asking && !$('.ch-share,#cov-sheet,.cr') && document.visibilityState === 'visible';
  function buildDrop() {
    const files = e => [...((e.dataTransfer && e.dataTransfer.types) || [])].includes('Files'), hide = () => { deep = 0; if (dropBox) { dropBox.remove(); dropBox = null; } };
    addEventListener('dragenter', e => { if (!on || !files(e)) return; e.preventDefault(); deep++; if (!dropBox && canBring()) { dropBox = el('div', '', el('div', '', ic('photo'), el('b', '', 'Відпусти, щоб додати'), el('small', '', 'Фото, відео, голосові'))); dropBox.id = 'w-drop'; document.body.append(dropBox); } });
    addEventListener('dragover', e => { if (on && files(e)) e.preventDefault(); });
    addEventListener('dragleave', e => { if (on && files(e) && --deep <= 0) hide(); });
    addEventListener('drop', e => {
      if (!on || !files(e)) return; e.preventDefault(); const it = [...(e.dataTransfer.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()), l = [...e.dataTransfer.files], good = l.filter((f, i) => !(it[i] && it[i].isDirectory)); hide();
      if (good.length < l.length) app.toast('Папку додати не можна. Відкрий її й перетягни самі файли.'); bring(good);
    });
    addEventListener('paste', e => {
      if (!on || !e.clipboardData) return; const f = [...e.clipboardData.files], t = e.target, field = t && t.closest && t.closest('input,textarea');
      if (!f.length || (field && field !== txt) || (field && [...e.clipboardData.types].includes('text/plain'))) return; e.preventDefault(); bring(f);
    });
    addEventListener('beforeunload', e => { if (unsaved()) { e.preventDefault(); e.returnValue = ''; } });
  }
  // вкладку закривають, а щось іще не збережено чи не надіслано: браузер перепитає
  function unsaved() {
    if (!on || !live || !panel) return false; const s = cloud.state ? cloud.state() : {};
    return (s.status === 'ok' && s.online !== false && s.pending > 0) || !!txt.value.trim() || app.tray().length > 0 || taping() || !!(editing && editing.dirty()) || !!(wiz && wiz.dirty());
  }
  function bring(f) {
    if (!f.length || !canBring()) return; if (viewer) leaveView();
    app.addFiles(f, !opened());
  }

  /* ---------- фото на весь екран ---------- */
  let viewer = null, vList = [], vAt = 0, vBack = null, vRun = 0;
  const shotsOf = (d, list) => list.flatMap(e => visual(e).filter(isSeen).map(m => ({ k: e.id + ':' + m.id, m, e, d })));
  const vItems = () => wiz ? wiz.shots() : (mode === 'day' ? [cur] : win).flatMap(d => shotsOf(d, seen(d)));
  function open(id, mid) { const l = vItems(), i = l.findIndex(x => x.k === id + ':' + mid); if (i < 0) return; look(l, i); }
  // обкладинка відео, самого якого тут немає
  const light = (src, text) => look([{ k: '', src, text }], 0);
  function look(l, i) {
    vList = l; vAt = i;
    if (!viewer) {
      K.hush(); vBack = back(); viewer = el('div', 'only-wide', el('p', 'when'), btn('x', 'Закрити', () => leaveView(), ic('x')), btn('a l', 'Попереднє', () => step(-1), ic('prev')), el('figure', '', el('div', 'w-pic'), el('figcaption')), btn('a r', 'Наступне', () => step(1), ic('next')));
      viewer.id = 'w-viewer'; viewer.tabIndex = -1; viewer.setAttribute('role', 'dialog'); viewer.setAttribute('aria-label', 'Фото');
      viewer.onclick = e => { if (!e.target.closest('button,img,video,figcaption,.cm,a')) leaveView(); }; document.body.append(viewer); lock(); viewer.focus({ preventScroll: true });
    }
    paintView();
  }
  async function paintView() {
    const x = vList[vAt], run = ++vRun, box = $('.w-pic', viewer), c = $('figcaption', viewer);
    $$('video', box).forEach(v => v.pause()); const mine = box._old = (box._old || []).concat(box._u || []), slow = setTimeout(() => box.classList.add('w-busy'), 250); box._u = [];
    $('.when', viewer).textContent = x.d ? `${fully(x.d)}${x.e.time ? ', ' + x.e.time.slice(0, 5) : ''}` : ''; c.replaceChildren(); say(c, x.e ? words(x.e) : x.text || '');
    $('.l', viewer).hidden = !vAt; $('.r', viewer).hidden = vAt >= vList.length - 1;
    const free = () => { clearTimeout(slow); box.classList.remove('w-busy'); mine.forEach(u => URL.revokeObjectURL(u)); box._old = []; };
    if (x.m && x.m.kind === 'video') { box.replaceChildren(K.mediaEl(x.m, x.e, false)); free(); }
    else {
      const img = el('img'); img.alt = ''; const near_ = x.m && $(`${wiz ? '#w-line' : '#w-arch'} [data-e="${CSS.escape(x.e.id)}"] [data-m="${CSS.escape(x.m.id)}"] img`);
      const put = b => { const u = URL.createObjectURL(b); box._u.push(u); return u; };
      if (x.src) img.src = x.src; else if (near_ && near_.naturalWidth) img.src = near_.src; else { const b = await later(() => run === vRun ? picture(x.m) : null).catch(() => null); if (run !== vRun || !viewer) return clearTimeout(slow); if (b) img.src = put(b); }
      // попереднє фото лишається, доки нове не готове: між ними немає порожнього екрана
      if (img.src) await img.decode().catch(() => {}); if (run !== vRun || !viewer) return clearTimeout(slow);
      box.replaceChildren(img); free();
      // спершу видно показову копію, а оригінал тихо стає на її місце. Коли фото гортають швидко, оригінали не качаємо
      if (x.m) setTimeout(async () => {
        if (run !== vRun || !viewer) return; const m = x.m, o = { noCache: true };
        const b = m.blob && !m.small ? null : m.full ? cloud.getMedia(m.full, o) : m.transit ? K.transitMedia(m, x.e, p => p.full || p.view, o) : null; if (!b) return;
        const f = await b.catch(() => null); if (!f || run !== vRun || !viewer) return; const u = put(f), s = await measure(u); if (s && s.w && run === vRun) img.src = u;
      }, 350);
    }
    [1, -1].forEach(k => { const n = vList[vAt + k]; if (n && n.m && n.m.kind === 'image') picture(n.m).catch(() => {}); });
    if (!wiz && mode === 'feed' && x.d && vAt > vList.length - 4) more(1).then(() => { if (!viewer || run !== vRun) return; const l = vItems(), i = l.findIndex(y => y.k === x.k); if (i >= 0) { vList = l; vAt = i; $('.r', viewer).hidden = vAt >= vList.length - 1; } });
  }
  const step = n => { if (vList[vAt + n]) { vAt += n; paintView(); } };
  function leaveView() {
    const x = vList[vAt]; vRun++; const p_ = $('.w-pic', viewer); (p_._u || []).concat(p_._old || []).forEach(u => URL.revokeObjectURL(u)); $$('video', viewer).forEach(v => v.pause()); viewer.remove(); viewer = null; lock();
    const b = x && x.d && $(`${wiz ? '#w-line' : mode === 'day' ? '#w-one' : '#w-feed'} [data-e="${CSS.escape(x.e.id)}"] [data-m="${CSS.escape(x.m.id)}"]`), r = b && b.getBoundingClientRect();
    if (r) { const t = b.closest('.w-tr'); if (t) t.scrollTo({ left: [...t.children].indexOf(b) * (t.clientWidth + 2), behavior: 'instant' }); if (r.bottom < 60 || r.top > innerHeight - 60) { hold = Date.now() + 200; b.scrollIntoView({ block: 'center', behavior: 'instant' }); if (!wiz) { mark(x.d); setTimeout(edges, 240); } } }
    if (vBack) vBack();
  }

  /* ---------- розділи: скляні картки (2.20.0, cards.js) ---------- */
  // розмір назви: одна-дві короткі назви — великим, довга — меншим, щоб умістилася в чотири рядки. У сотих ширини картки
  const pen = document.createElement('canvas').getContext('2d');
  function zoom(title) {
    const ws = title.split(/\s+/);
    for (let z = 112; z > 52; z -= 4) { pen.font = `700 ${z}px "Segoe UI","SF Pro Display",system-ui,sans-serif`; let n = 1, l = 0, ok = true; const sp = pen.measureText(' ').width * .9; for (const w of ws) { const k = pen.measureText(w).width * .955; if (k > 1060) { ok = false; break; } if (l && l + sp + k > 1060) { n++; l = k; } else l += (l ? sp : 0) + k; } if (ok && n <= (z > 88 ? 2 : z > 68 ? 3 : 4)) return z / 12; }
    return 4.4;
  }
  // o: {link, full} — чи відкрите посилання; рядок про повну версію, яку збирає програма на комп’ютері
  function card(ch, o) {
    const own = ch.source !== 'cloud', n = ch.count || (ch.days || []).reduce((s, d) => s + (d.entries || []).length, 0);
    const wait_ = own && ch.syncState === 'quota_full' ? 'У Google Drive немає місця: розділ лише в цьому браузері' : own && ch.syncState && ch.syncState !== 'synced' ? 'Ще не в Google Drive' : '';
    const p = el('p', o.link && !wait_ ? 'open' : '', wait_ || (o.link ? 'Посилання відкрите' : notesOf(n)));
    const face = K.chFace(ch, 'wide', box => read(ch, box)); face.style.setProperty('--z', zoom(ch.title || 'Розділ').toFixed(2));
    const art = el('article', 'w-chap', face, el('div', 'w-under', p, btn('w-link', '', () => K.shareSheet(ch), 'Поділитися'), own && dots('Дії з розділом', () => [['Змінити', () => wizard(ch)], ['Видалити', () => K.askDeleteChapter(ch, () => art.remove()), 'w-bad']])), o.full);
    art.dataset.c = ch.id; return art;
  }

  /* сторінка розділу живе у власному вікні всередині (chapter-view.html) — та сама, що на телефоні й за посиланням */
  const FRAME = 'html{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--t2) 45%,transparent) transparent}html.tel{scrollbar-width:none}'
    + '.edit .hero.img{cursor:grab;touch-action:none}.edit .hero.img.drag{cursor:grabbing}.edit .hero.img::after{content:"Потягни фото, щоб вибрати, що видно";position:absolute;top:20px;left:50%;transform:translateX(-50%);padding:8px 16px;border-radius:999px;background:rgba(0,0,0,.42);color:rgba(255,255,255,.92);font:500 14px/1.3 var(--sans);white-space:nowrap;pointer-events:none;transition:opacity .2s}.edit .hero.img.drag::after{opacity:0}'
    + '.edit .dtt,.edit .dtx{cursor:text}.nm{margin-left:auto;padding:8px 15px;border:0;border-radius:999px;background:var(--s2);color:var(--t);font:500 14px/1.3 var(--sans);cursor:pointer;opacity:0;transition:opacity .15s}.day:hover .nm,.nm:focus-visible{opacity:1}@media(hover:none){.nm{opacity:1}}'
    + '.nothing{padding:26vh 24px;text-align:center;color:var(--t2)}.noname h1{opacity:.45}';
  // форму фото, які ще без розмірів, беремо з того, що вже бачили: місце під ними стоїть одразу
  const dress = ch => Object.assign({}, ch, { days: (ch.days || []).map(d => Object.assign({}, d, { entries: (d.entries || []).map(e => Object.assign({}, e, { media: (e.media || []).map(m => m.w > 0 || !sizes.has(m.id) ? m : Object.assign({}, m, sizes.get(m.id))) })) })) });
  // o: {edit, min, focus(fx, fy, z) — на обкладинці видно іншу частину фото, home() — слово Rozdily в кінці розділу, day(d), first — обкладинка, яку вже видно на картці, after() — коли картка виросла: важку сторінку вставляємо тоді}
  function page(o) {
    const fr = el('iframe'), cover_ = el('div', 'w-wait', el('span', 'spinner')), box = el('div', 'w-stage', fr, cover_), urls = new Map(), LINE = 90;
    let w = 'pc', run = 0, heard = [], shown_ = false, place = null, inW = 0, own = -1, last = null;
    fr.title = 'Розділ'; const W_ = () => fr.contentWindow, DOC = () => fr.contentDocument;
    const mark__ = () => {
      const win_ = W_(); if (!shown_ || win_.innerWidth !== inW || Math.abs(win_.scrollY - own) < 1) return; place = null; own = -1; if (win_.scrollY < 40) return;
      const e = $$('.hero,.intro,.month,main>.day>*', DOC()).find(x => x.getBoundingClientRect().bottom > LINE); if (!e) return;
      const r = e.getBoundingClientRect(); place = { e, day: (e.closest('.day') || {}).id, k: Math.max(0, LINE - r.top) / (r.height || 1), gap: Math.max(0, r.top - LINE) };
    };
    const hold_ = e => { const r = e.getBoundingClientRect(); W_().scrollBy({ top: r.top + place.k * r.height - place.gap - LINE, behavior: 'instant' }); own = W_().scrollY; };
    const ready = new Promise((res, rej) => {
      fr.addEventListener('load', () => {
        const win_ = W_(), d = DOC(); if (!d || typeof win_.chapterInit !== 'function') { rej(new Error('view')); return; }
        const s = d.createElement('style'); s.textContent = FRAME; d.head.append(s); d.documentElement.classList.toggle('edit', !!o.edit); inW = win_.innerWidth;
        win_.addEventListener('scroll', mark__, { passive: true });
        win_.addEventListener('resize', () => { if (win_.innerWidth === inW) return; if (place && place.e.isConnected) hold_(place.e); inW = win_.innerWidth; mark__(); });
        win_.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (inner(false)) return; e.preventDefault(); escape_(); }, true);
        ['dragover', 'drop'].forEach(n => win_.addEventListener(n, e => e.preventDefault()));
        if (o.day) win_.addEventListener('click', e => { const x = e.target.closest && e.target.closest('.nm,.dtt,.dtx'), day = x && x.closest('.day'); if (day) o.day(day.id.slice(2)); });
        res();
      }, { once: true });
    });
    ready.catch(() => {}); fr.src = `chapter-view.html?v=${K.CH_V}`;
    // чи відкрите щось поверх самої сторінки: фото на весь екран або зміст. go — закрити його
    const inner = go => { try { const p = W_().chapterPage; if (!p || !p.busy()) return false; if (go) p.shut(); return true; } catch (_) { return false; } };
    function fit() {
      const tel = w === 'phone', W0 = box.clientWidth, H0 = box.clientHeight; box.classList.toggle('tel', tel);
      const k = !tel && o.min && W0 && W0 < o.min ? W0 / o.min : 0;
      fr.style.width = k ? o.min + 'px' : ''; fr.style.height = k ? H0 / k + 'px' : ''; fr.style.transform = k ? `scale(${k})` : '';
      const d = DOC(); if (d && d.documentElement) d.documentElement.classList.toggle('tel', tel);
    }
    const ro = window.ResizeObserver ? new ResizeObserver(fit) : null; if (ro) ro.observe(box);
    const said_ = (a, d) => String((a || {})[d] || '').trim();
    // змінилися лише слова: сторінка не перемальовується
    function names(ch) {
      const d = DOC(); if (!shown_ || !d) return; const q = s => d.querySelector(s), t = String(ch.title || '').trim(), h1 = q('.hero h1'), sub = String(ch.subtitle || '').trim(), intro = String(ch.intro || '').trim();
      d.body.classList.toggle('noname', !t); if (h1) h1.textContent = t || 'Назва розділу'; const b = q('#bar b'); if (b) b.textContent = t || 'Назва розділу';
      let x = q('.hero .sub'); if (sub && !x && h1) { x = d.createElement('p'); x.className = 'sub'; h1.after(x); } if (x) { if (sub) x.textContent = sub; else x.remove(); }
      x = q('section.intro'); if (intro && !x && q('main')) { x = d.createElement('section'); x.className = 'intro'; q('main').before(x); } if (x) { if (intro) x.textContent = intro; else x.remove(); }
      for (const s of d.querySelectorAll('main>.day')) {
        const k = s.id.slice(2), a = said_(ch.dayTitles, k), c = said_(ch.dayTexts, k), h = s.querySelector('.dh'), nm = h.querySelector('.nm'); let i = h.querySelector('.dtt'), j = s.querySelector(':scope>.dtx');
        if (a && !i) { i = d.createElement('h2'); i.className = 'dtt'; h.append(i); } if (i) { if (a) i.textContent = a; else i.remove(); }
        if (c && !j) { j = d.createElement('div'); j.className = 'dtx'; h.after(j); } if (j) { if (c) j.textContent = c; else j.remove(); }
        if (nm) nm.textContent = a || c ? 'Змінити заголовок' : 'Додати заголовок';
        const l = d.querySelector(`#toc a[href="#${s.id}"] span`); if (l) l.textContent = a || WEEK[at(k).getDay()];
      }
      if (W_().chapterPage) W_().chapterPage.fit();  // довга назва стає дрібнішою, як і на готовій сторінці
    }
    // обкладинку можна посунути мишею просто в перегляді; наближає її повзунок ліворуч або щипок на тачпаді
    const zone = (h, x, y, z) => { h.style.backgroundPosition = `${x}% ${y}%`; h.style.setProperty('--fx', x + '%'); h.style.setProperty('--fy', y + '%'); h.style.setProperty('--z', z); };
    const zoneOf = h => [...h.style.backgroundPosition.split(' ').map(parseFloat), parseFloat(h.style.getPropertyValue('--z')) || 1];
    function near_(z) { const d = DOC(), h = d && d.querySelector('.hero.img'); if (h) { const [x, y] = zoneOf(h); zone(h, x, y, z); } }
    function drag() {
      const h = DOC().querySelector('.hero.img'); if (!h) return; let s = null, nat = null;
      const size_ = () => { const u = /url\(["']?(.+?)["']?\)/.exec(h.style.backgroundImage); if (u && !nat) measure(u[1]).then(x => { nat = x; }); };
      h.onpointerenter = size_;
      h.onpointerdown = e => { if (e.button || e.target.closest('a')) return; size_(); const [fx, fy, z] = zoneOf(h); s = { x: e.clientX, y: e.clientY, fx, fy, z }; h.setPointerCapture(e.pointerId); h.classList.add('drag'); e.preventDefault(); };
      h.onpointermove = e => {
        if (!s || !nat) return; const a = h.clientWidth, b = h.clientHeight, k = Math.max(a / nat.w, b / nat.h) * s.z, mx = nat.w * k - a, my = nat.h * k - b, f = (v, d, m) => m > 1 ? clamp(v - d / m * 100, 0, 100) : v;
        zone(h, f(s.fx, e.clientX - s.x, mx).toFixed(2), f(s.fy, e.clientY - s.y, my).toFixed(2), s.z);
      };
      h.onpointerup = h.onpointercancel = () => { if (!s) return; s = null; h.classList.remove('drag'); if (o.focus) o.focus(...zoneOf(h)); };
      h.onwheel = e => { if (!e.ctrlKey) return; e.preventDefault(); const [x, y, z] = zoneOf(h), n = clamp(z * Math.exp(-e.deltaY * .012), 1, 4); zone(h, x, y, Math.round(n * 100) / 100); if (o.focus) o.focus(...zoneOf(h)); };
    }
    function goTo(to) {
      const d = DOC(), win_ = W_(), s = to === 'top' ? d.body : to && d.getElementById('d-' + to); if (!s) return; const far = Math.abs(s.getBoundingClientRect().top) > win_.innerHeight * 3;
      if (to === 'top') win_.scrollTo({ top: 0, behavior: win_.scrollY > win_.innerHeight * 3 || calm.matches ? 'instant' : 'smooth' }); else s.scrollIntoView({ block: 'start', behavior: far || calm.matches ? 'instant' : 'smooth' });
      if (far && !calm.matches) d.body.animate([{ opacity: 0 }, { opacity: 1 }], 260);
    }
    let told; const drawn = new Promise(r => { told = r; });
    async function draw(ch, to) {
      const n = ++run; last = [ch, to];
      try {
        const R = K.chViewMedia({ lazy: true }), whole = o.edit ? ch : await K.chWhole(ch), pg = await K.chapterBodyHtml(dress(whole), R); await ready; if (o.after && !shown_) await o.after(); if (n !== run || !fr.isConnected) return;
        const win_ = W_(), d = DOC(), keep = shown_ && !to ? place : null, y = shown_ ? win_.scrollY : 0;
        heard.forEach(a => win_.removeEventListener(...a)); heard = [];
        d.documentElement.dataset.theme = pg.theme; d.title = pg.title; fr.className = pg.theme; d.body.innerHTML = pg.body;
        if (!(whole.days || []).length) d.querySelector('main').innerHTML = `<p class="nothing">${o.edit ? 'У цьому періоді немає обраних записів.' : 'У розділі немає записів.'}</p>`;
        if (o.edit) d.querySelectorAll('main>.day>.dh').forEach(h => { const b = d.createElement('button'); b.type = 'button'; b.className = 'nm'; const t = h.querySelector('.dtt'); if (t) t.before(b); else h.append(b); });
        const first = o.first && !shown_ ? K.heroFirst(win_, d, o.first) : null;
        K.chViewLoader(win_, d, R.items, o.edit ? urls : null); win_.chapterHost = { big: K.chBig(win_, R.items), home: o.home || (() => {}) }; win_.chapterDoc = K.docs.chapter(fr, R.items);
        const real = win_.addEventListener; win_.addEventListener = (...a) => { heard.push(a); return real.apply(win_, a); };
        try { win_.chapterInit(); } finally { delete win_.addEventListener; }
        window.CSLinks.dress(d, new Set(K.chUrls(whole, true)));
        shown_ = true; if (o.edit) { names(Object.assign({}, ch, { intro: K.chNormStyle(ch).intro })); drag(); } fit();
        const e = keep && keep.day && d.getElementById(keep.day); own = -1;
        win_.scrollTo({ top: e ? win_.scrollY + e.getBoundingClientRect().top - LINE : y, behavior: 'instant' }); mark__(); if (to) goTo(to); await first; cover_.hidden = true; told();
      } catch (x) { told(); if (n !== run) return; cover_.hidden = false; cover_.replaceChildren(el('p', '', 'Не вдалося відкрити розділ. Перевір інтернет і спробуй ще раз.'), btn('w-chip', '', () => { cover_.replaceChildren(el('span', 'spinner')); draw(...last); }, 'Спробувати ще раз')); }
    }
    const seg = el('div', 'w-seg', [['pc', 'Комп’ютер'], ['phone', 'Телефон']].map(([k, t]) => { const b = btn(k === 'pc' ? 'on' : '', '', () => { w = k; [...seg.children].forEach(x => x.classList.toggle('on', x === b)); fit(); }, t); return b; })); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Як показати розділ');
    return { box, seg, draw, drawn, names, goTo, fit, inner, near: near_, phone: () => w === 'phone', top: () => { try { return W_().scrollY || 0; } catch (_) { return 0; } }, theme(t) { const d = DOC(); if (shown_ && d) { d.documentElement.dataset.theme = t; fr.className = t; } }, end() { run++; if (ro) ro.disconnect(); } };
  }

  /* готовий розділ */
  let reader = null, gutter_ = -1;
  // смуга прокрутки сторінки розділу: на її ширину сторінка вужча за вікно
  const gutter = () => { if (gutter_ < 0) { const n = el('div', 'w-gutter'); document.body.append(n); gutter_ = n.offsetWidth - n.clientWidth; n.remove(); } return gutter_; };
  // from — картка на полиці, з якої відкривають; start — картка, яку щойно зібрали на очах (making.js)
  function read(ch, from, start) {
    if (reader) reader.close(true); K.hush(); shut(); const ret = back(), go = start || window.CSCards.fromCard(from), own = ch.source !== 'cloud';
    let film = null, gone = false;
    const pg = page({ first: go && go.shot && go.shot.blob, after: () => film.grown, home: () => reader && reader.close() });
    const head = el('header', '', el('b', '', ch.title || 'Розділ'), pg.seg, el('div', 'w-acts', btn('w-chip', '', () => K.shareSheet(ch), 'Поділитися'), own && btn('w-chip', '', () => { reader.close(true); wizard(ch); }, 'Змінити'), btn('w-white', '', () => reader.close(), 'Закрити')));
    const box = el('div', 'only-wide', head, pg.box); box.id = 'w-read'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Розділ');
    // now — без повернення в картку: одразу відкривається щось інше
    reader = { esc() { if (!pg.inner(true)) reader.close(); }, async close(now) { if (gone) return; gone = true; reader = null; if (!now) await film.close(pg.phone() ? null : K.chBox(ch.id, true)); pg.end(); box.remove(); $$('.gc-back').forEach(x => x.remove()); lock(); ret(); } };
    document.body.append(box); lock(); pg.fit();
    film = K.chOpen(ch, { host: box, bar: head, view: pg.box, start: go, gutter: gutter(), ready: () => pg.drawn, top: () => pg.top() });
    pg.draw(ch); $('.w-white', box).focus({ preventScroll: true }); return film.grown;
  }

  /* ---------- новий розділ: ліворуч налаштування, праворуч хронологія розділу або його готовий вигляд ----------
     Хронологія розділу (2.26.0) — усе за обрані дні тими самими картками, що в архіві, від першого дня до останнього. Тут дають дню заголовок
     і кілька слів, правлять тексти, а зайвий запис чи день прибирають цілком: підпис від свого фото чи відео не відділяється. На місці
     прибраного лишається тонка картка, з якої його можна повернути */
  let wiz = null;
  const periods = () => { const t = today(), y = +t.slice(0, 4), m = +t.slice(5, 7); return [['7 днів', add(t, -6), t], ['30 днів', add(t, -29), t], ['Цей місяць', t.slice(0, 8) + '01', t], ['Минулий місяць', iso(new Date(y, m - 2, 1, 12)), iso(new Date(y, m - 1, 0, 12))], ['Цей рік', y + '-01-01', t]]; };
  function wizard(existing) {
    if (wiz) wiz.close(true); if (reader) reader.close(); K.hush(); shut();
    const dr = K.draftOf(existing), S = dr.state, ret = back(), thumbs = new Map(); if (!existing) { S.start = add(today(), -29); S.end = today(); }
    let every = false, timer = 0, timerTo, busy_ = 0, saving = false, dead = false, loaded = false;
    const pg = page({ edit: true, min: 1280, focus(x, y, z) { S.coverFocus = { x, y, z }; nearer(); }, day(d) { turn('line'); reach(d, true); } });
    const id = (n, i) => { n.id = i; return n; }, field = (n, label, ph) => { n.setAttribute('aria-label', label); if (ph) n.placeholder = ph; n.autocomplete = 'off'; return n; };
    const date = (label, v) => { const i = el('input'); i.type = 'date'; i.max = today(); i.value = v; return el('label', 'w-fl', el('small', '', label), i); };
    const from = date('З дати', S.start), till = date('По дату', S.end), pills = id(el('div', 'w-pills'), 'w-pills');
    const title = field(el('input'), 'Назва', 'Наприклад, Літо 2026'), sub = field(el('input'), 'Підзаголовок', 'Підзаголовок (необов’язково)'), intro = field(el('textarea'), 'Вступ від автора', 'Кілька слів перед початком (необов’язково)');
    title.type = sub.type = 'text'; intro.rows = 2; title.value = S.title; sub.value = S.subtitle; intro.value = S.style.intro; grow(intro);
    const moreC = btn('', '', () => { every = !every; coversOf(); }), covers_ = id(el('div'), 'w-covers'), zoom_ = el('input'), zoomBox = el('label', 'w-zoom', el('span', '', 'Наближення'), zoom_), covBox = el('section', '', el('h2', '', 'Обкладинка', moreC), covers_, zoomBox);
    zoom_.type = 'range'; zoom_.min = 100; zoom_.max = 400; zoom_.step = 1;
    const nearer = () => { const z = S.coverFocus.z || 1; zoom_.value = Math.round(z * 100); zoom_.style.setProperty('--p', ((z - 1) / 3 * 100).toFixed(1) + '%'); };
    zoom_.oninput = () => { const z = zoom_.value / 100; S.coverFocus = Object.assign({}, S.coverFocus, { z }); pg.near(z); nearer(); }; zoom_.onpointerdown = () => turn('look', 'top');
    const themes = id(el('div'), 'w-themes'), pcNote = el('p', 'w-tip'); pcNote.hidden = true;
    const panel_ = el('div', 'w-panel',
      el('section', '', el('h2', '', 'Період'), pills, el('div', 'w-two', from, till), pcNote),
      el('section', '', el('h2', '', 'Назва'), el('label', 'w-fl', title), el('label', 'w-fl', sub), el('label', 'w-fl', intro)), covBox,
      el('section', '', el('h2', '', 'Тема'), themes));
    const ok = btn('w-white', '', () => save_(), existing ? 'Зберегти зміни' : 'Створити розділ');
    // що праворуч: «Хронологія» — з чого складається розділ, «Вигляд» — яким він буде
    let tab = 'line', stale = true;
    const num = el('b'), end = el('i'), line = id(el('div', '', el('header', 'w-lh', num, el('p', '', 'Дай дню заголовок, а зайве прибери через «⋯».')), end), 'w-line'); line.tabIndex = -1;
    const tabs = el('div', 'w-seg', [['line', 'Хронологія'], ['look', 'Вигляд']].map(([k, t]) => { const b = btn('', '', () => { if (tab !== k) turn(k); }, t); b.dataset.tab = k; return b; })); tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', 'Що показати');
    const box = el('div', 'only-wide', el('header', '', el('b', '', existing ? 'Змінити розділ' : 'Новий розділ'), el('div', 'w-mid', tabs, pg.seg), el('div', 'w-acts', btn('w-chip', '', () => wiz.esc(), 'Закрити'), ok)), panel_, line, pg.box);
    box.id = 'w-wiz'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', existing ? 'Змінити розділ' : 'Новий розділ');
    function turn(t, to) {
      const was = tab; tab = t; [...tabs.children].forEach(b => { const x = b.dataset.tab === t; b.classList.toggle('on', x); b.setAttribute('aria-pressed', String(x)); });
      [[line, 'line'], [pg.box, 'look']].forEach(([n, k]) => { n.classList.toggle('w-hid', k !== t); n.inert = k !== t; }); pg.seg.hidden = t !== 'look'; shut();
      if (t === 'look') { if (was !== t) { K.hush(); to = to || spotDay(); } if (stale) soon(to, 0); else if (to) pg.goTo(to); }
      if (was !== t && !calm.matches) (t === 'line' ? line : pg.box).animate([{ opacity: 0 }, { opacity: 1 }], 220);
    }

    let fixed = 0;  // скільки разів правили самі записи: у готовий розділ ці зміни підуть лише після «Зберегти зміни»
    const print = () => JSON.stringify([S.title.trim(), S.subtitle.trim(), S.style, S.start, S.end, Object.entries(S.dayTitles).filter(x => x[1].trim()), Object.entries(S.dayTexts).filter(x => x[1].trim()), [...S.tubes].sort(), S.style.cover === 'minimal' ? 0 : [S.coverPath, S.coverFocus], ...[S.excludedEntries, S.excludedMedia, S.excludedText].map(x => [...x].sort()), existing ? fixed : 0]);
    let clean = '';
    wiz = {
      close() { dead = true; unmake(); clearTimeout(timer); K.hush(); wipe(); near_.disconnect(); next_.disconnect(); if (wide_) wide_.disconnect(); pg.end(); thumbs.forEach(p => p.then(u => u && URL.revokeObjectURL(u))); box.remove(); wiz = null; lock(); ret(); },
      dirty: () => loaded && !saving && print() !== clean,
      async esc() { if (saving || pg.inner(true)) return; if (loaded && print() !== clean && !(await ask('Закрити без збереження? Зміни в розділі пропадуть.', 'Закрити', 'Лишитися'))) return; if (wiz && !dead) wiz.close(); },
      shots: () => dr.filtered().days.flatMap(d => shotsOf(d.date, d.entries))
    };
    // змінили кілька речей поспіль — сторінку складаємо один раз, і лише тоді, коли її видно
    function soon(to, ms) { stale = true; if (to) timerTo = to; clearTimeout(timer); if (tab === 'look') timer = setTimeout(async () => { const t = timerTo; timerTo = null; stale = false; await pg.draw(look_(), t); pg.near(S.coverFocus.z || 1); }, ms == null ? 130 : ms); }
    const look_ = () => Object.assign(dr.preview(), { title: S.title.trim() });
    const spoken = () => pg.names({ title: S.title, subtitle: S.subtitle, intro: S.style.intro, dayTitles: S.dayTitles, dayTexts: S.dayTexts });
    const thumb = (m, key) => { if (!thumbs.has(key)) thumbs.set(key, later(() => dead ? null : picture(m, true)).then(b => b ? URL.createObjectURL(b) : '').catch(() => '')); return thumbs.get(key); };
    const dressTile = (b, m) => thumb(m, m.id || m.view || m.name).then(u => { if (u) b.style.backgroundImage = `url("${u}")`; });

    function chrome() {
      pills.replaceChildren(...periods().map(([t, a, b]) => btn(a === S.start && b === S.end ? 'on' : '', '', () => range(a, b), t)));
      $('input', from).value = S.start; $('input', till).value = S.end;
      themes.replaceChildren(...Object.entries(K.CH_THEMES).map(([k, x]) => btn(k + (S.style.theme === k ? ' on' : ''), '', () => { S.style.theme = k; pg.theme(k); chrome(); turn('look'); }, el('b', '', x.label))));
    }
    function coversOf() {
      dr.keepCover(); const p = dr.photos(), pic = S.style.cover !== 'minimal'; covBox.hidden = !p.length; if (covBox.hidden) return; zoomBox.hidden = !pic; nearer();
      moreC.hidden = p.length <= 10; moreC.textContent = every ? 'Згорнути' : `Усі ${p.length}`;
      covers_.replaceChildren(...p.slice(0, every ? 400 : 10).map((x, i) => { const b = btn('w-th' + (pic && x.path === S.coverPath ? ' on' : ''), 'Фото ' + (i + 1), () => { if (!(pic && x.path === S.coverPath)) { dr.setCover(x.path); coversOf(); stale = true; } turn('look', 'top'); }); b.removeAttribute('title'); dressTile(b, x.m); return b; }));
    }
    function tally() {
      const f = dr.filtered(), v = K.hasPc() && !K.pcDrive() ? K.chPcOnlyVideos(f.days) : 0; num.textContent = loaded ? f.count ? `${daysOf(f.days.length)}, ${notesOf(f.count)}` : S.daysData.length ? 'У розділі поки порожньо' : 'У цьому періоді немає записів' : '';
      ok.disabled = saving || !loaded || !f.count; line.classList.toggle('w-empty', loaded && !S.daysData.length); pcNote.hidden = !v; if (v) pcNote.textContent = K.chOrigText(v) + ' Повну версію збере програма Rozdily на комп’ютері з архівом.';
    }
    function changed() { tally(); coversOf(); soon(); }

    /* хронологія розділу */
    const near_ = watcher(line), blocks_ = new Map();  // день → { b, a, d }: блок, поле заголовка, сам день
    const next_ = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) onward(); }, { root: line, rootMargin: '1400px 0px' });
    const wide_ = window.ResizeObserver ? new ResizeObserver(() => { const l = $$('.w-stuff', line).filter(s => s.clientWidth && s.clientWidth !== s._W); if (l.length) lay(l); }) : null; if (wide_) wide_.observe(line);
    const left = d => d.entries.filter((e, i) => dr.kept(d, e, i)).length, hour = e => e.time ? ', ' + e.time.slice(0, 5) : '';
    // тонка картка на місці прибраного
    const stub = (k, text, word, fn) => ({ k: k + '|out', make: () => { const n = el('article', 'w-e w-off', el('span', '', text), btn('', '', fn, word)); n.dataset.e = k; return n; } });
    function dayBlock(d, mon) {
      const t = at(d.date), w = long(d.date), a = field(el('textarea'), 'Заголовок дня, ' + w, 'Заголовок дня'), b = field(el('textarea'), 'Підзаголовок дня, ' + w, 'Кілька слів про день'), stuff = el('div', 'w-stuff'); a.className = 'w-dt'; b.className = 'w-dx';
      a.rows = b.rows = 1; a.value = S.dayTitles[d.date] || ''; b.value = S.dayTexts[d.date] || ''; const fits = [grow(a), grow(b)];
      const films = el('div', 'w-films'), filmed = () => K.dayFilms(films, b.value, dr, () => soon()); let late = 0; filmed();
      a.addEventListener('input', () => { S.dayTitles[d.date] = a.value.replace(/\s*\n\s*/g, ' '); spoken(); }); b.addEventListener('input', () => { S.dayTexts[d.date] = b.value; spoken(); clearTimeout(late); late = setTimeout(filmed, 350); });
      a.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); b.focus(); } };  // заголовок — один рядок, хай і довгий
      const day = el('section', 'w-day', el('header', 'w-date', el('b', '', String(t.getDate())), el('span', '', MON[t.getMonth()]), el('small', '', WEEK[t.getDay()]), dots('Дії з днем', () => [['Прибрати день', () => move(() => dr.takeDay(d, false))]])), el('div', '', a, b, films, stuff));
      const n = el('div', 'w-b', mon && el('h2', 'w-mon', mon), day); n.dataset.d = d.date;
      const find = ek => d.entries.findIndex((x, i) => K.entryKey(d.date, x, i) === ek);
      const list = () => {
        const on_ = left(d) > 0, own = d.entries.length > 0 && d.entries.every(e => e.private); day.classList.toggle('w-out', !on_);
        if (!on_) return [stub('d' + d.date, own ? 'Тут лише приватні записи' : 'Цього дня в розділі не буде', own ? 'Додати' : 'Повернути', () => move(() => dr.takeDay(d, true)))];
        return d.entries.map((e, i) => {
          const ek = K.entryKey(d.date, e, i), k = dr.kept(d, e, i), set = v => { const j = find(ek); if (j >= 0) dr.take(d, d.entries[j], j, v); };
          if (!k) return stub(ek, (e.private ? 'Приватний запис' : 'Прибрано: ' + K.kindOf(e)) + hour(e), e.private ? 'Додати' : 'Повернути', () => move(() => set(true), ek));
          const out = () => move(() => { if (left(d) < 2) dr.takeDay(d, false); else set(false); }, ek), part = dr.partial(d, e, i), [g] = groups([k]);
          const menu = () => dots('Дії з записом', () => [!d.kept && ['Змінити', () => edit(e.id, { e, out, after: async () => { fixed++; await dr.renew(d); await Promise.all(d.entries.flatMap(visual).map(shape)); if (!dead) { move(); } } })], K.filmItem(k), part && ['Повернути прибране', () => move(() => { const j = find(ek); if (j >= 0) dr.whole(d, d.entries[j], j); })], ['Прибрати з розділу', out]].filter(Boolean));
          return { k: ek + g.k + (part ? '|part' : ''), make: () => { env = { eyes: near_, acts: menu }; try { const c = g.make(); c.dataset.e = e.id; c._ek = ek; return K.tubeLooks(c, dr, () => soon(), x => reflow(x)); } finally { env = null; } } };
        });
      };
      const paint = () => { fill(stuff, list()); };
      // картки плавно переїжджають на нові місця, а замість прибраної проступає тонка
      function move(fn, ek) {
        const key = c => c._ek || c.dataset.e, was = new Map([...stuff.children].map(c => [key(c), { c, r: c.getBoundingClientRect() }])), h0 = stuff.offsetHeight, inside = stuff.contains(document.activeElement) || day.contains(document.activeElement);
        if (fn) fn(); paint(); lay([stuff]); fits.forEach(f => f()); changed(); const o = { duration: 320, easing: 'cubic-bezier(.3,.7,.2,1)' };
        if (ek && inside) { const f = [...stuff.children].find(c => key(c) === ek), x = f && $(f.matches('.w-off') ? 'button' : '.w-more>button', f); if (x) x.focus({ preventScroll: true }); }
        if (calm.matches || !stuff.animate) return; const h1 = stuff.offsetHeight; if (h0 !== h1) stuff.animate([{ height: h0 + 'px' }, { height: h1 + 'px' }], o);
        [...stuff.children].forEach(c => { const p = was.get(key(c)), r = c.getBoundingClientRect(), x = p ? p.r.left - r.left : 0, y = p ? p.r.top - r.top : 0, same = p && p.c === c; if (!same || Math.abs(x) + Math.abs(y) > 1) c.animate([{ transform: `translate(${x}px,${y}px)`, opacity: same ? 1 : 0 }, { transform: 'none', opacity: 1 }], o); });
      }
      blocks_.set(d.date, { b: n, a, d }); paint(); n._fit = () => fits.forEach(f => f()); return n;
    }
    let at_ = 0, mon_ = '', drawing = null, turn_ = 0;
    function wipe(...kids) { turn_++; blocks_.clear(); near_.disconnect(); next_.disconnect(); [...$$('.w-e', line)].forEach(drop); [...line.children].forEach(c => { if (c !== end && !c.matches('.w-lh')) c.remove(); }); end.before(...kids); at_ = 0; mon_ = ''; drawing = null; line.scrollTop = 0; }
    // дні з’являються потроху, поки до них гортають: розділ може бути й за цілий рік
    const onward = () => { if (drawing) return drawing; const p = onward_().finally(() => { if (drawing === p) drawing = null; }); return drawing = p; };
    async function onward_() {
      const run = turn_, l = S.daysData, list = [], many_ = new Set(l.map(d => d.date.slice(0, 7))).size > 1; for (let n = 0; at_ < l.length && n < 26; at_++) { list.push(l[at_]); n += l[at_].entries.length + 1; } if (!list.length) return;
      await Promise.race([pool(list.flatMap(d => d.entries).flatMap(visual), 6, shape), wait(600)]); if (run !== turn_ || dead) return;
      const blocks = list.map(d => { const k = d.date.slice(0, 7), m = many_ && k !== mon_ ? MONTH[+k.slice(5) - 1] + (k.slice(0, 4) === today().slice(0, 4) ? '' : ' ' + k.slice(0, 4)) : ''; mon_ = k; return dayBlock(d, m); });
      end.before(...blocks); blocks.forEach(b => b._fit()); settle(blocks); next_.unobserve(end); if (at_ < l.length) next_.observe(end);
    }
    // день, до якого догортали: з нього й починається «Вигляд»
    const spotDay = () => { if (line.scrollTop < 60) return 'top'; const y = line.getBoundingClientRect().top + line.clientHeight * .35, l = [...blocks_.values()].filter(x => x.b.getBoundingClientRect().top < y); return l.length ? l[l.length - 1].d.date : 'top'; };
    async function reach(d, type) {
      const run = turn_; while (!blocks_.has(d) && at_ < S.daysData.length && run === turn_ && !dead) await onward(); const x = blocks_.get(d); if (!x || dead) return;
      x.b.scrollIntoView({ block: 'start', behavior: 'instant' }); line.scrollBy({ top: -24, behavior: 'instant' }); if (type) x.a.focus({ preventScroll: true });
    }
    async function range(a, b) {
      S.start = a <= b ? a : b; S.end = a <= b ? b : a; chrome(); const n = ++busy_, info = el('p', 'w-load', 'Завантажую дні…'), t = setTimeout(() => { if (n === busy_ && !dead) { wipe(info); num.textContent = ''; } }, loaded ? 200 : 0); ok.disabled = true;
      try { await dr.load((k, all) => { if (all > 12) info.textContent = `Завантажую дні… ${k} з ${all}`; }); } catch (e) {}
      clearTimeout(t); if (n !== busy_ || dead) return;
      const first = !loaded; loaded = true; wipe(); coversOf(); tally(); if (first) clean = print(); timerTo = null; soon(first ? null : 'top'); await onward();
    }
    title.oninput = () => { S.title = title.value; spoken(); }; sub.oninput = () => { S.subtitle = sub.value; spoken(); }; intro.oninput = () => { S.style.intro = intro.value; spoken(); };
    title.onfocus = sub.onfocus = intro.onfocus = () => { if (tab === 'look') pg.goTo('top'); };
    // (2.23.2) дату набирають цифрами, і вже перша з них — теж дата («3», а мало бути «31»). Чекаємо, поки наберуть, інакше збилися б і друга дата, і обкладинка
    const picked = (i, f) => {
      const n = $('input', i); let t = 0, typed = 0;
      const put = () => { clearTimeout(t); t = 0; let v = n.value; if (!v) { n.value = f(); return; } if (v > today()) v = today(); if (v === f()) { n.value = v; return; } i === from ? range(v, S.end < v ? v : S.end) : range(S.start > v ? v : S.start, v); };
      n.onkeydown = e => { typed = performance.now(); if (e.key === 'Enter' && t) put(); };
      n.onchange = () => { clearTimeout(t); if (performance.now() - typed < 1500) t = setTimeout(put, 1200); else put(); }; n.onblur = () => { if (t) put(); };
    };
    picked(from, () => S.start); picked(till, () => S.end);
    // навели на «Створити розділ» — картинки для сцени, у якій він збирається, уже дістаємо (making.js)
    let made = null; const unmake = () => { if (made && made.m) made.m.end(); made = null; };
    const soonMade = () => { if (existing || saving || dead || !loaded || !S.title.trim()) return; const k = print(); if (made && made.k === k) return; unmake(); const m = K.makingOf(dr.preview()); made = { k, m }; if (m) setTimeout(() => window.CSMake.warm(m), 60); };
    ok.onpointerenter = ok.onfocus = soonMade;
    async function save_() {
      if (saving) return; if (!S.title.trim()) { title.focus(); app.toast('Дай розділу назву'); return; }
      if (!dr.filtered().days.length) { app.toast('Обери період, у якому є записи'); return; }
      soonMade(); saving = true; ok.disabled = true; ok.textContent = 'Зберігаю…';
      const done = () => { if (wiz && !dead) wiz.close(); if (view !== 'chapters') app.showNav('chapters'); scrollTo({ top: 0, behavior: 'instant' }); };
      try { if (!existing) { const m = made && made.m; made = null; await K.birth(dr, m, done); return; } await dr.save(); } catch (e) { saving = false; ok.disabled = false; ok.textContent = existing ? 'Зберегти зміни' : 'Створити розділ'; app.toast('Не вдалося зберегти розділ. Спробуй ще раз.'); return; }
      done(); K.drawChapters(); app.toast('Зміни збережено');
    }
    document.body.append(box); lock(); chrome(); tally(); turn('line'); pg.fit(); if (!existing) title.focus({ preventScroll: true }); range(S.start, S.end);
  }

  /* ---------- пошук ---------- */
  let qt = 0, qRun = 0, qUrls = [];
  // уривок тексту навколо того, що шукали, по цілих словах
  function piece(text, ws, n) {
    const t = String(text || '').replace(/\s+/g, ' ').trim(), l = t.toLowerCase(), at_ = ws.map(w => l.indexOf(w)).filter(i => i >= 0), i = at_.length ? Math.min(...at_) : 0;
    const a = i > 60 ? t.lastIndexOf(' ', i - 30) + 1 : 0; let b = t.length; if (b - a > n) { b = t.lastIndexOf(' ', a + n); if (b <= i) b = a + n; }
    return (a ? '…' : '') + t.slice(a, b) + (b < t.length ? '…' : '');
  }
  function bold(n, text, ws) {
    const r = ws.length ? new RegExp('(' + ws.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi') : null;
    (r ? String(text).split(r) : [String(text)]).forEach((s, i) => { if (s) n.append(i % 2 ? el('mark', '', s) : s); }); return n;
  }
  async function hunt() {
    const q = qbox.value.trim(), run = ++qRun; clearTimeout(qt);
    const put = (...kids) => { qUrls.forEach(u => URL.revokeObjectURL(u)); qUrls = []; found.replaceChildren(...kids.filter(Boolean)); };
    if (!q) {
      const ms = [...new Set(D.filter(alive).map(x => x.date.slice(0, 7)))], y = today().slice(0, 4), look_ = (t, s) => btn('', '', () => { qbox.value = s || t; hunt(); qbox.focus(); }, t);
      const chips = [...ms.slice(0, 4).map(k => { const n = MONTH[+k.slice(5) - 1], f = `${n} ${k.slice(0, 4)}`; return look_(k.slice(0, 4) === y ? n : f, f); }), ...[...new Set(ms.map(k => k.slice(0, 4)))].slice(0, 3).map(k => look_(k))];
      put(el('div', 'w-say', el('p', '', 'Знайди будь-який день за словом, місяцем або роком.'), chips.length > 0 && el('div', 'w-pills', chips))); return;
    }
    const slow = setTimeout(() => { if (run === qRun) put(spinner()); }, 350);
    const r = await cloud.searchArchive(q).catch(() => ({ results: [], error: { msg: 'Пошук не вдався. Спробуй ще раз.' } }));
    const ws = q.toLowerCase().split(/\s+/).filter(w => w.length > 1), list = r.results.filter(x => !K.isDeletedLocal(x.id)), know = new Map(), asked = new Map();
    const learn = d => { if (!asked.has(d)) asked.set(d, (doc.has(d) && !doc.get(d).error ? Promise.resolve(doc.get(d)) : cloud.getDay(d, { ttl: 600000 })).then(x => know.set(d, new Map((x.entries || []).map(e => [e.id, e]))), () => {})); return asked.get(d); };
    // перші картки малюємо вже з фото: інакше вони спершу були б текстом, а потім ставали знімками
    if (run === qRun) await Promise.race([pool([...new Set(list.slice(0, 12).map(x => x.date))], 6, learn), wait(900)]);
    clearTimeout(slow); if (run !== qRun || !on) return;
    const card_ = x => {
      const b = btn('w-hit', '', () => show('day', x.date, x.id)), y = today().slice(0, 4);
      const draw = () => {
        const e = know.has(x.date) ? know.get(x.date).get(x.id) : null, v = e && visual(e).find(hasPic), m = e && (e.media || [])[0], t = e ? words(e) : x.snippet || '';
        const head = e && !v && m ? K.isCircleMedia(m, e) ? 'Кружечок' : m.kind === 'audio' ? 'Голосове' : m.kind === 'video' ? 'Відео' : m.kind === 'image' ? 'Фото' : m.title || m.name || 'Файл' : '';
        const top = v ? el('div', 'pic', v.kind === 'video' && ic('play')) : el('div', 'txt', head && el('em', '', head), t && bold(el('span'), piece(t, ws, 260), ws));
        b.replaceChildren(top, el('b', '', (x.date.slice(0, 4) === y ? long(x.date) : fully(x.date)) + (x.pending ? ' · очікує' : '')), ...(v && t ? [bold(el('small'), piece(t, ws, 130), ws)] : [])); return v && [v, top];
      };
      let p = draw(); near(b, async () => {
        if (!know.has(x.date)) { await learn(x.date); if (run !== qRun) return; p = draw(); } if (!p) return;
        const f = await later(() => run === qRun ? picture(p[0]) : null).catch(() => null); if (!f || run !== qRun) return; const u = URL.createObjectURL(f); qUrls.push(u); p[1].style.backgroundImage = `url("${u}")`;
      });
      return b;
    };
    put(el('p', 'w-n', list.length ? 'Знайдено: ' + list.length : 'Нічого не знайдено'), r.error && r.error.code !== 'offline' && el('p', 'w-dim', r.error.msg), list.length > 0 && el('div', 'w-hits', list.map(card_)));
  }

  /* ---------- клавіші ---------- */
  // Esc закриває те, що зверху; true — щось закрили
  function escape_() {
    const m = menuOpen(), share = $('#ch-share') || $('#cov-sheet');
    if (asking) asking(false);
    else if (guided()) window.CSGuide.shut();
    else if (window.PdfView.on()) window.PdfView.close();
    else if (m) { shut(); m.focus({ preventScroll: true }); }
    else if (share) { if (share._shut) share._shut(); }
    else if (editing) editing();
    else if (!sheet().hidden) app.closeComposer();
    else if (viewer) leaveView();
    else if (wiz) wiz.esc();
    else if (reader) reader.esc();
    else if (pick) { pick = 0; cal(); }
    else if (seated() && document.activeElement === txt) { txt.blur(); widen(false); }
    else return false;
    return true;
  }
  function keys(e) {
    if (!on || e.defaultPrevented) return;
    if (e.key === 'Escape') { if (escape_()) e.preventDefault(); return; }
    if (viewer && !asking && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.target.closest('video')) { e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1); }
  }

  /* ---------- «Назад» у браузері ---------- */
  // стрічка, день, розділи, пошук, налаштування і кожне вікно — окремі кроки: «Назад» закриває вікно або повертає туди, де людина щойно була
  let stepAt = 0, marking = 0, stamped = false;
  const placeNow = () => ({ v: view, d: inDay() ? cur : '', o: root.classList.contains('w-lock') ? 1 : 0 });
  function trail() { if (!marking) marking = setTimeout(() => { marking = 0; if (on && live) footstep(); }, 0); }
  function footstep() {
    const s = history.state, h = placeNow(), same = !!s && s.v === h.v && s.d === h.d;
    const put = (x, next) => { stepAt = (((s && s.w) || 0) + (next ? 1 : 0)) || 1; history[next ? 'pushState' : 'replaceState']({ ...x, w: stepAt }, ''); };
    if (!stamped) { stamped = true; if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; put({ ...h, o: 0 }); if (h.o) footstep(); return; }  // щойно відкрили або оновили сторінку
    if (same ? h.o && !s.o : !s || !s.o || h.o) put(h, true);  // інше місце або відкрилося вікно
    else if (!same) put(h);  // вікно закрили й пішли далі: його крок займає нове місце
  }
  addEventListener('popstate', e => {
    const s = e.state, was = stepAt; if (!s || !s.w) return; stepAt = s.w; const h = placeNow();
    if (on && live && h.o) { escape_(); trail(); return; }  // лишилося ще одне вікно — крок повернеться
    if (!on || !live || (s.v === h.v && s.d === h.d)) { if (s.w < was) history.back(); return; }  // порожній крок: на екрані нічого не змінилося б
    if (s.v !== 'arch') app.showNav(s.v); else if (s.d) show('day', s.d); else { if (!atHome()) app.showNav('arch'); if (mode !== 'feed') show('feed'); }
  });

  /* ---------- що звідси беруть cloudview.js і app.js ---------- */
  // з Google вийшли: на екрані й у пам’яті браузера чужих фото не лишаємо
  function clear() {
    live = listed = false; gen++; mark_++; setDates([]); doc.clear(); byId.clear(); sizes.clear(); tiles.clear(); tried.clear(); jobs.length = 0; oneD = ''; kept.arch = 0;
    URLS.forEach(v => URL.revokeObjectURL(v.u || v)); URLS.clear();
    if (viewer) leaveView(); if (reader) reader.close(); if (wiz) wiz.close(); if (!built) return;
    render([]); [...$('.w-stuff', one).children].forEach(drop); shelf.replaceChildren(); qbox.value = ''; qRun++; found.replaceChildren(); cur = today(); shown = cur.slice(0, 7); pick = 0; setMode('feed'); cal();
  }
  // вікно стало ширшим або вужчим за межу: відкриті вікна wide.css ховає сам, а записи показує той вигляд, який тепер на екрані
  function flip() {
    if (on === big.matches) return; on = big.matches; K.hush(); shut();
    if (!on) { if (built) seat(); lock(); K.phone(); return; }
    build(); boxed = opened(); nav(app.tab()); status(); if (K.live()) W.show(); K.drawChapters(); lock();
  }
  big.addEventListener('change', flip);
  let st0 = '';
  if (cloud.onChange) cloud.onChange(s => {
    if (!built || !on) return; status(); $$('[data-p]', arch).forEach(restamp);
    const x = (s || cloud.state()).status; if (x !== st0) { if (x === 'ok' && st0 === 'expired') syncQuiet(); st0 = x; }
  });
  const W = {
    on: () => on, nav, leave, compose, composed, refit, hint, saved, light, ask, lock, read, wizard, card, clear,
    show() { live = true; build(); trail(); status(); if (!listed && !starting) start(); else syncQuiet(); },
    // день для нового запису; у розпочатого запису він уже свій
    current: () => seated() && draft() ? { mode: 'day', day: $('#day').value || today() } : { mode: inDay() ? 'day' : 'timeline', day: cur },
    syncQuiet: () => syncQuiet(), refresh: () => syncQuiet(true), openDay: (d, id) => show('day', d, id),
    // сторінку можна оновити: стрічка стоїть угорі, нічого не відкрито, не набрано, не надсилається і не грає
    rested: () => inFeed() && live && scrollY < 200 && !root.classList.contains('w-lock') && !unsaved() && !K.playing() && document.activeElement !== txt,
    shelf: () => shelf, zoom, refilm
  };
  if (on) { build(); nav('arch'); }
  return W;
}
})();
