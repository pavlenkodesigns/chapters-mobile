/* Rozdily: анімація відкриття (2.16.0; за макетом від 25.12.2026, варіант 1: політ 0,6 секунди).
   Дотик до значка → буква R → повз пролітають дні → верхнє фото «Хронології» стає на своє місце (у нової людини — знак на екрані входу).
   Це лише анімація завантаження: на самій сторінці нічого не змінюється, відкривається те саме, що й без неї.
   Файл працює двічі. На сторінці: заставка, дата, верхнє фото, шапка й меню (їх рухає сам браузер). В окремому потоці (Worker):
   тунель із фото, який малює відеокарта. Тому завантаження застосунку політ не смикає.
   Старий телефон (iPhone до iOS 17), «Зменшення руху» в налаштуваннях телефона або будь-яка помилка — сторінка просто проявляється.
   З 2.21.0 той самий політ відкриває і розділ за посиланням (c.html): функція link нижче. */
(function () {
'use strict';
const LEN = 600, DEEP = 8, N = 91;          // тривалість польоту, мс; довжина тунелю; скільки днів пролітає
const T = 192, COLS = 10, MIN = 16;         // сторона маленького фото в листі; фото в ряду; скільки треба своїх, щоб летіли вони, а не готові
const SHUT = 8.5, SIDE = .5, TILT = 2.399;  // «витримка» кадру, мс (змаз від руху); сторона фото в частках ширини екрана; крок спіралі
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, lerp = (a, b, t) => a + (b - a) * t;
const seg = (t, a, b) => clamp((t - a) / (b - a)), smooth = t => t * t * (3 - 2 * t), out = t => 1 - (1 - t) ** 3;
const nap = ms => new Promise(r => setTimeout(r, ms));
// шлях камери: швидкий розгін, рівний хід, м’яка зупинка
const PATH = (() => { const v = u => (.25 + .75 * smooth(clamp(u / .16))) * (u < .42 ? 1 : (1 - (u - .42) / .58) ** 2), a = [0]; for (let i = 0; i < 240; i++) a.push(a[i] + v((i + .5) / 240)); return a.map(x => x / a[240]); })();
const path = u => { u = clamp(u) * 240; const i = Math.min(u | 0, 239); return lerp(PATH[i], PATH[i + 1], u - i); };
// де стоїть кожен день: останній тиждень просторіший, щоб його дні було видно окремо
const STEP = (() => { const a = [0]; for (let j = 1; j < N; j++) { const r = N - j; a.push(a[j - 1] + (r < 8 ? 3.2 - r * .3 : 1)); } return a.map(x => x / a[N - 1]); })();
// котрий за рахунком день саме пролітає
const dayAt = p => { const c = p * DEEP / (DEEP - .85); if (c >= 1) return p * DEEP > DEEP - .5 ? N : N - 1; let i = 0; while (i < N - 1 && STEP[i + 1] <= c) i++; return i; };
// куди дивиться камера: від середини екрана до місця верхнього фото
const eye = (u, p) => { const k = smooth(seg(u, .04, .7)); return [lerp(p.W / 2, p.X, k), lerp(p.H / 2, p.Y, k)]; };
/* Продовження входу (2.17.0, googleDriveProvider.js, frameToken): у невидиму рамку Google повернув новий ключ. Віддаємо його сторінці,
   яка просила (лише своїй адресі), а сам застосунок у рамці не запускаємо */
function handed() {
  if (window.parent === window || !/[#&]state=/.test(location.hash)) return false;
  window.parent.postMessage({ gd: location.hash.slice(1) }, location.origin); window.stop(); return true;
}
if (typeof document === 'undefined') worker(); else if (document.documentElement.dataset.fly === 'link') link(); else if (!handed()) page();

/* ================= окремий потік: тунель і лист зі своїх фото ================= */
function worker() {
  const SPOT = Array.from({ length: N }, (_, j) => { const an = j * TILT + 1.1, r = .7 + .3 * ((j * 7919 % 97) / 97); return [Math.cos(an) * r * .95, Math.sin(an) * r * 1.2]; });
  let gl = null, cv = null, loc = {}, data = null, run = null, frames = 0, slow = 0, prev = 0, give = null;

  // --- сховище: один запис «days» — лист фото й список, з якого дня яке. Окрема база, щоб не чіпати базу застосунку
  const base = () => new Promise((res, rej) => { const r = indexedDB.open('rozdily-fly', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => res(r.result); r.onerror = r.onblocked = () => rej(r.error || new Error('idb')); });
  const store = async (mode, fn) => { const d = await base(); try { return await new Promise((res, rej) => { const t = d.transaction('s', mode), q = fn(t.objectStore('s')); t.oncomplete = () => res(q && q.result); t.onerror = t.onabort = () => rej(t.error || new Error('idb')); }); } finally { d.close(); } };
  const readDays = async () => { const r = await store('readonly', s => s.get('days')); return r && r.v === 1 && r.blob && Array.isArray(r.tiles) ? r : null; };
  const bitmap = b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(() => createImageBitmap(b));

  async function sheet(m) {
    if (m.own) try {
      const r = await Promise.race([readDays(), nap(600)]), gone = new Set(m.gone || []), tiles = r ? r.tiles.filter(t => !gone.has(t.id)) : [];
      if (tiles.length >= MIN) return { img: await bitmap(r.blob), tiles };
    } catch (e) {}  // своїх ще немає або лист зіпсований: летять готові
    const r = await fetch(m.stock); if (!r.ok) throw new Error('sheet ' + r.status);
    return { img: await bitmap(await r.blob()), tiles: null };
  }
  function program() {
    const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; }, pr = gl.createProgram();
    const vs = sh(gl.VERTEX_SHADER, `#version 300 es
layout(location=0) in vec2 q; layout(location=1) in vec4 a; layout(location=2) in vec3 b;
uniform vec2 V, R; uniform float S, A; out vec2 p; flat out vec4 fa; flat out vec3 fb;
void main() {
  vec2 c0 = V + a.xy * A * a.z, c1 = V + a.xy * A * a.w; float h0 = S * a.z * .5 + 1.5, h1 = S * a.w * .5 + 1.5;
  p = mix(min(c0 - h0, c1 - h1), max(c0 + h0, c1 + h1), q); fa = a; fb = b; gl_Position = vec4(p.x / R.x * 2. - 1., 1. - p.y / R.y * 2., 0, 1);
}`), fs = sh(gl.FRAGMENT_SHADER, `#version 300 es
precision highp float;
uniform sampler2D pics; uniform vec2 V, G; uniform float S, A; in vec2 p; flat in vec4 fa; flat in vec3 fb; out vec4 o;
void main() {
  float g = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715)))), move = length(fa.xy) * A * (fa.w - fa.z);
  int n = int(clamp(ceil(move / 5.), 1., 16.)); vec4 s = vec4(0); vec2 cell = vec2(mod(fb.x, G.x), floor(fb.x / G.x));
  for (int i = 0; i < 16; i++) {
    if (i >= n) break; float k = n == 1 ? fa.w : mix(fa.z, fa.w, (float(i) + g) / float(n)), z = S * k; vec2 u = (p - V - fa.xy * A * k) / z, d = abs(u) - .35;
    float m = clamp(.5 - (length(max(d, 0.)) + min(max(d.x, d.y), 0.) - .15) * z, 0., 1.);
    if (m > 0.) { float l = clamp(log2(${T}. / z), 0., 4.), e = .5 * exp2(ceil(l)) / ${T}.; s += vec4(textureLod(pics, (cell + clamp(u + .5, e, 1. - e)) / G, l).rgb, 1) * m; }
  }
  s /= float(n); o = vec4(s.rgb * fb.y, s.a) * fb.z;
}`);
    gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('gl ' + (gl.getShaderInfoLog(vs) || gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(pr) || ''));
    gl.useProgram(pr); for (const n of ['V', 'R', 'S', 'A', 'G']) loc[n] = gl.getUniformLocation(pr, n);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    data = new Float32Array(N * 7); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    for (const [i, n, o] of [[1, 4, 0], [2, 3, 16]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 28, o); gl.vertexAttribDivisor(i, 1); }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.clearColor(0, 0, 0, 0);
  }
  function texture(img) {
    const w = img.width, h = img.height; gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D, 5, gl.RGBA8, w, h); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.uniform2f(loc.G, COLS, Math.round(h / T)); if (img.close) img.close();
  }
  // які дні видно в цьому кадрі: де були на початку «витримки» (k0) і де в кінці (k1); k — у скільки разів ближче, ніж на своєму місці
  function seen(u, p) {
    const cam = path(u) * DEEP, was = path(u - SHUT / LEN) * DEEP, S = p.B * SIDE, [vx, vy] = eye(u, p), come = seg(u, 0, .12), r = [];
    for (let j = N - 1; j >= 0; j--) {
      const z = .92 + STEP[j] * (DEEP - .85), d1 = z - cam, d0 = z - was; if (d0 < .37) continue;
      const k1 = 1 / Math.max(d1, .36), k0 = 1 / d0, [ax, ay] = SPOT[j];
      const off = k => { const x = vx + ax * p.B * k, y = vy + ay * p.B * k, h = S * k / 2; return x + h < 0 || x - h > p.W || y + h < 0 || y - h > p.C; }; if (off(k0) && off(k1)) continue;
      r.push(ax, ay, k0, k1, p.slots[j], clamp(1.3 - Math.max(d1, 0) / (DEEP * .86)), come * seg(d1, .3, .62));
    }
    return r;
  }
  function draw(u, p) {
    const w = Math.round(p.W * p.D), h = Math.round(p.C * p.D); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT); if (u >= .84) return;
    const r = seen(u, p), n = r.length / 7; if (!n) return; data.set(r); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, r.length);
    const [vx, vy] = eye(u, p); gl.uniform2f(loc.V, vx * p.D, vy * p.D); gl.uniform2f(loc.R, w, h); gl.uniform1f(loc.S, p.B * SIDE * p.D); gl.uniform1f(loc.A, p.B * p.D);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }
  async function prepare(m) {
    const pics = m.later ? new Promise(r => { give = r; }) : sheet(m); pics.catch(() => {});  // лист читаємо, поки відеокарта готує програму; розділ за посиланням (later) передає свій пізніше
    cv = m.cv; cv.width = Math.round(m.p.W * m.p.D); cv.height = Math.round(m.p.C * m.p.D);
    gl = cv.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' }); if (!gl) throw new Error('no webgl2');
    cv.addEventListener('webglcontextlost', () => { if (!gl) return; gl = run = null; self.postMessage({ fail: 'context lost' }); });  // gl = null — самі відпустили відеокарту після польоту
    program(); const s = await pics; if (!gl) return; texture(s.img);
    // пробний кадр посеред польоту: саме на першому відеокарта думає найдовше. Людина його не бачить (одразу стираємо).
    // Заодно дивимося на середній рядок: якщо фото на ньому немає, відеокарта малює не те, і краще відкритися без польоту
    const w = cv.width, px = new Uint8Array(w * 4), ids = s.tiles ? s.tiles.map(t => t.i) : Array.from({ length: 60 }, (_, i) => i); let lit = 0;
    draw(.3, Object.assign({ X: m.p.W / 2, Y: m.p.H / 2, slots: Array.from({ length: N }, (_, j) => ids[j % ids.length]) }, m.p));
    gl.readPixels(0, cv.height >> 1, w, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.clear(gl.COLOR_BUFFER_BIT);
    for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] > 30) lit++;
    if (lit < w / 50) throw new Error('blank ' + lit);
    self.postMessage({ ready: 1, tiles: s.tiles && s.tiles.map(t => ({ d: t.d, i: t.i })) });
  }
  function step(ts) {
    if (!run || !gl) return; const at = performance.now(), n = Math.abs(ts - at) < 60 ? ts : at, t = run.t + (n - run.at) * run.rate;
    if (prev && n - prev > 25) slow++; prev = n;
    if (t < 0) return requestAnimationFrame(step);
    const u = t / LEN; draw(Math.min(u, 1), run.p); frames++;
    if (u < .84) requestAnimationFrame(step); else { run = null; self.postMessage({ end: 1, frames, slow }); }
  }
  const here = abs => abs - performance.timeOrigin;  // спільний час сторінки й цього потоку

  // --- лист зі своїх фото: складаємо у спокійну хвилину, вже після відкриття
  let book = null;
  async function openBook() {
    if (book) return book;
    const r = await readDays().catch(() => null), c = new OffscreenCanvas(COLS * T, Math.ceil(N / COLS) * T), g = c.getContext('2d', { alpha: false }); g.imageSmoothingQuality = 'high';
    if (r) try { const im = await createImageBitmap(r.blob); g.drawImage(im, 0, 0); im.close(); } catch (e) { r.tiles = []; }
    return book = { c, g, tiles: r ? r.tiles : [], none: (r && r.none) || {} };
  }
  async function addTile(t) {
    const b = await openBook(), im = await createImageBitmap(t.blob), s = Math.min(im.width, im.height), used = new Set(b.tiles.map(x => x.i));
    let i = 0; while (used.has(i)) i++; if (i >= N) { im.close(); return false; }
    b.g.drawImage(im, (im.width - s) / 2, (im.height - s) * .4, s, s, i % COLS * T, (i / COLS | 0) * T, T, T); im.close(); b.tiles.push({ d: t.d, id: t.id, n: t.n, i }); return true;
  }
  async function saveBook() { const b = await openBook(), blob = await b.c.convertToBlob({ type: 'image/jpeg', quality: .82 }); await store('readwrite', s => s.put({ v: 1, blob, tiles: b.tiles, none: b.none }, 'days')); return { n: b.tiles.length, size: blob.size }; }
  const JOBS = {
    async list() { const b = await openBook(); return { tiles: b.tiles, none: b.none }; },
    async keep(m) { const b = await openBook(), k = new Set(m.keys); b.tiles = b.tiles.filter(t => k.has(t.d + '|' + t.id + '|' + t.n)); return b.tiles.length; },
    async add(m) { let n = 0; for (const t of m.tiles) if (await addTile(t).catch(() => false)) n++; return n; },
    async none(m) { (await openBook()).none = m.none; },
    save: saveBook
  };
  self.onmessage = async e => {
    const m = e.data;
    try {
      if (m.cv) await prepare(m);
      else if (m.sheet) give({ img: m.sheet, tiles: Array.from({ length: m.n }, (_, i) => ({ i })) });
      else if (m.go) { run = { t: 0, at: here(m.go), rate: 1, p: m.p }; frames = slow = prev = 0; requestAnimationFrame(step); }
      else if (m.skip) { if (run) { const n = here(m.skip); run.t += (n - run.at) * run.rate; run.at = n; run.rate = m.rate; } }
      else if (m.free) { run = null; if (gl) { const x = gl.getExtension('WEBGL_lose_context'), g = gl; gl = null; if (x && g) x.loseContext(); } }
      else if (m.job) self.postMessage({ id: m.id, res: await JOBS[m.job](m) });
    } catch (x) { self.postMessage(m.job ? { id: m.id, err: String(x && x.message || x) } : { fail: String(x && x.message || x).slice(0, 200) }); }
  };
}

/* ================= розділ за посиланням (2.21.0) =================
   Сторінка c.html. Поки розділ завантажується, видно ту саму заставку з буквою R. Далі повз пролітають маленькі знімки самого розділу,
   від останнього дня до першого, і обкладинка стає на своє місце. Фото й обкладинку дає link-view.js, на самій сторінці нічого не
   змінюється. Політ лише там, де він не затримує: мало фото, обкладинка довго йде, старий телефон, «Зменшення руху», сторінку
   відновлено посередині — розділ просто проявляється */
function link() {
  const doc = document, root = doc.documentElement, $ = s => doc.querySelector(s), now = () => performance.now(), ME = doc.currentScript.src;
  const MON = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
  const FEW = 5, WAIT = 2600;               // скільки різних знімків треба для польоту; скільки щонайбільше чекаємо після вмісту розділу, мс
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, info = { how: '', why: '' };
  let state = 'wait', gpu = 'wait', work = null, cv = null, day = null, pic = null, films = [], days = [], T0 = 0, end = 0, timer = 0, hurry = false, rate = 1, skipT = 0, skipAt = 0, shown = -1, landed;
  const over = new Promise(r => { landed = r; }), can = () => gpu !== 'no' && !hurry && state === 'wait';
  function no(why) { if (gpu === 'no') return; const was = gpu; gpu = 'no'; info.why = info.why || why; if (state === 'go' && was === 'ok') land(); }

  // розміри — як у польоті на запуску: на телефоні все від ширини екрана, на великому екрані — від висоти вікна
  const fit = () => {
    const W = innerWidth, H = Math.max(innerHeight, root.clientHeight), B = W <= 480 ? W : clamp(H * .6, 360, 620), D = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2.4e6 / (W * H)));
    cv.style.height = '100lvh'; const C = clamp(cv.offsetHeight, H, H + 140); cv.style.width = W + 'px'; cv.style.height = C + 'px'; return { W, H, B, D, C };
  };
  // відеокарту готуємо одразу, поки вміст розділу ще в дорозі
  function raise() {
    if (!$('#fly-bg')) return no('gone');  // розділ не відкрився: на сторінці вже повідомлення, а не заставка
    if (calm) return no('calm');
    if (!(window.Worker && window.OffscreenCanvas && HTMLCanvasElement.prototype.transferControlToOffscreen && Element.prototype.animate)) return no('old');
    try { const n = performance.getEntriesByType('navigation')[0]; if (n && n.type === 'back_forward') return no('back'); } catch (e) {}
    if (navigator.connection && navigator.connection.saveData) return no('save');  // людина просила берегти інтернет
    try {
      cv = doc.createElement('canvas'); cv.id = 'fly-sky'; cv.className = 'fly'; cv.setAttribute('aria-hidden', 'true'); doc.body.append(cv);
      work = new Worker(ME); work.onerror = () => no('worker');
      work.onmessage = e => { const m = e.data; if (m.ready) { if (gpu === 'wait') gpu = 'ok'; } else if (m.end) { info.frames = m.frames; info.slow = m.slow; } else if (m.fail) no(m.fail); };
      const off = cv.transferControlToOffscreen(); work.postMessage({ cv: off, p: fit(), later: 1 }, [off]);
    } catch (e) { no('start ' + (e && e.message)); }
  }
  // маленькі квадрати — на один лист, лист — відеокарті
  async function hand(list) {
    const c = doc.createElement('canvas'), g = c.getContext('2d', { alpha: false }); c.width = COLS * T; c.height = Math.ceil(list.length / COLS) * T; g.imageSmoothingQuality = 'high';
    list.forEach((im, i) => { const w = im.naturalWidth, h = im.naturalHeight, s = Math.min(w, h); g.drawImage(im, (w - s) / 2, (h - s) * .4, s, s, i % COLS * T, (i / COLS | 0) * T, T, T); });
    const sheet = await createImageBitmap(c); info.pics = list.length; if (work) work.postMessage({ sheet, n: list.length }, [sheet]);
  }

  /* --- link-view.js уже склав сторінку під заставкою. cover — обіцянка, що обкладинка відкрилася (або її немає); pics() — обіцянки
     маленьких знімків за порядком розділу. Повертає обіцянку, що все скінчилося --- */
  async function show(cover, pics) {
    const t0 = now(), most = clamp(5200 - t0, 900, WAIT), got = []; let seen = 0, left = 0, n = 0, given = false;  // сторінка й так довго йшла — чекаємо менше
    cover.then(() => { seen = now(); });
    if (can()) pics().forEach((p, i) => { left++; p.then(im => { got[i] = im; n++; }, () => {}).then(() => { left--; }); });
    while (can() && now() - t0 < most && (left || n >= FEW)) {
      // обкладинка вже є, а кілька знімків ще йдуть: довго на них не чекаємо
      if (!given && (!left || (seen && n >= FEW && now() > Math.max(seen + 600, t0 + 1500)))) { given = true; hand(got.filter(Boolean)).catch(e => no('sheet ' + (e && e.message))); }
      if (seen && gpu === 'ok') break;
      await nap(16);
    }
    if (can() && !(seen && gpu === 'ok')) info.why = n < FEW ? 'few' : seen ? 'late' : 'cover';
    info.wait = Math.round(now() - t0);
    await Promise.race([new Promise(r => requestAnimationFrame(r)), (async () => { do await nap(800); while (doc.hidden); })()]);  // вкладка у тлі: чекаємо, поки її покажуть
    if (state !== 'wait') return over;
    try { if (can() && seen && gpu === 'ok' && scrollY < 5) fly(); else soft(); } catch (e) { info.why = String(e && e.message || e).slice(0, 120); land(); }
    return over;
  }
  function film(el, fn, ms) {
    if (!el) return; const k = [], n = 30; for (let i = 0; i <= n; i++) k.push(Object.assign({ offset: i / n }, fn(i / n)));
    const a = el.animate(k, { duration: ms || LEN, fill: 'both', easing: 'linear' }); films.push(a); return a;
  }
  function fly() {
    const p = fit(), U = p.B / 390, hero = $('header.hero'), img = hero && hero.classList.contains('img') ? hero.style.backgroundImage : '', text = hero && hero.querySelector('.in'), aim = (hero || doc.body).getBoundingClientRect();
    p.X = aim.left + aim.width / 2; p.Y = (Math.max(aim.top, 0) + Math.min(aim.bottom, p.H)) / 2;
    // останні знімки розділу — попереду, перші — біля самої обкладинки; коли їх менше, ніж місць, вони йдуть по колу
    const P = info.pics, hop = [7, 11, 13, 5, 3, 1].find(x => P % x) || 1; p.slots = Array.from({ length: N }, (_, j) => { const i = N - 1 - j; return i < P ? i : i * hop % P; });
    days = [...doc.querySelectorAll('section.day[id^="d-"]')].map(s => s.id.slice(2)).filter(s => /^\d{4}-\d\d-\d\d$/.test(s));
    if (days.length) { day = doc.createElement('div'); day.id = 'fly-day'; day.className = 'fly'; day.setAttribute('aria-hidden', 'true'); day.append(doc.createElement('b'), doc.createElement('span')); day.style.setProperty('--u', U + 'px'); doc.body.append(day); stamp(0); }
    // точна копія обкладинки летить, а справжня чекає на її місці. Обкладинка без фото — така сама картка, лише одного кольору
    const curb = innerWidth > 640 ? [36, 36] : [0, 38 * aim.width / 390];  // скруглення на місці: угорі й унизу, як у chapter-page.css
    if (hero) {
      pic = doc.createElement('div'); pic.id = 'fly-pic'; pic.className = 'fly'; const b = doc.createElement('b'); if (img) { const c = doc.createElement('div'), veil = doc.createElement('i'); c.className = 'cpic'; veil.className = 'cveil'; c.append(veil); b.className = 'ph'; b.style.backgroundImage = img; b.style.backgroundPosition = hero.style.backgroundPosition; b.append(c); } pic.append(b); hero.prepend(pic);
      pic.style.transformOrigin = `50% ${(p.Y - aim.top).toFixed(1)}px`;
    }
    const wait = $('#fly-wait'); if (wait) wait.remove();
    state = 'go'; root.classList.add('fly-on'); T0 = now() + 50; end = T0 + LEN; work.postMessage({ go: performance.timeOrigin + T0, p });
    film($('#fly-r'), u => ({ opacity: 1 - smooth(seg(u, .02, .24)), transform: `scale(${(1 + 7 * seg(u, 0, .28) ** 2).toFixed(4)})` }));
    if (pic) {
      film(pic, u => { const [x, y] = eye(u, p); return { opacity: seg(u, .03, .16), transform: `translate(${(x - p.X).toFixed(2)}px,${(y - p.Y).toFixed(2)}px) scale(${(1 / (1 + DEEP * (1 - path(u)))).toFixed(4)})` }; });
      film(pic.firstChild, u => { const k = smooth(seg(u, .42, .97)), [a, b] = curb.map(r => (58 * U + (r - 58 * U) * k).toFixed(1) + 'px'); return { clipPath: `inset(0px round ${a} ${a} ${b} ${b})` }; }); film(pic.querySelector('.cveil'), u => ({ opacity: smooth(seg(u, .7, .95)) }));
    }
    film(text, u => { const a = smooth(seg(u, .74, .97)); return { opacity: a, transform: `translateY(${((1 - a) * 16 * U).toFixed(1)}px)` }; });
    film(day, u => ({ opacity: seg(u, .08, .18) * (1 - smooth(seg(u, .6, .76))), transform: `translateY(${(p.H * .43 - 92 * U).toFixed(1)}px)` }));
    film($('#fly-bg'), u => ({ opacity: 1 - smooth(seg(u, .5, .92)) }));
    for (const a of films) a.startTime = T0;
    info.how = 'fly'; requestAnimationFrame(tick); timer = setTimeout(land, LEN + 300);
  }
  // дата біжить від останнього дня розділу до першого
  function stamp(i) {
    const k = Math.round((1 - Math.min(1, i / (N - 1))) * (days.length - 1)); if (k === shown) return; shown = k;
    const d = new Date(days[k] + 'T12:00'), b = day.firstChild, s = day.lastChild, m = MON[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''); b.textContent = d.getDate(); if (s.textContent !== m) s.textContent = m;
  }
  function tick() {
    if (state !== 'go') return; const n = now(); if (n >= end) return land();
    if (day) stamp(dayAt(path((skipAt ? skipT + (n - skipAt) * rate : n - T0) / LEN))); requestAnimationFrame(tick);
  }
  // дотик чи прокрутка під час польоту одразу його закінчують; дотик до заставки — відкриваємо без польоту
  function tap() {
    if (state === 'wait') { hurry = true; info.why = info.why || 'tap'; return; }
    if (state !== 'go' || info.how !== 'fly' || skipAt || now() - T0 < 60) return; const n = now(), left = end - n; if (left < 140) return;
    skipT = n - T0; skipAt = n; rate = left / 120; end = n + 120; clearTimeout(timer); timer = setTimeout(land, 300);
    for (const a of films) try { a.updatePlaybackRate(rate); } catch (x) {}
    if (work) work.postMessage({ skip: performance.timeOrigin + n, rate });
  }
  // без польоту: буква R розчиняється, розділ проявляється
  function soft() {
    state = 'go'; info.how = calm ? 'calm' : 'soft'; const wait = $('#fly-wait'), ms = 280; if (wait) wait.remove(); if (cv) cv.remove(); if (doc.hidden || !Element.prototype.animate) return land();
    film($('#fly-r'), u => Object.assign({ opacity: 1 - smooth(seg(u, 0, .6)) }, calm ? {} : { transform: `scale(${(1 + 1.6 * u * u).toFixed(3)})` }), ms); film($('#fly-bg'), u => ({ opacity: 1 - smooth(seg(u, .15, 1)) }), ms);
    timer = setTimeout(land, ms);
  }
  function land() {
    if (state === 'over') return; state = 'over'; clearTimeout(timer); removeEventListener('pointerdown', tap, true); removeEventListener('wheel', tap, true);
    root.classList.remove('fly-on'); films.forEach(a => { try { a.cancel(); } catch (e) {} }); films = [];
    const mine = pic; pic = day = cv = null; doc.querySelectorAll('body > .fly').forEach(e => e.remove()); if (mine) setTimeout(() => mine.remove(), 200);  // копія ще мить лежить на справжній обкладинці, щоб та встигла намалюватися
    if (work) { const w = work; work = null; w.postMessage({ free: 1 }); setTimeout(() => w.terminate(), 1000); }
    landed();
  }
  addEventListener('pointerdown', tap, true); addEventListener('wheel', tap, { capture: true, passive: true });
  window.CSLink = { show, over, quit: land, state: () => ({ state, gpu, info }) };
  raise();
}

/* ================= сторінка ================= */
function page() {
  const doc = document, root = doc.documentElement, $ = s => doc.querySelector(s), now = () => performance.now(), ME = doc.currentScript.src;
  const bg = $('#fly-bg'), mark = $('#fly-r'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MON = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
  const pad = n => String(n).padStart(2, '0'), iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, noon = s => new Date(s + 'T12:00'), shift = (s, k) => { const d = noon(s); d.setDate(d.getDate() + k); return iso(d); };
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }, write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const last = read('cs_fly', null), info = { how: '', why: '' };  // як минуло попереднє відкриття і як минає це
  let state = 'wait', work = null, gpu = 'wait', tiles = null, seenAt = 0, hurry = false, landed, gpuDone, cv = null, day = null, films = [], T0 = 0, plan = null, target = null, timer = 0;
  const done = new Promise(r => { landed = r; }), gpuP = new Promise(r => { gpuDone = r; });
  const CAN = !!(window.Worker && window.OffscreenCanvas && HTMLCanvasElement.prototype.transferControlToOffscreen && Element.prototype.animate);  // iPhone з iOS 17, Android, комп’ютер
  // застосунок уже був відкритий, а людина лише виходила на іншу сторінку (вхід Google, «Політика конфіденційності») і повернулася: літати ні до чого
  const back = () => {
    if (/[#&](access_token|error)=/.test(location.hash)) return true;
    try {
      const n = performance.getEntriesByType('navigation')[0], type = n ? n.type : '', left = +sessionStorage.getItem('cs_left') || 0, from = doc.referrer ? new URL(doc.referrer) : null;
      return type !== 'reload' && ((type === 'back_forward' && Date.now() - left < 6e5) || (!!from && from.origin === location.origin && /\/privacy(\.html)?$/.test(from.pathname)));
    } catch (e) { return false; }
  };
  addEventListener('pagehide', () => { try { sessionStorage.setItem('cs_left', Date.now()); } catch (e) {} });

  /* --- розміри: на телефоні все рахується від ширини екрана, на великому екрані — від висоти вікна.
     iPhone, відкритий зі значка, інколи каже висоту без смуги з годинником, а малює на весь екран: беремо висоту екрана.
     C — висота полотна: у Safari сторінку видно й крізь нижню панель, тому полотно до самого низу (100lvh), а летимо до середини видимого --- */
  const icon = navigator.standalone === true && screen.height > innerWidth;
  const size = () => { const W = innerWidth, H = Math.max(innerHeight, root.clientHeight, icon ? screen.height : 0), B = W <= 480 ? W : clamp(H * .6, 360, 620), D = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2.4e6 / (W * H))); return { W, H, B, D }; };

  const fit = () => { const p = size(); cv.style.height = '100lvh'; p.C = clamp(cv.offsetHeight, p.H, p.H + 140); cv.style.width = p.W + 'px'; cv.style.height = p.C + 'px'; return p; };

  function no(why) { if (gpu === 'no') return; const was = gpu; gpu = 'no'; info.why = info.why || why; gpuDone(); if (state === 'go' && was === 'ok') land(); }
  function raise() {
    if (!CAN) return no('old');
    if (last && last.rest > 0) return no('slow');
    try {
      cv = doc.createElement('canvas'); cv.id = 'fly-sky'; cv.setAttribute('aria-hidden', 'true'); bg.after(cv);
      hire(); work.onerror = () => no('worker');
      const off = cv.transferControlToOffscreen(), sess = read('cs_gd', {}), p = fit();
      work.postMessage({ cv: off, p, own: !!sess.token, gone: Object.keys(read('cs_deleted_ids', {})), stock: new URL('fly-days-1.webp', ME).href }, [off]);
    } catch (e) { no('start ' + (e && e.message)); }
  }
  const asked = new Map(); let askId = 0;
  const hire = () => { work = new Worker(ME); work.onmessage = hear; }, quit = () => { if (work) work.terminate(); work = null; asked.forEach(a => a[1](new Error('quit'))); asked.clear(); };
  const ask = (job, more, move) => new Promise((res, rej) => { if (!work) return rej(new Error('no worker')); const id = ++askId; asked.set(id, [res, rej]); work.postMessage(Object.assign({ job, id }, more), move || []); });
  function hear(e) {
    const m = e.data;
    if (m.id) { const a = asked.get(m.id); asked.delete(m.id); if (a) m.err ? a[1](new Error(m.err)) : a[0](m.res); }
    else if (m.ready) { if (gpu !== 'wait') return; gpu = 'ok'; tiles = m.tiles; info.gpu = Math.round(now()); gpuDone(); }
    else if (m.end) { info.frames = m.frames; info.slow = m.slow; }
    else if (m.fail) no(m.fail);
  }

  /* --- що пролітає: свої фото за датами; коли своїх менше, ніж місць, вони йдуть по колу; готові фото — за датами перед верхнім днем --- */
  function slotsFor(top) {
    const own = (tiles || []).filter(t => t.d < top).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0), slots = new Array(N), days = new Array(N), m = tiles ? Math.min(own.length, N) : 0;
    for (let i = 0; i < m; i++) { const t = own[own.length - 1 - i]; slots[N - 1 - i] = t.i; days[N - 1 - i] = t.d; }
    const pool = tiles ? tiles.map(t => t.i) : Array.from({ length: 60 }, (_, i) => i), P = pool.length, first = m ? days[N - m] : top, hop = tiles ? [7, 11, 13, 5, 3, 1].find(x => P % x) || 1 : 1;
    for (let i = m; i < N; i++) { slots[N - 1 - i] = pool[tiles ? (i * hop) % P : (P - 1 - (i - m) % P)]; days[N - 1 - i] = shift(first, m - 1 - i); }
    return { slots, days: days.concat(top) };
  }

  /* --- на що приземляємось: знак на екрані входу, фото (чи картка) верхнього запису, картка-зразок порожньої «Хронології» --- */
  function find() {
    const shown = e => e && e.getClientRects().length > 0 ? e : null, logo = shown($('#gate .hello-logo')); if (logo) return { kind: 'gate', el: logo, img: logo };
    // широке вікно комп’ютера (2.17.0, wide.js): верхній запис його стрічки
    const day_ = shown($('#w-feed .w-b:not([hidden]) .w-day')); if (day_) { const el = day_.querySelector('.w-stuff .w-shot, .w-stuff .w-pill, .w-stuff .w-word, .w-stuff > *'), img = el && el.querySelector('img'); return Object.assign({ head: day_.querySelector('.w-date .to'), early: [], top: day_.parentNode.dataset.d }, img ? { kind: 'photo', el, img } : { kind: 'card', el }); }
    const none = shown($('#w-feed .ghost')); if (none) return { kind: 'empty', el: none };
    const sec = shown($('#timeline .tl-day')); if (!sec) { const g = shown($('#timeline .ghost')); return g ? { kind: 'empty', el: g } : { kind: 'page' }; }
    const card = sec.querySelector('.cen'), head = sec.querySelector('.tl-dh'), box = card && card.querySelector('.cbody > .cm:first-child, .cbody > .ccar:first-child'), img = box && box.querySelector('img');
    const early = [...doc.querySelectorAll('#timeline > .tl-year, #timeline > .tl-month')].filter(e => e.compareDocumentPosition(sec) & 4);  // рік і місяць над першим днем
    return Object.assign({ head, early, top: sec.dataset.day }, img ? { kind: 'photo', el: box, img } : { kind: 'card', el: card });
  }
  const drawn = i => !i || (i.complete && i.naturalWidth > 0 && !i.classList.contains('ph'));
  async function picture(max) { const end = now() + max; for (let f = find(); now() < end && f.img && !drawn(f.img); f = find()) await nap(12); const f = find(); if (f.img && drawn(f.img) && f.img.decode) await Promise.race([f.img.decode().catch(() => {}), nap(Math.max(0, end - now()))]); }

  /* --- усе, що рухається, крім тунелю: 31 проміжне положення, далі веде сам браузер --- */
  function film(el, fn, ms) {
    if (!el) return; const k = [], n = 30; for (let i = 0; i <= n; i++) k.push(Object.assign({ offset: i / n }, fn(i / n)));
    const a = el.animate(k, { duration: ms || LEN, fill: 'both', easing: 'linear' }); films.push(a); return a;
  }
  let asleep = false;
  function go() {
    if (state !== 'wait') return;
    // екран ще не показують (iPhone саме відкриває вікно або вкладка у тлі): трохи чекаємо, щоб не пролетіти без глядача
    if (doc.hidden && !asleep) { asleep = true; const wake = () => { doc.removeEventListener('visibilitychange', wake); go(); }; doc.addEventListener('visibilitychange', wake); setTimeout(wake, 1500); return; }
    try { fly(); } catch (e) { info.why = String(e && e.message || e).slice(0, 120); land(); }  // хай краще без анімації, ніж екран під нею
  }
  function fly() {
    target = find(); if (!drawn(target.img)) target = Object.assign({}, target, { el: null });
    if (target.top && scrollY > 4) scrollTo(0, 0);
    if (gpu !== 'ok' || hurry || calm || doc.hidden) return soft();
    const p = fit(), el = target.el, r = el && el.getBoundingClientRect(), use = r && r.width > 8 && r.top < p.H * .92 && r.bottom > 0;
    if (!use) target.el = null;
    p.X = use ? r.left + r.width / 2 : p.W / 2; p.Y = use ? (r.top + (r.height > p.H * .7 ? Math.min(r.bottom, p.H * .9) : r.bottom)) / 2 : p.H * .46;
    if (use) el.style.transformOrigin = `50% ${(p.Y - r.top).toFixed(1)}px`;
    const h = target.head && target.head.getBoundingClientRect(), U = p.B / 390, headY = h ? h.top + h.height / 2 - 8 : p.H * (target.kind === 'gate' ? .47 : .4);
    plan = slotsFor(target.top || iso(new Date())); p.slots = plan.slots;
    day = doc.createElement('div'); day.id = 'fly-day'; day.setAttribute('aria-hidden', 'true'); day.append(doc.createElement('b'), doc.createElement('span')); day.style.setProperty('--u', U + 'px'); doc.body.append(day); stamp(0);
    state = 'go'; root.classList.add('fly-go'); T0 = now() + 34;
    work.postMessage({ go: performance.timeOrigin + T0, p });
    film(mark, u => ({ opacity: 1 - smooth(seg(u, .02, .24)), transform: `scale(${(1 + 7 * seg(u, 0, .28) ** 2).toFixed(4)})` }));
    if (target.el) {
      target.el.classList.add('fly-to');
      film(target.el, u => { const [x, y] = eye(u, p); return { opacity: seg(u, .03, .16), transform: `translate(${(x - p.X).toFixed(2)}px,${(y - p.Y).toFixed(2)}px) scale(${(1 / (1 + DEEP * (1 - path(u)))).toFixed(4)})` }; });
    }
    // дата біжить над місцем верхнього дня і стає його заголовком; на екрані входу заголовка немає, тож вона просто гасне
    film(day, u => { const b = h ? smooth(seg(u, .67, .84)) : 0; return { opacity: seg(u, .08, .18) * (1 - (h ? seg(u, .77, .84) : seg(u, .46, .6))), transform: `translateY(${(headY - 92 * U).toFixed(1)}px) scale(${lerp(1, .22, b).toFixed(4)})` }; });
    film(bg, u => ({ opacity: 1 - smooth(seg(u, h ? .54 : .57, .9)) }));
    film(target.head, u => ({ opacity: smooth(seg(u, .8, .92)) })); (target.early || []).forEach(e => film(e, u => ({ opacity: smooth(seg(u, .82, .97)) })));
    film($('#top'), u => { const a = out(seg(u, .5, .76)); return { opacity: a, transform: `translateY(${((a - 1) * 14).toFixed(2)}px)` }; });
    film($('#bottom-nav'), u => ({ transform: `translate3d(-50%,${((1 - out(seg(u, .5, .84))) * 110).toFixed(2)}px,0)` }));
    film($('#fab-add'), u => { const f = out(seg(u, .62, .9)); return { opacity: f, transform: `scale(${lerp(.4, 1, f).toFixed(4)})` }; });
    for (const a of films) a.startTime = T0;
    info.how = 'fly'; info.wait = Math.round(T0); info.to = target.el ? target.kind : 'page'; info.own = tiles ? tiles.length : 0;
    end = T0 + LEN; requestAnimationFrame(tick); timer = setTimeout(land, LEN + 250);
  }
  let end = 0, shownDay = -1, rate = 1, skipT = 0, skipAt = 0;
  function stamp(i) {
    if (i === shownDay) return; shownDay = i; const d = noon(plan.days[i]), b = day.firstChild, s = day.lastChild, m = MON[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
    b.textContent = d.getDate(); if (s.textContent !== m) s.textContent = m;
  }
  function tick() {
    if (state !== 'go') return; const n = now(); if (n >= end) return land();
    stamp(dayAt(path((skipAt ? skipT + (n - skipAt) * rate : n - T0) / LEN))); requestAnimationFrame(tick);
  }
  // дотик під час польоту одразу його закінчує; дотик до заставки — відкриваємо без польоту
  function tap() {
    if (state === 'wait') { hurry = true; if (seenAt) go(); return; }
    if (state !== 'go' || skipAt || now() - T0 < 60) return; const n = now(), left = end - n; if (left < 140) return;
    skipT = n - T0; skipAt = n; rate = left / 120; end = n + 120; clearTimeout(timer); timer = setTimeout(land, 300);
    for (const a of films) try { a.updatePlaybackRate(rate); } catch (x) {}
    if (work) work.postMessage({ skip: performance.timeOrigin + n, rate });
  }
  addEventListener('pointerdown', tap, true);

  // без польоту: буква R розчиняється, сторінка проявляється
  function soft() {
    if (state !== 'wait') return; state = 'go'; info.how = calm ? 'calm' : 'soft'; info.wait = Math.round(now()); if (hurry) info.why = 'tap'; if (cv) cv.remove(); root.classList.add('fly-go');
    const ms = 280, fast = doc.hidden || !Element.prototype.animate; if (fast) return land();
    film(mark, u => Object.assign({ opacity: 1 - smooth(seg(u, 0, .6)) }, calm ? {} : { transform: `scale(${(1 + 1.6 * u * u).toFixed(3)})` }), ms); film(bg, u => ({ opacity: 1 - smooth(seg(u, .15, 1)) }), ms);
    [$('#top'), $('#bottom-nav'), $('#fab-add')].forEach(e => film(e, u => ({ opacity: smooth(seg(u, .15, 1)) }), ms));
    end = now() + ms; timer = setTimeout(land, ms + 20);
  }
  function land() {
    if (state === 'over') return; state = 'over'; clearTimeout(timer); removeEventListener('pointerdown', tap, true);
    root.classList.remove('fly', 'fly-go'); root.classList.add('flown'); setTimeout(() => root.classList.remove('flown'), 500);
    films.forEach(a => { try { a.cancel(); } catch (e) {} }); films = []; if (target && target.el) { target.el.classList.remove('fly-to'); target.el.style.transformOrigin = ''; }
    [bg, mark, day, cv].forEach(e => e && e.remove()); cv = day = null; if (work) { if (gpu === 'ok') work.postMessage({ free: 1 }); else quit(); }
    // відеокарта тричі поспіль не встигла до готової сторінки: 20 відкриттів обходимося без польоту, щоб телефон не чекав на нього щоразу
    let late = (last && last.late) || 0, rest = (last && last.rest) || 0;
    if (info.how === 'fly') late = rest = 0; else if (info.why === 'late') { late++; if (late >= 3) rest = 20; } else if (info.why === 'slow' && rest) rest--;
    const note = () => write('cs_fly', Object.assign({ t: Date.now(), late, rest }, info)); note(); if (info.how === 'fly') setTimeout(note, 400);  // скільки кадрів намальовано, потік скаже трохи згодом
    landed(); setTimeout(() => { if (!busy) quit(); }, 20000);  // потік більше не потрібен
  }

  /* --- застосунок каже, що перша сторінка вже намальована --- */
  async function ready() {
    if (state !== 'wait' || seenAt) return; seenAt = now(); info.page = Math.round(seenAt);
    if (hurry || calm) return go();
    const wait = last ? 650 : 1300;  // найперше відкриття: готові фото ще йдуть з інтернету, тож чекаємо трохи довше
    await Promise.race([Promise.all([gpuP, picture(380)]), nap(wait)]);
    if (gpu === 'wait' && state === 'wait') { gpu = 'no'; info.why = 'late'; }
    go();
  }
  let soonT = 0;
  const soon = () => { if (!soonT && state === 'wait') soonT = setTimeout(ready, 450); };  // записи ще йдуть з Google Drive: довго не чекаємо

  /* --- лист зі своїх фото: по одному з дня, раз після відкриття, у спокійну хвилину. Качаємо лише те, чого ще немає ---
     Записи з позначкою 🔒 («Приховати з розділів») не беремо: відкриття бачать і ті, кому телефон показують */
  let cloud = null, gen = 0, busy = false;
  const lot = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const isPic = p => /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(p || '');
  const fromData = s => { const [h, b] = s.split(','), a = atob(b), u = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) u[i] = a.charCodeAt(i); return new Blob([u], { type: (/^data:([^;]+)/.exec(h) || [])[1] || 'image/jpeg' }); };
  function pics(entries, per) {
    const gone = read('cs_deleted_ids', {}), a = [], b = [];
    for (const e of entries) {
      if (e.private || gone[e.id]) continue; let k = 0;
      for (const m of e.media || []) {
        if ((m.kind !== 'image' && m.kind !== 'video') || e.kind === 'video_note' || /circle|video_note/i.test(m.name || '')) continue;
        const own = m.kind === 'video' && cloud.coverOf ? cloud.coverOf(m.id, 't') : '', p = own || isPic(m.thumb) ? own || m.thumb : isPic(m.view) ? m.view : '', get = p ? () => cloud.getMedia(p, { noCache: true }) : m.kind === 'image' && m.blob ? async () => m.blob : /^data:image\//.test(m.poster || '') ? async () => fromData(m.poster) : null;
        if (get) (m.kind === 'image' ? a : b).push({ id: e.id, get, k: k++ });
      }
    }
    return a.sort((x, y) => x.k - y.k).concat(b).slice(0, per);
  }
  async function learn() {
    if (busy || !CAN || calm || (gpu === 'no' && info.why !== 'late') || !cloud || !cloud.isSignedIn()) return; busy = true; const g = gen, till = now() + 90000;  // телефон без польоту зайвого не качає
    const go_ = () => g === gen && cloud.isSignedIn() && now() < till, calmly = async () => { while (go_() && (doc.hidden || (cloud.state().sending))) await nap(1500); return go_(); };
    try {
      if (!work) hire();
      const have = await ask('list'), all = ((await cloud.listDates({})).dates || []).filter(x => x.date <= iso(new Date())), per = all.length < 30 ? 3 : 1;
      // два останні тижні беремо всі, давніші дні — за «жеребом» дати: вибір щоразу той самий, тож нічого не качаємо двічі
      const want = all.slice(0, 14).concat(all.slice(14).sort((a, b) => lot(a.date) - lot(b.date))), none = {}, keep = [], todo = []; let room = N;
      for (const x of want) {
        if (room <= 0 || !go_()) break; if (have.none[x.date] === x.count) { none[x.date] = x.count; continue; }
        let mine = have.tiles.filter(t => t.d === x.date && t.n === x.count);
        // запис могли сховати 🔒 чи прибрати з нього фото: раз на кілька днів звіряємося з Google Drive
        if (mine.length) { const d = await cloud.getDay(x.date, { ttl: 2592e5 + lot(x.date) % 2592e5 }).catch(() => null); if (d && (d.entries.length || !d.error)) { const ok = new Set(pics(d.entries, 99).map(c => c.id)); mine = mine.filter(t => ok.has(t.id)); } }
        if (mine.length) { mine.forEach(t => keep.push(t.d + '|' + t.id + '|' + t.n)); room -= mine.length; } else { todo.push(x); room--; }
      }
      if (!todo.length && keep.length === have.tiles.length) return;
      await ask('keep', { keys: keep }); let left = 0; const save = async () => { left = 0; if (go_()) { await ask('none', { none }); await ask('save'); } };
      const one = async () => {
        while (await calmly() && todo.length) {  // саме в такому порядку: поки чекали, останній день міг забрати сусід
          const x = todo.shift(), d = await cloud.getDay(x.date, { ttl: 6e5 }).catch(() => null); if (!d || (d.error && !d.entries.length)) continue;
          const got = []; for (const c of pics(d.entries, per)) { const b = await c.get().catch(() => null); if (b && b.size) got.push({ d: x.date, id: c.id, n: x.count, blob: b }); }
          if (!go_()) return; if (!got.length) { none[x.date] = x.count; continue; }
          left += await ask('add', { tiles: got }); if (left >= 12) await save();
        }
      };
      await Promise.all([one(), one()]); await save();  // по двоє, щоб не заважати стрічці
    } catch (e) { info.err = String(e && e.message || e).slice(0, 120); } finally { busy = false; quit(); }
  }
  // вийшли з Google. Якщо лист саме складається, потік спиняємо одразу: інакше він міг би записати фото вже після видалення
  const forget = () => { gen++; tiles = null; if (busy) quit(); try { indexedDB.deleteDatabase('rozdily-fly'); } catch (e) {} };

  window.CSOpen = {
    ready, soon, done, forget,
    own(c) { cloud = c; done.then(() => nap(4000)).then(learn); },  // людина в Google: у спокійну хвилину поповнюємо лист
    learn, report: () => read('cs_fly', {}), state: () => ({ state, gpu, tiles: tiles && tiles.length, info })
  };
  if (back()) { info.why = 'back'; info.how = 'quiet'; state = 'go'; land(); return; }
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  if (icon) mark.style.top = screen.height / 2 + 'px';  // точно там, де R на заставці iPhone
  if (calm) no('calm'); else raise();
  setTimeout(() => { if (state === 'wait') { info.why = info.why || 'slow page'; soft(); } }, 5000);  // запобіжник: що б не сталося, сторінка відкриється
}
})();
