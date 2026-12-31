/* Rozdily: PDF на весь екран, поверх розділу чи стрічки (2.23.0). Сторінки малює pdf-doc.js, вигляд — pdf-view.css.
   Сторінки йдуть одна під одною. Гортає їх сам телефон, тому рух звичний. Малюємо лише ті, що біля екрана.
   — двома пальцями або подвійним дотиком сторінка наближується, далі один палець її рухає;
   — закрити: ✕ або потягнути першу сторінку вниз, поки нічого не наближено;
   — те, що під файлом, стоїть на місці: закрили — і ти там, де був.
   PdfView.open(src). src: { file() → джерело (див. pdf-doc.js), name — назва файлу, pages — скільки сторінок (0 — ще не знаємо),
     pic — адреса обкладинки, ratio — висота першої сторінки, поділена на ширину, rect() → { x, y, w, h, r } — де картка на екрані,
     lift(on) — сховати обкладинку в картці, back() — усе закрито, href — адреса для завантаження в браузері на комп’ютері, you — звертатися на «ви» } */
window.PdfView = (() => {
  'use strict';
  const MAX = 5, RAD = 9, PAGE = 880;  // найбільше наближення; кут сторінки; ширина сторінки у великому вікні
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), lerp = (a, b, k) => a + (b - a) * k, smooth = k => k * k * (3 - 2 * k);
  const nap = ms => new Promise(r => setTimeout(r, ms));
  // час дотику беремо в самого дотику: телефон на мить задумався — швидкість пальця й подвійний дотик однаково визначаться правильно
  const when = e => { const t = performance.now(); return e.timeStamp > 0 && Math.abs(t - e.timeStamp) < 1500 ? e.timeStamp : t; };
  const make = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt) n.textContent = txt; return n; };
  const place = e => { const a = e.getBoundingClientRect(); return { x: a.left, y: a.top, w: a.width, h: a.height }; };
  const btn = (cls, label, d) => `<button type="button" class="${cls}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg></button>`;
  const EASE = 'cubic-bezier(.32,.72,0,1)';

  // відкрили або закрили: на комп’ютері сторінка під файлом замикається (wide.js), а смуга прокрутки збоку стає чорною (pdf-view.css, pv-on)
  const tell = () => { document.documentElement.classList.toggle('pv-on', !!S); dispatchEvent(new Event('pdfview')); };

  let box = null, bg, view, pin, num, msg, sat, sendB;
  let S = null, B = null, P = [], W = 0, H = 0, U = 1, SAT = 0, z = 1, live = null, state = '', anims = [], g = null, raf = 0, stop = null, tapOne = 0, tapAt = null, ran = -1e9, lastY = 0;
  // z — збільшення, з яким сторінки розкладені; live — поки розмір міняють пальці: { k, x, y }, у скільки разів і куди зсунуто поверх розкладки

  /* ---------- розкладка: усе множиться на z, тому під час наближення ніщо не стрибає ---------- */
  function size() { W = box.clientWidth; H = box.clientHeight; U = W > 640 ? 1.16 : W / 390; box.style.setProperty('--u', U + 'px'); SAT = sat.offsetHeight; }
  function measure() {
    const m = 8 * U, gap = 10 * U; let all = 0;
    for (const p of P) {
      p.w = W - 2 * m; if (W > 640) p.w = Math.min(p.w, p.r >= 1 ? PAGE : Math.max(PAGE, (H - SAT - 100 * U) / p.r));  // велике вікно: лежача сторінка видна вся
      p.h = p.w * p.r; p.x = (W - p.w) / 2; p.y = all; all += p.h + gap;
    }
    all -= gap; const top = Math.max(SAT + 60 * U, (H - all) / 2); for (const p of P) p.y += top;
    B = { gap, full: Math.max(H + 1, top + all + 34 * U) };
  }
  function lay() { pin.style.width = W * z + 'px'; pin.style.height = B.full * z + 'px'; for (const p of P) { const s = p.el.style; s.left = p.x * z + 'px'; s.top = p.y * z + 'px'; s.width = p.w * z + 'px'; s.height = p.h * z + 'px'; } }
  const now = () => live || { k: z, x: 0, y: 0 }, show = (k, x, y) => { live = { k, x, y }; pin.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${(k / z).toFixed(5)})`; };
  function set(k, sx, sy) { z = k; live = null; pin.style.transform = ''; view.style.touchAction = z > 1.01 ? 'pan-x pan-y' : 'pan-y'; lay(); view.scrollLeft = sx; view.scrollTop = sy; lastY = view.scrollTop; label(); soon(40); }
  // яка сторінка на висоті y (без збільшення)
  const at = y => { let a = 0, b = P.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (P[m].y - B.gap / 2 <= y) a = m; else b = m - 1; } return a; };
  // поточна сторінка: на самому початку файлу це перша, у самому кінці остання, між ними та, що посередині екрана
  const page = () => { const t = view.scrollTop; return at((t + H * clamp(t / Math.max(1, B.full * z - H))) / z); };
  function label() {
    const known = S.doc || S.src.pages, pct = S.got > 0 && S.got < 1 ? Math.floor(S.got * 100) + ' %' : '';
    num.textContent = [known && P.length > 1 ? `${page() + 1} з ${P.length}` : '', pct].filter(Boolean).join(' · '); num.hidden = !num.textContent;
  }

  /* ---------- сторінки: скільки їх і які вони ---------- */
  function add(r) { const el = make('figure', 'pv-pg'); el.setAttribute('role', 'img'); el.setAttribute('aria-label', `Сторінка ${P.length + 1}`); pin.append(el); P.push({ el, r, known: false, cv: null, px: 0, det: null, links: false, fail: 0 }); }
  function count(n) { if (n === P.length) return; const r = P[0] ? P[0].r : S.src.ratio || 1.4142; while (P.length < n) add(r); while (P.length > n) { const p = P.pop(); empty(p); p.el.remove(); } measure(); lay(); }
  const canvas = c => { if (c) { c.width = c.height = 0; c.remove(); } };
  function empty(p) { canvas(p.cv); p.cv = null; p.px = 0; if (p.det) canvas(p.det.cv); p.det = null; p.fail = 0; if (S && S.doc) S.doc.rest(P.indexOf(p)); }
  // справжні розміри сторінок: доки їх не знаємо, вважаємо, що вони як перша. Поки щось рухається, не чіпаємо; місце, яке видно, лишається на екрані
  let later = [];
  function fix(list) {
    if (!list.length) return; if (state || g || live || raf) { later.push(...list); return; }
    const top = view.scrollTop / z, i = at(top), k = (top - P[i].y) / P[i].h; let ch = false;
    for (const [n, r] of list) { const p = P[n]; if (!p) continue; p.known = true; if (Math.abs(r / p.r - 1) > .003) { p.r = r; ch = true; } }
    if (!ch) return; measure(); lay(); view.scrollTop = i || k > 0 ? (P[i].y + P[i].h * k) * z : view.scrollTop; label();
  }
  const ratio = async (d, i) => { const [w, h] = await d.size(i); return [i, clamp(h / w, .02, 50)]; };
  async function sizes(me) {
    if (!await me.doc.whole || S !== me) return;  // великий файл ще тече: поки він не прийшов увесь, розмір дізнаємося перед самим малюванням
    const all = Math.min(me.doc.n, 600);
    for (let i = 0; i < all; i += 40) { const got = await Promise.all(Array.from({ length: Math.min(40, all - i) }, (_, k) => ratio(me.doc, i + k).catch(() => null))); if (S !== me) return; fix(got.filter(Boolean)); await nap(0); }
  }

  /* ---------- малювання: одна сторінка за раз, спершу ті, що видно ---------- */
  let job = null, still = true, quietT = 0, planR = 0;
  const dpr = () => Math.min(3, devicePixelRatio || 1);
  const wantPx = p => Math.round(Math.min(p.w * dpr(), 1800, Math.sqrt(6e6 / p.r)));  // звичайний малюнок сторінки: не більше шести мільйонів точок
  const soon = (ms = 110) => { still = false; clearTimeout(quietT); quietT = setTimeout(() => { if (!S || state || g || live || raf) return; still = true; fix(later.splice(0)); plan(); }, ms); };
  const planSoon = () => { planR = planR || requestAnimationFrame(() => { planR = 0; plan(); }); };
  // наближену сторінку малюємо ще раз, чітко, але лише ту частину, яку видно, із запасом навколо. null — і так чітко
  function part(p) {
    const w = p.w * z, h = p.h * z, l = p.x * z - view.scrollLeft, t = p.y * z - view.scrollTop; let k = dpr();
    if (w * k <= p.px * 1.12) { if (p.det) { canvas(p.det.cv); p.det = null; } return null; }
    let a = Math.max(0, -l), b = Math.min(w, W - l), c = Math.max(0, -t), d = Math.min(h, H - t); if (b - a < 2 || d - c < 2) return null;
    const q = p.det; if (q && Math.abs(q.w / w - 1) < .12 && q.a <= a / w + .002 && q.b >= b / w - .002 && q.c <= c / h + .002 && q.d >= d / h - .002) return null;
    const ex = (b - a) * .2, ey = (d - c) * .2; a = Math.max(0, a - ex); b = Math.min(w, b + ex); c = Math.max(0, c - ey); d = Math.min(h, d + ey);
    k *= Math.min(1, Math.sqrt(9e6 / ((b - a) * (d - c) * k * k))); const px = Math.round(w * k), py = PdfDoc.tall(1, p.r, px), x = Math.floor(a / w * px), y = Math.floor(c / h * py);
    return { px, x, y, w: Math.min(px, Math.ceil(b / w * px)) - x, h: Math.min(py, Math.ceil(d / h * py)) - y, full: py, at: w };
  }
  function plan() {
    if (!S || !S.doc || state === 'close') return; const top = view.scrollTop / z, h = H / z, mid = top + h / 2, seen = p => p.y < top + h && p.y + p.h > top;
    for (const p of P) if ((p.cv || p.det) && (p.y + p.h < top - 2.5 * H || p.y > top + h + 2.5 * H)) empty(p);  // далекі сторінки звільняємо: пам’ять телефона не безмежна
      else if (p.det && still && !seen(p)) { canvas(p.det.cv); p.det = null; }
    let best = null, cost = 1e9; const try_ = (i, c, part) => { if (c < cost) { cost = c; best = { i, part }; } };
    for (let i = at(Math.max(0, top - H * .9)), e = at(top + h + H * 1.8); i <= e; i++) {  // униз малюємо далі наперед, ніж угору: туди гортають частіше
      const p = P[i], px = wantPx(p), far = p.y + p.h / 2 - mid; if (p.fail > 2) continue;
      if (!p.cv || Math.abs(p.px / px - 1) > .25) try_(i, (seen(p) ? 0 : 1e6) + Math.abs(far) * (far < 0 ? 1.3 : 1), null);
      else if (still && seen(p)) { const d = part(p); if (d) try_(i, 5e5 + Math.abs(far), d); }
    }
    if (job) { if (best && P[job.i] && !seen(P[job.i]) && seen(P[best.i]) && best.i !== job.i) job.t.stop(); return; }  // та сторінка вже далеко, а тут порожньо
    if (best) draw(best.i, best.part);
  }
  async function draw(i, b) {
    const me = S, p = P[i], cv = make('canvas'), j = job = { i, t: { stop() { j.off = true; } } };
    try {
      if (!p.known) { const s = await ratio(me.doc, i); if (S !== me || j.off) throw { code: 'off' }; fix([s]); if (!p.known) p.known = true; }
      const px = b ? b.px : wantPx(p); j.t = me.doc.draw(cv, i, px, b); await j.t.done; if (S !== me || P[i] !== p) throw { code: 'off' };
      const old = b ? p.det && p.det.cv : p.cv;
      if (b) { p.det = { cv, w: b.at, a: b.x / b.px, b: (b.x + b.w) / b.px, c: b.y / b.full, d: (b.y + b.h) / b.full }; const s = cv.style; s.left = p.det.a * 100 + '%'; s.top = p.det.c * 100 + '%'; s.width = b.w / b.px * 100 + '%'; s.height = b.h / b.full * 100 + '%'; p.cv.after(cv); }
      else { p.cv = cv; p.px = px; p.el.prepend(cv); p.el.classList.remove('pv-load'); if (p.det) { canvas(p.det.cv); p.det = null; } }
      if (old && b) setTimeout(canvas, 170, old); else canvas(old);
      if (!calm && (b || !old)) cv.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' });
      if (!p.links) { p.links = true; links(me, p, i); }
    } catch (e) { canvas(cv); if (S === me && !(e && e.code === 'off')) { p.fail++; if (p.fail > 2) p.el.classList.remove('pv-load'); } }
    if (job === j) job = null; if (S === me) planSoon();
  }
  async function links(me, p, i) {
    const l = await me.doc.links(i).catch(() => []); if (S !== me || P[i] !== p) return;
    for (const q of l) {
      const a = make(q.url ? 'a' : 'button', 'pv-a'), s = a.style; s.left = q.x * 100 + '%'; s.top = q.y * 100 + '%'; s.width = q.w * 100 + '%'; s.height = q.h * 100 + '%';
      if (q.url) { a.href = q.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.setAttribute('aria-label', q.url); } else { a.type = 'button'; a.setAttribute('aria-label', `До сторінки ${q.to.i + 1}`); a.onclick = () => goTo(q.to.i, q.to.y); }
      p.el.append(a);
    }
  }
  function goTo(i, y) { const p = P[i]; if (!p || state) return; const to = clamp((p.y + p.h * y) * z - SAT - 60 * U, 0, B.full * z - H), from = view.scrollTop, near = Math.abs(to - from) < 3 * H; if (!near || calm) { halt(); view.scrollTop = to; soon(20); } else run(420, e => { view.scrollTop = lerp(from, to, e); }, () => soon(20)); }

  /* ---------- плавні рухи: наближення, повернення на місце, докат після миші ---------- */
  const halt = () => { cancelAnimationFrame(raf); raf = 0; const f = stop; stop = null; if (f) f(); };
  function run(ms, step, done) { halt(); if (calm) { step(1); done(); return; } let t = 0, was = 0; stop = done; const f = n => { t += was ? Math.min(34, n - was) : 8; was = n; const q = clamp(t / ms); step(1 - (1 - q) ** 3); if (q < 1) raf = requestAnimationFrame(f); else { raf = 0; stop = null; done(); } }; raf = requestAnimationFrame(f); }
  // точка q файлу (у розмірах без збільшення) має опинитися під точкою c екрана при збільшенні k; за краї не виходимо
  function aim(k, q, c, ms) { const L = now(), sl = view.scrollLeft, st = view.scrollTop, sx = clamp(q.x * k - c.x, 0, W * k - W), sy = clamp(q.y * k - c.y, 0, B.full * k - H); if (Math.abs(L.k - k) < .001 && Math.abs(L.x - sl + sx) < 1 && Math.abs(L.y - st + sy) < 1) return set(k, sx, sy); run(ms, e => show(lerp(L.k, k, e), lerp(L.x, sl - sx, e), lerp(L.y, st - sy, e)), () => set(k, sx, sy)); }
  const under = c => { const L = now(); return { x: (c.x - L.x + view.scrollLeft) / L.k, y: (c.y - L.y + view.scrollTop) / L.k }; };
  const zoomAt = c => aim(z > 1.01 ? 1 : 2.4, under(c), c, 340);
  function glide(v) { let t = 0; if (Math.hypot(v.x, v.y) < 60 || calm) return; const f = n => { const dt = t ? Math.min(.034, (n - t) / 1000) : 1 / 60; t = n; view.scrollLeft -= v.x * dt; view.scrollTop -= v.y * dt; const k = Math.exp(-dt * 4.2); v.x *= k; v.y *= k; raf = Math.hypot(v.x, v.y) > 25 ? requestAnimationFrame(f) : 0; if (!raf) soon(40); }; halt(); raf = requestAnimationFrame(f); }

  /* ---------- пальці: f — усі, що на екрані. true — рух забираємо собі, а не віддаємо телефону на прокрутку ---------- */
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), speed = (t, n) => { const b = t[t.length - 1], a = t.find(q => b.t - q.t < 90) || b; return b.t - a.t < 8 || n - b.t > 70 ? { x: 0, y: 0 } : { x: (b.x - a.x) / (b.t - a.t) * 1000, y: (b.y - a.y) / (b.t - a.t) * 1000 }; };
  function pinch(f) { cancelAnimationFrame(raf); raf = 0; stop = null; clearTimeout(tapOne); tapAt = null; if (g && g.m === 'drop') { drop(0, 0); box.classList.remove('pv-drop', 'pv-held'); } const [a, b] = f, c = mid(a, b); g = { m: 'pinch', a: a.id, b: b.id, d: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)), k: now().k, q: under(c), c }; }
  // першу сторінку тягнуть униз: файл іде за пальцем, під ним проступає розділ
  function drop(dx, dy) { const a = clamp(dy / (H * .6)); view.style.transform = dy > 0 ? `translate3d(${(dx * .5).toFixed(1)}px,${dy.toFixed(1)}px,0) scale(${(1 - .18 * smooth(a)).toFixed(4)})` : ''; bg.style.opacity = (1 - .9 * clamp(dy / (H * .45))).toFixed(3); }
  // файл майже став на місце: одразу слухаємо палець
  const landed = () => { if (state !== 'open' || ((anims[0] && anims[0].currentTime) || 999) < 250) return !state; for (const a of anims) a.finish(); state = ''; box.classList.remove('pv-busy'); return true; };
  function down(f, n, a) {
    if (!S || !landed()) return; if (f.length > 1) return pinch(f); if (g) return; const glid = raf && !stop, p = f[0]; halt(); if (glid) ran = n;
    g = { m: 'wait', id: p.id, x: p.x, y: p.y, t: n, far: 0, link: !!a, caught: n - ran < 140, top: z < 1.01 && view.scrollTop < 1, tr: [{ x: p.x, y: p.y, t: n }] };
  }
  function move(f, n) {
    if (!g || !S) return !!state; if (g.m === 'dead') return true;
    if (g.m === 'pinch') { const a = f.find(q => q.id === g.a), b = f.find(q => q.id === g.b); if (!a || !b) return true; const raw = g.k * Math.hypot(a.x - b.x, a.y - b.y) / g.d, k = raw < 1 ? Math.max(.6, 1 - (1 - raw) * .5) : raw > MAX ? MAX * Math.pow(raw / MAX, .3) : raw; g.c = mid(a, b); show(k, g.c.x - g.q.x * k + view.scrollLeft, g.c.y - g.q.y * k + view.scrollTop); return true; }
    const p = f.find(q => q.id === g.id); if (!p) return false; g.tr.push({ x: p.x, y: p.y, t: n }); if (g.tr.length > 12) g.tr.shift(); const dx = p.x - g.x, dy = p.y - g.y; g.far = Math.max(g.far, Math.hypot(dx, dy));
    if (g.m === 'wait') { if (g.hand) { if (g.far < 4) return true; if (g.top && dy > 0 && dy >= Math.abs(dx)) { g.m = 'drop'; box.classList.add('pv-drop', 'pv-held'); return true; } g.m = 'pan'; g.sx = view.scrollLeft; g.sy = view.scrollTop; g.x = p.x; g.y = p.y; box.classList.add('pv-held'); return true; } if (g.top && dy > 0 && dy >= Math.abs(dx)) { if (g.far > 6) { g.m = 'drop'; box.classList.add('pv-drop'); } return true; } if (g.far > 6) g.m = 'scroll'; return false; }
    if (g.m === 'drop') { drop(dx, dy); if (dy < 0) view.scrollTop = -dy; return true; }
    if (g.m === 'pan') { view.scrollLeft = g.sx - dx; view.scrollTop = g.sy - dy; return true; }
    return false;
  }
  function up(f, n, lost) {
    if (!g || !S) return; const k = g;
    if (k.m === 'pinch') {
      if (f.length > 1) return pinch(f); const L = now(), to = L.k < 1.08 ? 1 : Math.min(L.k, MAX);
      // один палець лишився: далі він рухає наближену сторінку
      if (f.length === 1 && to === L.k) { const q = under(k.c); set(to, clamp(q.x * to - k.c.x, 0, W * to - W), clamp(q.y * to - k.c.y, 0, B.full * to - H)); const p = f[0]; g = { m: 'pan', id: p.id, x: p.x, y: p.y, sx: view.scrollLeft, sy: view.scrollTop, tr: [{ x: p.x, y: p.y, t: n }] }; return; }
      g = f.length ? { m: 'dead' } : null; return aim(to, to === 1 && L.k < 1 ? { x: W / 2, y: under(k.c).y } : under(k.c), k.c, 240);
    }
    if (f.length && (k.m === 'dead' || f.find(q => q.id === k.id))) return; g = f.length ? { m: 'dead' } : null; box.classList.remove('pv-held'); const v = speed(k.tr || [{ x: 0, y: 0, t: 0 }], n); soon();
    if (k.m === 'drop') { const e = k.tr[k.tr.length - 1], dx = e.x - k.x, dy = e.y - k.y; box.classList.remove('pv-drop'); if (!lost && ((dy > 100 && v.y > -250) || (v.y > 480 && dy > 16))) return close(); if (dy > 0) run(260, q => drop(lerp(dx, 0, q), lerp(dy, 0, q)), () => { drop(0, 0); soon(40); }); return; }
    if (k.m === 'pan') return glide({ x: v.x, y: v.y });
    if (k.m === 'wait' && !lost && !f.length && n - k.t < 350 && k.far < 8 && !k.hand && !k.link) tap(k.x, k.y, n, k.caught);
  }
  // один дотик ховає й повертає кнопки, подвійний наближує. caught — дотик зупинив прокрутку: сам по собі нічого не робить, але в подвійний зараховується
  function tap(x, y, t, caught) { if (t - S.t < 350) return; const a = tapAt; clearTimeout(tapOne); if (a && t - a.t < 340 && Math.hypot(x - a.x, y - a.y) < 46) { tapAt = null; if (a.done) box.classList.toggle('pv-bare'); return zoomAt({ x, y }); } const b = tapAt = { x, y, t }; if (!caught) tapOne = setTimeout(() => { b.done = true; box.classList.toggle('pv-bare'); }, 330); }

  /* ---------- повідомлення: немає зв’язку, пароль, застарий телефон ---------- */
  const you = (a, b) => S && S.src.you ? b : a, phone = () => !matchMedia('(hover: hover) and (pointer: fine)').matches;
  function say(text, ...more) { msg.replaceChildren(make('p', '', text), ...more); msg.hidden = false; box.classList.remove('pv-bare'); }
  const hush = () => { msg.hidden = true; msg.replaceChildren(); };
  const act = (text, f) => { const b = make('button', 'pv-act', text); b.type = 'button'; b.onclick = f; return b; };
  const turn = on => { for (const p of P) if (!p.cv) p.el.classList.toggle('pv-load', on); };  // коло на ще не намальованих сторінках
  function trouble(me, e) {
    if (S !== me) return; const c = e && (e.code === 'offline' ? 'net' : e.code === 'notfound' || e.status === 404 || e.status === 403 ? 'gone' : e.code); me.got = 0; label(); turn(false);
    const again = act('Спробувати ще раз', () => { if (S === me) { hush(); turn(true); start(me); } }), save_ = act('Зберегти файл', () => save());
    if (c === 'old') say(phone() ? 'Цей телефон не вміє показувати PDF тут. Файл можна зберегти або надіслати.' : 'Цей браузер не вміє показувати PDF тут. Файл можна зберегти.', save_);
    else if (c === 'bad') say('Файл пошкоджений, тому не відкривається.', save_);
    else if (c === 'gone') say('Файл більше недоступний.');
    else if (c === 'pc') say('Цей файл поки лише на комп’ютері.');
    else if (c === 'password') say('Без пароля файл не відкрити.', again);
    else if (c === 'slow') say('Файл надто складний, тут він не відкривається.', save_);
    else say(you('Не вдалося завантажити файл. Перевір інтернет.', 'Не вдалося завантажити файл. Перевірте інтернет.'), again);
  }
  // файл із паролем: питаємо його тут, нікуди не записуємо
  function ask(me, wrong) {
    return new Promise(done => {
      if (S !== me) return done(null); const f = make('form'), i = make('input'); i.type = 'password'; i.autocomplete = 'off'; i.placeholder = 'Пароль до файлу'; i.setAttribute('aria-label', 'Пароль до файлу');
      const b = make('button', 'pv-act', 'Відкрити'); f.append(i, b); f.onsubmit = e => { e.preventDefault(); if (!i.value) return; i.blur(); hush(); turn(true); done(i.value); };
      turn(false); say(wrong ? 'Пароль не підійшов. ' + you('Спробуй ще раз.', 'Спробуйте ще раз.') : 'Файл захищено паролем.', f); me.unask = () => done(null); if (!phone()) i.focus();
    });
  }

  /* ---------- зберегти або надіслати файл ---------- */
  let toastT = 0;
  function toast(t) { say(t); clearTimeout(toastT); toastT = setTimeout(() => { if (msg.childElementCount === 1) hush(); }, 3200); }
  async function save() {
    const me = S; if (!me || me.saving) return; me.saving = true; sendB.classList.add('pv-wait');
    try {
      const name = (String(me.src.name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim() || 'document').replace(/(\.pdf)?$/i, '.pdf'), link = (href, off) => { const a = make('a'); a.href = href; a.download = name; document.body.append(a); a.click(); a.remove(); if (off) setTimeout(() => URL.revokeObjectURL(href), 60000); };
      if (!phone() && me.src.href) return void link(me.src.href);
      if (!me.file) me.file = await me.src.file();
      if (!me.blob && me.doc && !me.file.here && me.file.pour && await me.doc.whole) me.blob = await me.doc.data();  // файл щойно прийшов потоком: удруге не завантажуємо
      if (!me.blob) { me.blob = await me.file.all((a, b) => { if (S === me && b) { me.got = a / b; label(); } }); me.got = 0; }
      if (S !== me) return; label(); const f = new File([me.blob], name, { type: 'application/pdf' });
      if (phone() && navigator.canShare && navigator.canShare({ files: [f] })) {
        try { await navigator.share({ files: [f] }); return; }
        catch (e) { if (e && e.name === 'AbortError') return; if (e && e.name === 'NotAllowedError') { if (S === me) toast(you('Файл готовий. Натисни кнопку ще раз.', 'Файл готовий. Натисніть кнопку ще раз.')); return; } }  // поки файл вантажився, телефон забув про дотик
      }
      link(URL.createObjectURL(f), true);
    } catch (e) { if (S === me) { me.got = 0; label(); toast(you('Не вдалося завантажити файл. Спробуй ще раз.', 'Не вдалося завантажити файл. Спробуйте ще раз.')); } }
    finally { me.saving = false; sendB.classList.remove('pv-wait'); }
  }

  /* ---------- відкрити: обкладинка виростає з картки в першу сторінку; закрити: сторінка повертається в картку ---------- */
  async function start(me) {
    try {
      if (!me.file) me.file = await me.src.file(); if (S !== me) return;
      const doc = await PdfDoc.open(me.file, { progress: (a, b) => { if (S === me) { me.got = b ? a / b : 0; label(); } }, password: wrong => ask(me, wrong), lost: e => trouble(me, e), flow: (a, b) => { const was = Math.floor(me.got * 100); me.got = a < b ? a / b : 0; if (S === me && Math.floor(me.got * 100) !== was) label(); } });
      if (S !== me) { doc.close(); return; }
      const old = me.doc; me.doc = doc;
      if (doc.flows()) doc.whole.then(ok => {  // решта файлу ще тече: поруч із номером сторінки видно, скільки вже прийшло
        if (S !== me || me.doc !== doc) return; me.got = 0; label(); if (ok && me.file.keep) return doc.data().then(me.file.keep);  // уже тут увесь: наступного разу відкриється одразу
      }).catch(() => {}); else me.got = 0; box.classList.remove('pv-dim'); if (old) old.close(); if (job) job.t.stop(); for (const p of P) p.fail = 0; count(doc.n); label(); for (const p of P) if (!p.cv) p.el.classList.add('pv-load'); sizes(me); plan();
    } catch (e) { trouble(me, e); }
  }
  const good = c => c && c.w > 2 && c.h > 2 && c.x < W && c.y < H && c.x + c.w > 0 && c.y + c.h > 0;  // картку видно: є куди летіти
  async function open(src) {
    if (S) return; build(); const me = S = { src, doc: null, file: null, blob: null, got: 0, t: -1e9 }; box.hidden = false; box.className = 'pv-busy' + (src.pic ? '' : ' pv-dim'); tell(); hush(); size(); z = 1; live = null; g = null; later = []; still = true; state = 'open'; view.style.transform = ''; view.style.touchAction = 'pan-y';
    pin.textContent = ''; P = []; count(Math.max(1, src.pages || 1)); view.scrollTop = view.scrollLeft = lastY = 0; label(); for (const p of P) p.el.classList.add('pv-load'); const p0 = P[0], one = p0.el; if (src.pic) { one.style.backgroundImage = `url("${src.pic}")`; one.classList.remove('pv-load'); }
    bg.style.opacity = 0; pin.style.visibility = 'hidden'; start(me);
    if (src.pic) { const im = new Image(); im.src = src.pic; await Promise.race([im.decode().catch(() => {}), nap(160)]); if (S !== me) return; }
    pin.style.visibility = ''; bg.style.opacity = 1; const c = src.rect(); src.lift(true); view.focus({ preventScroll: true });
    if (!calm) {
      const o = { duration: 470, easing: EASE, fill: 'backwards' }, k = c.w / p0.w, cut = Math.max(0, p0.h - c.h / k);
      anims = [good(c) ? one.animate([{ transform: `translate(${c.x - p0.x}px,${c.y - p0.y}px) scale(${k})`, clipPath: `inset(0px 0px ${cut}px 0px round ${c.r / k}px)` }, { transform: 'none', clipPath: `inset(0px 0px 0px 0px round ${RAD * U}px)` }], o) : one.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], o),
        bg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 330, easing: 'ease-out' }), ...P.slice(1, 5).map((p, i) => p.el.animate([{ opacity: 0, transform: `translateY(${(70 + 30 * Math.min(i, 2)) * U}px)` }, { opacity: 1, transform: 'none' }], { ...o, delay: 70 }))];
      await Promise.all(anims.map(a => a.finished)).catch(() => {}); if (S !== me) return;
    }
    anims = []; if (state === 'open') state = ''; box.classList.remove('pv-busy'); if (calm) S.t = performance.now(); soon(0);
  }
  async function close() {
    if (!S || state === 'close') return; if (state === 'open') for (const a of anims) a.finish(); state = 'close'; cancelAnimationFrame(raf); raf = 0; stop = null; g = null; clearTimeout(tapOne); clearTimeout(quietT); tapAt = null; box.classList.add('pv-busy'); hush(); if (box.contains(document.activeElement)) document.activeElement.blur();
    const me = S, src = me.src, i = page(), p = P[i], r = place(p.el), c = src.rect(), dark = +getComputedStyle(bg).opacity; if (me.unask) me.unask(); if (job) job.t.stop();
    if (!calm) {
      const o = { duration: 430, easing: EASE, fill: 'forwards' }, list = [bg.animate([{ opacity: dark }, { opacity: 0 }], { duration: 330, easing: 'ease-out', fill: 'forwards' })]; let fly = null;
      if (good(c)) {
        fly = make('div', 'pv-fly'); const k = c.w / r.w, cut = Math.max(0, r.h - c.h / k), im = new Image(); fly.style.width = r.w + 'px'; fly.style.height = r.h + 'px'; if (p.cv) fly.append(p.cv); im.alt = ''; if (src.pic) { im.src = src.pic; fly.append(im); } box.append(fly); p.el.style.visibility = 'hidden';
        list.push(fly.animate([{ transform: `translate(${r.x}px,${r.y}px)`, clipPath: `inset(0px 0px 0px 0px round ${RAD * U * z}px)` }, { transform: `translate(${c.x}px,${c.y}px) scale(${k})`, clipPath: `inset(0px 0px ${cut}px 0px round ${c.r / k}px)` }], o), im.animate([{ opacity: i || !p.cv ? 0 : 1 }, { opacity: 1 }], { duration: 220, fill: 'both' }), view.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, fill: 'forwards' }));
      } else list.push(view.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' }));
      await Promise.all(list.map(a => a.finished)).catch(() => {}); src.lift(false); if (fly) { fly.querySelectorAll('canvas').forEach(canvas); fly.remove(); }
    } else src.lift(false);
    for (const e of [view, bg]) for (const a of e.getAnimations()) a.cancel(); box.hidden = true; view.style.transform = pin.style.transform = '';
    const doc = me.doc; S = null; for (const q of P) { canvas(q.cv); if (q.det) canvas(q.det.cv); } pin.textContent = ''; P = []; B = live = null; z = 1; state = ''; job = null; if (doc) doc.close(); tell(); if (src.back) src.back();
  }

  /* ---------- шар і його дотики, миша, клавіші ---------- */
  function build() {
    if (box) return; box = make('div'); box.id = 'pv'; box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'PDF на весь екран');
    box.innerHTML = '<div class="pv-bg"></div><div class="pv-sc" tabindex="-1"><div class="pv-in"></div></div><div class="pv-ui"><span class="pv-b pv-n"></span><span class="pv-gap"></span>'
      + btn('pv-b pv-i pv-s', 'Зберегти або надіслати файл', 'M12 15V3.5M7.5 7.5 12 3l4.5 4.5M6 11.5H5A1.5 1.5 0 0 0 3.5 13v6.5A1.5 1.5 0 0 0 5 21h14a1.5 1.5 0 0 0 1.5-1.5V13a1.5 1.5 0 0 0-1.5-1.5h-1') + btn('pv-b pv-i pv-x', 'Закрити PDF', 'M6 6l12 12M18 6 6 18') + '</div><div class="pv-msg" role="alert" hidden></div><i class="pv-sat"></i>';
    document.body.append(box); const $ = s => box.querySelector(s); bg = $('.pv-bg'); view = $('.pv-sc'); pin = $('.pv-in'); num = $('.pv-n'); msg = $('.pv-msg'); sat = $('.pv-sat'); sendB = $('.pv-s'); $('.pv-x').onclick = () => close(); sendB.onclick = () => save();
    // дотики до файлу не доходять до сторінки під ним: там ніщо не гортається й не оновлюється
    const all = e => { const b = box.getBoundingClientRect(); return [...e.touches].map(t => ({ id: t.identifier, x: t.clientX - b.left, y: t.clientY - b.top })); }, own = e => e.target.closest('.pv-ui button,.pv-msg') && e.touches.length < 2 && !g;
    box.addEventListener('touchstart', e => { e.stopPropagation(); if (own(e)) return; if (e.touches.length > 1 && e.cancelable) e.preventDefault(); down(all(e), when(e), e.target.closest('.pv-a')); }, { passive: false });
    box.addEventListener('touchmove', e => { e.stopPropagation(); if (move(all(e), when(e)) && e.cancelable) e.preventDefault(); }, { passive: false });
    box.addEventListener('touchend', e => { e.stopPropagation(); up(all(e), when(e)); }); box.addEventListener('touchcancel', e => { e.stopPropagation(); up(all(e), when(e), true); }); for (const t of ['gesturestart', 'gesturechange', 'contextmenu']) box.addEventListener(t, e => { if (!e.target.closest('.pv-a,input')) e.preventDefault(); });
    view.addEventListener('scroll', () => { if (!S || state) return; if (H === box.clientHeight) lastY = view.scrollTop; ran = performance.now(); label(); soon(); planSoon(); }, { passive: true });
    const mouse = e => { const b = box.getBoundingClientRect(); return [{ id: -1, x: e.clientX - b.left, y: e.clientY - b.top }]; };
    let byMouse = false;  // подвійний дотик пальцем браузер теж називає подвійним клацанням, а його ми вже порахували
    box.addEventListener('pointerdown', e => { byMouse = e.pointerType === 'mouse'; if (!byMouse || e.button || e.target.closest('button,a,.pv-msg')) return; down(mouse(e), when(e)); if (g) { g.hand = true; try { box.setPointerCapture(e.pointerId); } catch (_) {} } });
    box.addEventListener('pointermove', e => { if (g && g.id === -1) move(mouse(e), when(e)); }); for (const t of ['pointerup', 'pointercancel']) box.addEventListener(t, e => { if (g && g.id === -1) up([], when(e)); });
    box.addEventListener('dblclick', e => { if (S && !state && byMouse && !e.target.closest('button,a,.pv-msg')) zoomAt(mouse(e)[0]); });
    // коліщатко гортає сторінки, разом із Ctrl (або щипком на тачпаді) наближує
    box.addEventListener('wheel', e => { e.stopPropagation(); if (!e.ctrlKey) return; e.preventDefault(); if (!S || state || g) return; halt(); const c = mouse(e)[0], q = under(c), k = clamp(z * Math.exp(-e.deltaY * .012), 1, MAX); set(k, clamp(q.x * k - c.x, 0, W * k - W), clamp(q.y * k - c.y, 0, B.full * k - H)); }, { passive: false });
    addEventListener('keydown', e => { if (S && e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } }, true);
    // екран повернули: розкладаємо заново, а те, що було посередині екрана, там і лишається
    new ResizeObserver(() => {
      if (!S || box.hidden || state === 'close' || (W === box.clientWidth && H === box.clientHeight)) return; const y = lastY, c = (y + H / 2) / z, i = at(c), k = (c - P[i].y) / P[i].h;
      size(); cancelAnimationFrame(raf); raf = 0; stop = null; g = null; box.classList.remove('pv-drop', 'pv-held'); drop(0, 0); measure(); set(z, view.scrollLeft, y < 2 ? 0 : (P[i].y + P[i].h * k) * z - H / 2);
    }).observe(box);
  }
  return { open, close, on: () => !!S, state: () => S && { name: S.src.name, page: page(), n: P.length, z: now().k, busy: !!state || !!raf, m: g ? g.m : '', x: Math.round(view.scrollLeft), y: Math.round(view.scrollTop), full: Math.round(B.full * z), drawn: P.map((p, i) => p.cv ? i : -1).filter(i => i >= 0), sharp: P.map((p, i) => p.det ? i : -1).filter(i => i >= 0), ready: !!S.doc, job: !!job, msg: msg.hidden ? '' : msg.firstChild.textContent, ratios: P.slice(0, 60).map(p => +p.r.toFixed(3)) } };
})();
