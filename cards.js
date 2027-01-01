/* Rozdily: скляні картки розділів (2.20.0, макет «Rozdily из жидкого стекла» 30.12.2026).
   Розділ у списку — картка: фото з обкладинки, ліворуч на ньому товсте ребристе скло (preview-card.js), унизу назва й дати.
   Натиснули — скло від’їжджає, а картка плавно виростає в сам розділ; закрили — розділ повертається на своє місце.
   face — картка для списку (на телефоні й на комп’ютері), fly — ріст картки в розділ і назад.
   Текст на високій картці — точна копія обкладинки зі сторінки розділу (chapter-page.css), лише менша: тому назва не стрибає, а доростає. */
(function () {
'use strict';
const C = window.ChapterCard;
// розміри картки: w × h, скільки закриває скло, ширина грані, скруглення. tall — телефон, wide — комп’ютер (такої форми, як картинка під посиланням)
const SHAPE = { tall: { w: 358, h: 372, cut: 163.31, rib: 23.33, r: 36 }, wide: { w: 600, h: 315, cut: 300, rib: 30, r: 26 } };
const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.flat().filter(x => x != null && x !== false && x !== '')); return n; };
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, lerp = (a, b, t) => a + (b - a) * t, seg = (t, a, b) => clamp((t - a) / (b - a)), smooth = t => t * t * (3 - 2 * t);
// крива руху, як cubic-bezier у браузері
const curve = (x1, y1, x2, y2) => { const f = (a, b, t) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t; return x => { if (x <= 0) return 0; if (x >= 1) return 1; let a = 0, b = 1, t = x; for (let i = 0; i < 22; i++) { f(x1, x2, t) < x ? a = t : b = t; t = (a + b) / 2; } return f(y1, y2, t); }; };
const EASE = curve(.34, .16, .12, 1), DUR = 560;  // м’який початок і довга спокійна зупинка
const calm = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
const px = n => n.toFixed(2) + 'px', breath = () => new Promise(r => setTimeout(r, 0));
// рух за годинником: step(0…1) на кожен кадр. Кадри зупинилися (застосунок згорнули) — однаково доходить до кінця
const run = (ms, step) => new Promise(done => {
  let t0 = 0, over = false; const end = () => { if (over) return; over = true; clearTimeout(late); step(1); done(); }, late = setTimeout(end, ms + 1200);
  const tick = now => { if (over) return; if (!t0) t0 = now; const k = (now - t0) / ms; if (k >= 1) return end(); step(k); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});

/* ---------- обкладинка на сторінці розділу (2.22.0) ----------
   Один формат 4:5, стоячий (2.26.0). На телефоні вона від краю до краю, разом зі смугою годинника, і скруглена внизу; на комп’ютері — картка посередині.
   Числа ті самі, що й у chapter-page.css. coverAt — де вона у вікні w × h: x, y, w, h, скруглення r (low — лише нижні кути),
   u — одиниця макета в точках екрана, room — скільки місця мають слова під кнопками */
let probe = null; const sat = () => { if (!probe || !probe.isConnected) document.body.append(probe = el('i', 'gc-sat')); return probe.offsetHeight; };
function coverAt(w, h, gutter = 0) {
  if (w <= 640) { const u = w / 390, s = sat(), hh = 488 * u + Math.max(0, s - 59 * u); return { x: 0, y: 0, w, h: hh, r: 38 * u, low: true, u, room: hh - s - 90 * u }; }
  const cw = Math.max(400, Math.min(w - 48, 640, (h - 96) * .8)), u = cw / 390; return { x: (w - gutter - cw) / 2, y: 28, w: cw, h: 488 * u, r: 36, u, room: 398 * u };
}
/* Назва стає дрібнішою, доки всі слова не вмістяться, — те саме правило, що й fitCover на сторінці розділу, тож розмір виходить той самий.
   list — тексти карток (.gc-ttl) однієї ширини: усі міряємо разом, щоб список не перераховувався для кожної картки окремо */
function fitWords(list, u, room) {
  const all = list.map(n => ({ n, t: n.querySelector('.gc-in'), h: n.querySelector('h3'), a: 24, b: 46, v: 0 })); all.forEach(x => x.n.classList.add('fit'));
  for (;;) {
    const live = all.filter(x => x.a < x.b); if (!live.length) break;
    live.forEach(x => { x.v = x.a + x.b + 1 >> 1; x.n.style.setProperty('--h', x.v); });
    live.map(x => x.t.offsetHeight - 24 * u <= room && x.h.offsetHeight <= x.v * u * 3.27 && x.h.scrollWidth <= x.h.offsetWidth + 1).forEach((ok, i) => { if (ok) live[i].a = live[i].v; else live[i].b = live[i].v - 1; });
  }
  all.forEach(x => { x.n.style.setProperty('--h', x.a); x.n.classList.remove('fit'); });
}

/* ---------- картинки карток ----------
   Готове фото й скло пам’ятаємо: список малюється знову після кожної зміни, і картки не мають блимати */
const shots = new Map(), KEEP = 24;
const drop = s => { if (s.url) URL.revokeObjectURL(s.url); };
function remember(key, s) { shots.set(key, s); if (shots.size > KEEP) for (const [k, x] of shots) { if (shots.size <= KEEP) break; if (!x.img.isConnected) { shots.delete(k); drop(x); } } }
let turn = Promise.resolve();  // скло рахуємо по одному: список лишається живим
async function shotOf(o) {
  const old = shots.get(o.key); if (old) return old;
  const S = SHAPE[o.kind]; let s = null;
  if (o.get) {
    const blob = await o.get(), url = URL.createObjectURL(blob), img = new Image();
    try { img.src = url; await img.decode(); if (!img.naturalWidth) throw new Error('photo'); } catch (e) { URL.revokeObjectURL(url); throw e; }
    s = { blob, url, img, iw: img.naturalWidth, ih: img.naturalHeight }; s.at = C.spot(s.iw, s.ih, S.w, S.h, S.cut, o.fx, o.fy, o.fz);
  } else { const c = C.light(o.title, S.w / 2, S.h / 2); s = { img: c, iw: c.width, ih: c.height, at: { k: 2, x: 0, y: 0 }, light: true }; }
  s.img.className = 'gc-ph'; s.img.alt = ''; s.img.draggable = false;
  const now = shots.get(o.key); if (now) { drop(s); return now; }
  remember(o.key, s); return s;
}
function paneOf(s, kind, width) {
  const S = SHAPE[kind], q = clamp(width / S.w * Math.min(window.devicePixelRatio || 1, 2), 1, 2.4);
  if (s.pane && Math.abs(s.paneQ / q - 1) < .15) return Promise.resolve(s.pane);
  return s.paneP || (s.paneP = turn = turn.then(breath).then(() => { s.pane = C.pane(s.img, Object.assign({ q, at: s.at, rim: true }, S)); s.pane.className = 'gc-pane'; s.paneQ = q; return s.pane; }).finally(() => { s.paneP = null; }));
}
// фото стоїть у картці частками її розміру: картка може бути будь-якої ширини
function sit(img, s, kind) { const S = SHAPE[kind], at = s.at, f = n => (n * 100).toFixed(3) + '%'; Object.assign(img.style, { left: f(at.x / S.w), top: f(at.y / S.h), width: f(s.iw * at.k / S.w), height: f(s.ih * at.k / S.h), transform: '' }); }

/* ---------- картка ----------
   o: { kind, key — чия це картка й що на ній (розділ, фото, точка), get — звідки взяти фото (null — розділ без обкладинки), fx, fy, fz, title, sub, when, label, open,
        again — чітка копія фото могла з’явитися вже після того, як картку намалювали } */
const eyes = window.IntersectionObserver ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { eyes.unobserve(e.target); e.target._fill(); } }), { rootMargin: '700px 0px' }) : null;
function face(o) {
  const pic = el('div', 'gc-pic'), text = words(o), go = el('button', 'gc-go'), box = el('div', 'gc ' + o.kind, pic, el('i', 'gc-dim'), text, go);
  go.type = 'button'; go.setAttribute('aria-label', o.label || `Відкрити розділ «${o.title}»`); go.onclick = () => o.open(box);
  box._o = o; box._s = null;
  const put = s => { box._s = s; sit(s.img, s, o.kind); pic.prepend(s.img); box.classList.toggle('light', !!s.light); };
  const glass = async s => { const p = await paneOf(s, o.kind, box.clientWidth || SHAPE[o.kind].w); if (box._s !== s || !box.isConnected) return; if (!p._seen) { p._seen = true; p.classList.add('new'); setTimeout(() => p.classList.remove('new'), 500); } pic.append(p); };
  box._fill = async () => {
    let s; try { s = await shotOf(o); } catch (_) { s = await shotOf(Object.assign({}, o, { get: null, key: o.key + '|light' })); }
    if (box.isConnected) { put(s); glass(s).catch(() => {}); }  // список уже намалювали знову: фото забере нова картка
  };
  // фото з пам’яті могло стати чіткішим: запис тим часом обробив застосунок чи комп’ютер. Тоді тихо міняємо його (o.again)
  const renew = async s => {
    const b = await o.get(); if (!b || !s.blob || b.size === s.blob.size) return;
    if (shots.get(o.key) === s) shots.delete(o.key); const n = await shotOf(o); if (n === s) return;
    await paneOf(n, o.kind, box.clientWidth || SHAPE[o.kind].w); if (box._s !== s || !box.isConnected) return; pic.replaceChildren(n.img, n.pane); put(n); setTimeout(() => { if (!s.img.isConnected) drop(s); }, 1000);
  };
  const ready = shots.get(o.key);
  if (ready) { put(ready); if (ready.pane) pic.append(ready.pane); else glass(ready).catch(() => {}); if (o.again) renew(ready).catch(() => {}); } else if (eyes) eyes.observe(box); else box._fill();
  return box;
}
// назва, підзаголовок і дати. tall — та сама верстка, що й на обкладинці розділу, у масштабі картки (--k ставить fit)
function words(o) { return el('div', 'gc-ttl', el('div', 'gc-in', el('h3', '', o.title), o.sub && el('p', 'gc-sub', o.sub), o.when && el('p', 'gc-when', o.when))); }
// масштаб тексту на високих картках: ширина картки до ширини екрана. Вузька картка (телефон лежить боком) — власні розміри тексту
function fit(root) {
  const list = [...root.querySelectorAll('.gc.tall')], w = list.length ? list[0].clientWidth : 0; if (!w) return;
  const W = window.innerWidth, k = w / W, own = k < .8 || W > 640, to = coverAt(W, window.innerHeight); root.style.setProperty('--k', k.toFixed(5));
  list.forEach(b => b.classList.toggle('own', own)); if (!own) fitWords(list.map(b => b.querySelector('.gc-ttl')), to.u, to.room);
  list.map(b => !own && [...b.querySelectorAll('h3, .gc-sub')].some(n => n.scrollHeight > n.clientHeight + 3)).forEach((cut, i) => { list[i]._cut = cut; });
}

/* ---------- картка росте в розділ і повертається назад ----------
   o: { host — вікно розділу (на нього діє обрізання), bar — його верхні кнопки, view — де лежить сторінка, from — картка { x, y, w, h, r } на екрані,
        shot — фото { img, iw, ih, light }, at — де воно в картці (у точках екрана), fx, fy, fz — яку частину фото видно на обкладинці, photo — чи є на ній фото,
        page, plain, ink — кольори сторінки, обкладинки без фото й слів на ній, title, sub, when, same — текст на картці той самий, що й на сторінці,
        card — картка списку (скло й значки), back — що затемнити позаду, on(e) — що ще зробити на кожному кроці } */
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), blend = (a, b, t) => `rgb(${rgb(a).map((n, i) => Math.round(lerp(n, rgb(b)[i], t))).join()})`;
function fly(o) {
  const host = o.host, box = host.getBoundingClientRect(), v = o.view.getBoundingClientRect(), W = box.width, H = box.height, head = v.top - box.top, c = Object.assign({}, o.from, { x: o.from.x - box.left, y: o.from.y - box.top }), s = o.shot;
  const to = coverAt(v.width, v.height, o.gutter || 0); to.x += v.left - box.left; to.y += head;
  const text = words(o), pic = el('div', 'gx-pic'), sh = el('div', 'gx-sh'), dim = el('i', 'gx-dim'), veil = el('i', 'gx-veil'), low = el('div', 'gx-low'), root = el('div', 'gx', low, pic); root.style.setProperty('--page', o.page); pic.style.setProperty('--u', to.u.toFixed(5) + 'px'); pic.style.setProperty('--vw', px(to.w));
  const img = s && copy(s.img), twin = s && !s.light && copy(s.img); if (twin) twin.className = 'gx-twin'; if (img) { img.className = 'gx-ph'; sh.append(img); if (twin) sh.append(twin); pic.append(sh); }
  text.classList.add('page'); pic.append(dim, veil, text); host.append(root); fitWords([text], to.u, to.room);
  const big = !!(o.photo && s && !s.light), th = text.offsetHeight; to.h = Math.max(to.h, th); if (!big) { veil.remove(); pic.style.background = `linear-gradient(rgba(255,255,255,.05),rgba(255,255,255,0) 60%) ${o.plain}`; }
  pic.style.setProperty('--tx', clamp(th / to.h * 100, 23, 80).toFixed(1) + '%'); if (big) { const t = tone(s.img, to.w / to.h, o.fx, o.fy, o.fz || 1, th / to.h); if (t) { pic.style.setProperty('--vk', t.low); pic.style.setProperty('--vt', t.top); } }
  // текст картки, якщо він не такий, як на сторінці: гасне на початку. Скло й значки — теж із картки
  let old = null, glass = null, full = 0, tops = null;
  if (o.card) {
    if (!o.same) { old = el('div', 'gx-old gc ' + (o.card.classList.contains('wide') ? 'wide' : 'tall own'), o.card.querySelector('.gc-ttl').cloneNode(true)); old.style.width = px(c.w); old.style.height = px(c.h); old.style.setProperty('--z', getComputedStyle(o.card).getPropertyValue('--z') || 9); }
    const p = o.card.querySelector('.gc-pane'); if (p && s) { full = p.getBoundingClientRect().width; glass = el('div', 'gx-pane', copy(p)); dim.before(glass); }
    tops = el('div', 'gx-tops', [...o.card.children].filter(n => /gc-(cnt|bts)/.test(n.className)).map(n => { const x = n.cloneNode(true); x.querySelectorAll('.more-menu').forEach(m => m.remove()); return x; })); root.append(tops);
    if (old) tops.append(old);
  }
  const { iw, ih } = s || { iw: 1, ih: 1 }, at = o.at || { k: Math.max(c.w / iw, c.h / ih), x: 0, y: 0 }, z1 = big ? o.fz || 1 : 1, k1 = Math.max(to.w / iw, to.h / ih) * z1, f = iw / ih, g = to.w / to.h, a = Math.min(1, g / f) / z1, b = Math.min(1, f / g) / z1;
  // головна точка фото — середина того, що видно на обкладинці: де вона на картці й де на сторінці. Фото їде так, щоб вона рухалася рівно
  const cx = a / 2 + (1 - a) * o.fx / 100, cy = b / 2 + (1 - b) * o.fy / 100, A0 = (at.x + cx * iw * at.k) / c.w, B0 = (at.y + cy * ih * at.k) / c.h, A1 = ((to.w - iw * k1) * o.fx / 100 + cx * iw * k1) / to.w, B1 = ((to.h - ih * k1) * o.fy / 100 + cy * ih * k1) / to.h, r0 = at.k / Math.max(c.w / iw, c.h / ih);
  if (img) { Object.assign(sh.style, { width: px(iw * k1), height: px(ih * k1) }); }
  const z = o.same ? c.w / W : 0, dim0 = o.card ? o.card.querySelector('.gc-dim').offsetHeight : to.h * c.w / W, barKids = o.bar ? [...o.bar.children] : [];
  // e: 0 — картка на своєму місці, 1 — розділ на весь екран; dy — наскільки сторінку вже прогорнули
  function place(e, dy, bye) {
    const L = lerp(c.x, 0, e), T = lerp(c.y, 0, e), R = lerp(W - c.x - c.w, 0, e), B = lerp(H - c.y - c.h, 0, e), q = smooth(seg(e, .42, 1)), late = smooth(seg(e, .3, .92)), x1 = L + to.x * q, y1 = T + to.y * q, w = W - R - (W - to.x - to.w) * q - x1, h = H - B - (H - to.y - to.h) * q - y1, r = px(to.r * q), done = e >= 1;
    host.style.clipPath = done ? '' : `inset(${px(T)} ${px(R)} ${px(B)} ${px(L)} round ${px(lerp(c.r, 0, e))})`;
    root.style.transform = dy ? `translateY(${px(-dy)})` : '';
    Object.assign(pic.style, { left: px(x1), top: px(y1), width: px(w), height: px(h), borderRadius: to.low ? `0 0 ${r} ${r}` : r }); if (bye) low.style.opacity = (1 - smooth(seg(e, .5, .96))).toFixed(3);  // закриваємо: записи під обкладинкою гаснуть
    if (img) {
      const k = Math.max(h / ih, lerp(r0, z1, smooth(seg(e, 0, .8))) * Math.max(w / iw, h / ih)), x = Math.max(lerp(A0, A1, e) * w - cx * iw * k, w - iw * k), y = clamp(lerp(B0, B1, e) * h - cy * ih * k, h - ih * k, 0);
      sh.style.transform = `translate(${px(x)},${px(y)}) scale(${(k / k1).toFixed(5)})`; if (!big) pic.style.setProperty('--p', (1 - late).toFixed(3));
    }
    if (glass) { const m = full * h / c.h * (1 - smooth(seg(e, .02, .78))); glass.style.width = px(m); glass.style.opacity = clamp(m / 24); }
    dim.style.height = px(lerp(dim0, to.h * 1.2, e)); dim.style.opacity = (1 - late).toFixed(3); veil.style.opacity = late.toFixed(3); if (!big) text.style.color = blend('#ffffff', o.ink, late);  // слова на обкладинці без фото — кольору сторінки
    text.style.transform = z ? `scale(${lerp(z, 1, e).toFixed(5)})` : 'none'; text.style.opacity = z ? 1 : smooth(seg(e, .50, .94)).toFixed(3);
    if (tops) { Object.assign(tops.style, { left: px(L), top: px(T), width: px(W - L - R), height: px(H - T - B), borderRadius: px(lerp(c.r, 0, e)) }); tops.style.setProperty('--o', (1 - smooth(seg(e, .03, .42))).toFixed(3)); }
    if (o.bar) { o.bar.style.transform = done ? '' : `translate(${px(L)},${px(T - head * (1 - q))})`; const t = done ? '' : smooth(seg(e, .55, .96)).toFixed(3); barKids.forEach(n => { n.style.opacity = t; }); }
    if (o.back) o.back.style.opacity = (e * .7).toFixed(3); if (o.on) o.on(e);
  }
  const me = {
    hh: to.y + to.h, place,
    grow: async (fade) => { place(0); await run(DUR, k => { const e = EASE(k); if (fade) host.style.opacity = clamp(k / fade); place(e); }); host.style.opacity = ''; place(1); },
    // dy — на скільки прогорнуто сторінку: за першу третину дороги вона повертається до свого верху
    shrink: async dy => { place(1, dy, true); await run(DUR * .84, k => place(1 - EASE(k), dy ? dy * (1 - smooth(clamp(k * 3))) : 0, true)); place(0, 0, true); },
    // сторінка під ним уже така сама: тихо розчиняємося
    leave: async () => { if (!root.isConnected) return; if (!calm.matches) await run(170, k => { root.style.opacity = 1 - k; }); root.remove(); },
    wait(on) { if (on && !root.querySelector('.gx-wait')) { const w = el('div', 'gx-wait', el('span', 'spinner')); w.style.top = px(to.y + to.h + 44 * to.u); low.append(w); } },
    remove() { root.remove(); }
  };
  return me;
}
const rectOf = (n, kind) => { const r = n.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: SHAPE[kind].r * r.width / SHAPE[kind].w }; };
// картка списку, готова рости: її місце, фото й текст. Її немає або її не видно — null
function fromCard(box) {
  if (!box || !box.isConnected || !box._s || !box.clientWidth) return null;
  const S = SHAPE[box._o.kind], from = rectOf(box, box._o.kind), k = from.w / S.w, at = box._s.at; if (from.y + from.h < 60 || from.y > window.innerHeight - 100) return null;
  return { card: box, from, shot: box._s, at: { k: at.k * k, x: at.x * k, y: at.y * k }, same: box._o.kind === 'tall' && !box.classList.contains('own') && !box._cut };
}
/* Відкрити вікно розділу host із картки. o: { host, bar, view, title, sub, when, photo, fx, fy, fz, page, plain, ink, gutter, start — звідки росте (fromCard або картка,
   яку щойно зібрали), ready() — сторінка на місці, top() — наскільки її прогорнули }. Повертає { grown — уже на весь екран, open — сторінку вже видно, close(картка) } */
function open(o) {
  const host = o.host, back = el('div', 'gc-back'), flat = calm.matches || !o.start; host.before(back);
  const make = start => fly(Object.assign({}, o, start, { back })), now = flat ? null : make(o.start);
  const grown = now ? now.grow(o.start.fade) : run(calm.matches ? 200 : 260, k => { host.style.opacity = smooth(k); if (!calm.matches) host.style.transform = k < 1 ? `scale(${(.965 + .035 * smooth(k)).toFixed(4)})` : 'none'; back.style.opacity = k * .7; }).then(() => { host.style.opacity = host.style.transform = ''; });
  const shown = grown.then(async () => { const t = now && setTimeout(() => now.wait(true), 700); await o.ready().catch(() => {}); clearTimeout(t); if (now) await now.leave(); });
  let shut = null;
  return { grown, open: shown, close: box => shut || (shut = (async () => {
    await grown; if (now) now.remove();
    const y = o.top(), to = calm.matches ? null : fromCard(box), end = to && make(to);
    if (end && y < end.hh * .7) await end.shrink(y);
    else { if (end) end.remove(); await run(240, k => { host.style.opacity = 1 - smooth(k); if (!calm.matches) host.style.transform = `scale(${(1 - .035 * smooth(k)).toFixed(4)})`; back.style.opacity = .7 * (1 - k); }); }
    back.remove();
  })()) };
}
// копія картинки чи полотна
function copy(n) { if (n.tagName !== 'CANVAS') { const i = n.cloneNode(); i.removeAttribute('style'); i.decoding = 'sync'; return i; } const c = document.createElement('canvas'); c.width = n.width; c.height = n.height; c.getContext('2d').drawImage(n, 0, 0); return c; }

/* Наскільки світле фото обкладинки під словами й під кнопками вгорі, 0…1: що світліше, то щільніша тінь (та сама міра, що й у chapter-page.js).
   ratio — ширина обкладинки, поділена на висоту; words — яку її частину внизу займають слова */
const mini = document.createElement('canvas'); mini.width = 40; mini.height = 32;
function tone(img, ratio, fx, fy, fz, words) {
  try {
    const g = mini.getContext('2d', { willReadFrequently: true }), r = (img.naturalWidth || img.width) / (img.naturalHeight || img.height) / ratio, w = Math.max(1, r) * fz * 40, h = Math.max(1, 1 / r) * fz * 32; g.drawImage(img, (40 - w) * fx / 100, (32 - h) * fy / 100, w, h);
    const d = g.getImageData(0, 0, 40, 32).data, light = (a, b) => { const l = []; for (let i = a * 160; i < b * 160; i += 4) l.push(d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11); return clamp((l.sort((x, y) => x - y)[Math.floor(l.length * .8)] - 110) / 110).toFixed(3); };
    return { low: light(Math.floor(32 * (1 - clamp(words, .23, .8))), 31), top: light(0, 6) };
  } catch (_) { return null; }
}

window.CSCards = { SHAPE, face, words, fit, fitWords, tone, coverAt, open, fromCard, run, shots, shotOf, calm: () => calm.matches, util: { el, clamp, lerp, seg, smooth, curve, px, EASE } };
})();
