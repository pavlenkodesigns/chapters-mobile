/* Rozdily: нове фото проявляється, поки надсилається (2.21.0, макет «Rozdily из жидкого стекла» 30.12.2026).
   Крізь матовий шар спершу проступають сріблясті тіні, далі холодні барви, останніми теплі; наприкінці по фото пробігає блиск.
   Це лише шар поверх звичайного фото стрічки: саме фото на місці одразу, шар розчиняється й зникає. Швидкість — від справжньої
   відправки, але не довше LONG: фото не чекає на повільний інтернет. Стрічку за цей час перемальовують двічі-тричі (у черзі →
   надсилається → надіслано), тому шар пам’ятаємо за записом і переносимо на нову картку.
   Рахуємо самі, без відеокарти: зменшене фото й готові таблиці кольорів, кілька мілісекунд на кадр */
(function () {
'use strict';
const SIDE = 400, LEVELS = 64, QUICK = 1700, LONG = 7000, FRESH = 60000, LATE = 4000;  // довша сторона шару; щаблів прояву; найшвидше й найдовше, мс; скільки запис вважаємо щойно доданим; скільки чекаємо, поки його картку намалюють
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, lerp = (a, b, t) => a + (b - a) * t, step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const calm = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
const VEIL = [.475, .565, .56];  // колір матового шару

// таблиця: барва на фото (0…255) і щабель прояву → що видно
let table = null, mix = null;
function tables() {
  if (table) return; table = [0, 1, 2].map(() => new Uint8ClampedArray(LEVELS * 256)); mix = new Float32Array(LEVELS);
  for (let l = 0; l < LEVELS; l++) {
    const p = l / (LEVELS - 1), dye = [step(.03, .74, p), step(.06, .82, p), step(.11, .93, p)], veil = step(.12, .97, p), come = step(0, .42, p); mix[l] = step(.36, .98, p);
    for (let c = 0; c < 3; c++) for (let x = 0; x < 256; x++) table[c][l * 256 + x] = 255 * lerp(VEIL[c], Math.pow(Math.max(x / 255, .006), dye[c]) * lerp(VEIL[c], 1, veil), come);
  }
}
// проявник розтікся нерівно: плями й смуги
const hash = (x, y) => { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v); };
function spots(w, h) {
  const n = new Float32Array(w * h), q = 4, cw = Math.ceil(w / q) + 1, ch = Math.ceil(h / q) + 1, few = new Float32Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const a = x * q / w, b = y * q / w, e = Math.min(a, 1 - a, b, h / w - b);
    few[y * cw + x] = .42 * clamp(.52 * noise(a * 2.6 + 3, b * 2.6 + 3) + .28 * noise(a * 6.3 + 11, b * 6.3 + 11) + .2 * noise(a * 9 + 5, b * 1.1 + 5) + .22 * Math.exp(-Math.max(e, 0) * 22) - .08);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = x / q, j = y / q, a = i | 0, b = j | 0, k = b * cw + a; n[y * w + x] = lerp(lerp(few[k], few[k + 1], i - a), lerp(few[k + cw], few[k + cw + 1], i - a), j - b); }
  return n;
}

const live = new Map(); let raf = 0;  // запис → його шар
function start(key, img, how) {
  const d = { key, img, how, dev: 0, born: performance.now(), t0: 0, was: 0, drawn: -1, wraps: new Set(), box: document.createElement('div'), cv: document.createElement('canvas') };
  d.box.className = 'dv'; d.box.setAttribute('aria-hidden', 'true'); d.shine = document.createElement('i'); d.box.append(d.cv, d.shine); live.set(key, d);
  // розмір фото відомий: одразу кладемо матовий шар. Саме фото читаємо, коли стрічка вже доїхала (read): велике фото займає телефон на мить
  const ready = () => {
    if (live.get(key) !== d || d.g) return; const W = img.naturalWidth, H = img.naturalHeight; if (!W) return stop(d);
    const k = Math.min(1, SIDE / Math.max(W, H)); d.W = W; d.H = H; d.w = d.cv.width = Math.max(2, Math.round(W * k)); d.h = d.cv.height = Math.max(2, Math.round(H * k)); d.g = d.cv.getContext('2d', { willReadFrequently: true });
    d.g.fillStyle = `rgb(${VEIL.map(x => Math.round(x * 255))})`; d.g.fillRect(0, 0, d.w, d.h); d.seen = performance.now(); d.box.classList.add('on'); go();
  };
  const safe = () => { try { ready(); } catch (_) { stop(d); } };
  if (img.complete && img.naturalWidth) safe(); else { img.addEventListener('load', safe, { once: true }); img.addEventListener('error', () => stop(d), { once: true }); }
  return live.get(key);
}
const go = () => { if (!raf) raf = requestAnimationFrame(tick); };
function read(d) {
  tables(); d.g.imageSmoothingQuality = 'high'; d.g.drawImage(d.img, 0, 0, d.w, d.h); d.src = d.g.getImageData(0, 0, d.w, d.h).data; d.out = d.g.createImageData(d.w, d.h); d.n = spots(d.w, d.h); d.img = null;
  paint(d); d.t0 = d.was = performance.now(); d.wraps.forEach(w => w.classList.remove('dv-wait'));
}
/* Той самий запис може стояти на двох вкладках одразу («Хронологія» і «День»), і приховану теж перемальовують: шар лежить на тій картці, яку видно */
const shown = w => w && w.isConnected && w.offsetWidth > 0;
function place(d) { if (shown(d.wrap)) return; const w = [...d.wraps].reverse().find(shown); if (w) put(d, w); }
function put(d, w) { d.wrap = w; if (d.over) d.box.style.setProperty('--dv-at', d.over - performance.now() + 'ms'); w.append(d.box); if (lead && lead.key === d.key) lead.wrap = w; }
function stop(d) { live.delete(d.key); d.box.remove(); d.wraps.forEach(w => w.classList.remove('dv-wait')); d.src = d.out = d.n = d.img = null; if (lead && lead.key === d.key && lead.until === Infinity) lead = null; }

/* Запис стоїть за часом, після попередніх записів дня, тож нерідко опиняється нижче екрана. Поки фото проявляється, стрічка на телефоні
   плавно підводиться до нього й тримає на місці, хоч її за цей час і перемальовують. Торкнулися чи прокрутили — далі не втручаємося.
   Запис на інший день стрічку не рухає: про нього каже рядок унизу.
   На комп’ютері до нового запису веде сам застосунок (wide.js, saved) */
let lead = null;  // { key, wrap — рамка фото; from і to — де фото на екрані; ms — скільки їхати, at — скільки вже їдемо; until, seen }
function steer(now) {
  const l = lead, began = l.ms != null, r = shown(l.wrap) ? l.wrap.getBoundingClientRect() : null;
  // картки не видно: її ще не намальовано або саме перемальовують — чекаємо; перейшли на іншу вкладку — теж не втручаємося
  if (now >= l.until || ((!r || !r.height) && (now - l.seen > (began ? 1500 : LATE) || (began && !r && l.wrap.isConnected)))) { lead = null; return; } if (!r || !r.height) return; l.seen = now;
  if (!began) {  // над меню внизу ще рядок «Збережено в архів»: фото має стати над ним
    const a = document.querySelector('#top').getBoundingClientRect().bottom, z = document.querySelector('#bottom-nav').getBoundingClientRect().top - 64, to = r.top >= a + 8 && r.bottom <= z ? r.top : a + Math.max(48, (z - a - r.height) / 2);
    if (Math.abs(to - r.top) > 8 * innerHeight) { lead = null; return; } Object.assign(l, { from: r.top, to, at: 0, was: now, ms: to === r.top ? 0 : clamp(Math.abs(to - r.top) * .9, 380, 750) });
  }
  l.at += Math.min(34, now - l.was); l.was = now; const off = r.top - lerp(l.from, l.to, l.ms ? step(0, l.ms, l.at) : 1); if (Math.abs(off) >= 1) scrollBy({ top: off, behavior: 'instant' });
}
for (const n of ['touchstart', 'wheel', 'mousedown', 'keydown']) addEventListener(n, () => { lead = null; }, { capture: true, passive: true });
function paint(d) {
  if (Math.abs(d.dev - d.drawn) < .004) return; d.drawn = d.dev;
  const s = d.src, o = d.out.data, n = d.n, k = d.dev * 1.42, [R, G, B] = table;
  for (let i = 0, p = 0; p < n.length; p++, i += 4) {
    let l = ((k - n[p]) * (LEVELS - 1)) | 0; l = l < 0 ? 0 : l > LEVELS - 1 ? LEVELS - 1 : l; const r = s[i], g = s[i + 1], b = s[i + 2], y = .3 * r + .59 * g + .11 * b, m = mix[l], a = l << 8;
    o[i] = R[a + (y + (r - y) * m | 0)]; o[i + 1] = G[a + (y + (g - y) * m | 0)]; o[i + 2] = B[a + (y + (b - y) * m | 0)]; o[i + 3] = 255;
  }
  d.g.putImageData(d.out, 0, 0);
}
function tick(now) {
  raf = 0; let busy = false; live.forEach(place); if (lead) { steer(now); busy = !!lead; }
  for (const d of [...live.values()]) {
    if (!d.g) continue; busy = true; if (d.over) continue;
    if (!d.box.isConnected && now - d.seen > 1500) { stop(d); continue; }  // картку прибрали з екрана
    if (d.box.isConnected) d.seen = now;
    if (!d.src) {  // проявлятися починає, коли фото вже видно й стрічка до нього доїхала
      const l = lead && lead.key === d.key ? lead : null; if (l ? l.ms != null && l.at >= l.ms : shown(d.wrap) || now - d.born > LATE) try { read(d); } catch (_) { stop(d); } continue;
    }
    const dt = Math.min(100, now - d.was); d.was = now;
    const goal = clamp(Math.max(d.how(), (now - d.t0) / LONG)); d.dev = Math.min(1, d.dev + clamp((goal - d.dev) * (1 - Math.exp(-dt / 260)) + dt / 20000, 0, dt / QUICK));
    if (d.dev >= .995) d.dev = 1;
    try { paint(d); } catch (_) { stop(d); continue; }
    d.cv.style.opacity = (1 - step(.72, 1, d.dev)).toFixed(3); d.shine.style.opacity = (1 - step(.35, .9, d.dev)).toFixed(3);
    if (d.dev === 1) finish(d);
  }
  if (busy) raf = requestAnimationFrame(tick);
}
// фото готове: по ньому раз пробігає блиск, і шар зникає
function finish(d) { if (lead && lead.key === d.key) lead.until = performance.now() + 2500; d.over = performance.now(); d.src = d.out = d.n = null; d.cv.remove(); d.shine.remove(); d.box.classList.add('done'); d.box.addEventListener('animationend', () => stop(d), { once: true }); setTimeout(() => stop(d), 1500); }

/* Картку із щойно доданим фото намальовано. wrap — рамка фото, img — саме фото (з пам’яті пристрою), e — запис, state() — стан відправки
   (googleDriveProvider); here — підвести стрічку до цього фото. У записі з кількох фото проявляється перше: решта за ним, їх гортають убік */
function on(wrap, img, e, m, state, here) {
  const key = String(e.id); let d = live.get(key);
  if (m !== (e.media || []).find(x => x.kind === 'image')) return;
  if (!d) {
    const s = state(), at = Date.parse(e.updated_at || '');
    if (calm.matches || !(e.pending === 'queued' || e.pending === 'sending') || s.online === false || s.status !== 'ok' || !(Date.now() - at < FRESH) || seen.has(key)) return;
    seen.add(key); d = start(key, img, () => {  // частка відправленого; надіслано — коли так каже картка, коли черга порожня або коли надсилається вже інший запис
      const s = state(), q = s.sending; if (q && q.id === key && q.total) { d.began = true; return q.sent / q.total * .9; } return d.sent || d.began || !s.pending ? 1 : 0;
    }); if (!d) return;
    if (here) lead = { key, wrap, until: Infinity, seen: performance.now() };
  }
  // тут картку саме складають, а стрічка на мить порожня: розмірів не питаємо, інакше сторінка стрибне вгору. Видно картку чи ні — вирішить place
  d.sent = !(e.pending === 'queued' || e.pending === 'sending'); d.wraps.add(wrap); wrap.classList.add('dv-on'); if (d.img) wrap.classList.add('dv-wait'); if (!d.wrap || !d.wrap.isConnected) put(d, wrap);
  if (d.W && !img.naturalWidth) { img.width = d.W; img.height = d.H; }  // картку перемальовано: місце під фото лишається, поки воно відкривається знову
}
const seen = new Set();  // кожне фото проявляється один раз
window.CSDevelop = { on, live };
})();
