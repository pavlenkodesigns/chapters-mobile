/* Rozdily: розділ збирається на очах (2.20.0, макет «Rozdily из жидкого стекла» 30.12.2026).
   Натиснули «Створити розділ» — із днів календаря в скляну картку злітаються фото, відео, кружечки, голосові й нотатки самого розділу.
   Останньою падає обкладинка: скло проясняється, і та сама картка виростає в готовий розділ (cards.js).
   prepare — наперед дістає маленькі картинки (на останньому кроці майстра), play — сама сцена. Малює відеокарта (WebGL2); її немає,
   людина вимкнула рухи чи щось пішло не так — play повертає null, і розділ просто плавно відкривається.
   Місця рахуємо в одиницях макета: колонка з календарем — 390 одиниць завширшки, u — скільки в одиниці точок екрана. */
(function () {
'use strict';
const X = window.CSCards, C = window.ChapterCard, { el, clamp, lerp, seg, smooth, curve, px } = X.util, PI = Math.PI;
const TILE = 336, MOST = 10;  // розмір картинки, що летить; скільки їх найбільше
const LEAD = .42, FLY = 1.22, GAP = .27, SPREAD = .58, CLEAR = .60;  // перший виліт; політ; пауза між записами; обкладинка розходиться по картці; скло проясняється, с
const DROP = curve(.50, .02, .16, 1), out3 = t => 1 - (1 - t) ** 3, wait = ms => new Promise(r => setTimeout(r, ms));
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
// куди падають: частки ширини й висоти картки; третє — розмір
const SPOTS = [[.66, .24, .46], [.25, .22, .40], [.36, .47, .60], [.24, .72, .42], [.74, .56, .44], [.50, .36, .36], [.52, .80, .44], [.26, .50, .42], [.77, .80, .38], [.62, .24, .42]];

/* ---------- дні й календар ---------- */
const day = d => { const [y, m, n] = d.split('-').map(Number); return new Date(y, m - 1, n, 12); }, two = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, plus = (d, n) => { const x = day(d); x.setDate(x.getDate() + n); return iso(x); };
/* Місяць або кілька тижнів — справжній календар із днями тижня (від чотирьох рядів до шести). Довгий період у нього не вміститься:
   тоді клітинки — самі дні, у яких є записи (до 35, рівномірно). must — день обкладинки: він у календарі є завжди */
function calendar(dates, MONTHS, must) {
  const a = dates[0], b = dates[dates.length - 1], name = d => MONTHS[day(d).getMonth()], ya = a.slice(0, 4), yb = b.slice(0, 4), one = a.slice(0, 7) === b.slice(0, 7), tail = ya === yb && +ya !== new Date().getFullYear() ? ' ' + ya : '';
  const title = one ? name(a) + tail : ya === yb ? `${name(a)} – ${name(b).toLowerCase()}${tail}` : `${name(a)} ${ya} – ${name(b).toLowerCase()} ${yb}`;
  const from = one ? a.slice(0, 8) + '01' : a, to = one ? iso(new Date(+ya, +a.slice(5, 7), 0, 12)) : b;
  let mon = plus(from, -((day(from).getDay() + 6) % 7)), rows = Math.floor(Math.round((day(to) - day(mon)) / 864e5) / 7) + 1;
  if (rows <= 6) {
    for (let up = true; rows < 4; up = !up) { rows++; if (up) mon = plus(mon, -7); }
    return { title, week: true, rows, cells: Array.from({ length: rows * 7 }, (_, i) => { const d = plus(mon, i), away = d < from || d > to; return { d, n: String(day(d).getDate()), away, gone: away && one }; }) };
  }
  const n = Math.min(35, dates.length), list = Array.from({ length: n }, (_, i) => dates[n < 2 ? 0 : Math.round(i * (dates.length - 1) / (n - 1))]);
  if (must && !list.includes(must)) { let k = 0; list.forEach((d, i) => { if (Math.abs(day(d) - day(must)) < Math.abs(day(list[k]) - day(must))) k = i; }); list[k] = must; }
  return { title, week: false, rows: Math.ceil(n / 7), cells: list.map(d => ({ d, n: `${day(d).getDate()}.${two(day(d).getMonth() + 1)}` })) };
}

/* ---------- що летить ----------
   k: p — фото або обкладинка документа PDF, v — відео, o — кружечок, a — голосове, n — нотатка */
function itemsOf(ch, kit) {
  const out = [];
  (ch.days || []).forEach(d => (d.entries || []).forEach(e => {
    const add = (k, m, t) => out.push({ k, m, t, e, d: d.date, i: out.length }), text = kit.textOf(e).trim();
    (e.media || []).forEach(m => { if (m.kind === 'image' || window.CSDocs.isPdf(m)) add('p', m); else if (m.kind === 'video') add(kit.circle(m, e) ? 'o' : 'v', m); else if (m.kind === 'audio') add('a', m); });
    if (text && !(e.media || []).length) add('n', null, text);
  }));
  return out;
}
// до десяти записів: дні ділимо на рівні частини й беремо з кожної один — той, якого серед обраних найбільше бракує. skip — обкладинка: вона падає останньою
const WANT = { p: 1, v: .55, o: .5, a: .4, n: .35 }, ORDER = (a, b) => a.i - b.i;
function choose(list, skip) {
  let days = new Map(); const out = [], n = {};
  list.forEach(x => { if (skip && x.m && x.m === skip.m) return; if (!days.has(x.d)) days.set(x.d, []); days.get(x.d).push(x); });
  days = [...days]; if (skip && days.length > MOST) days = days.filter(([d]) => d !== skip.d); days = days.map(x => x[1]);
  while (out.length < MOST) {
    const on = days.filter(l => l.length), k = Math.min(MOST - out.length, on.length); if (!k) break;
    for (let i = 0; i < k; i++) {
      const a = Math.round(i * on.length / k), b = Math.round((i + 1) * on.length / k), mid = (a + b - 1) / 2; let from = null, best = null, s = 1e9;
      on.slice(a, b).forEach((l, j) => l.forEach(x => { const v = ((n[x.k] || 0) + 1) / WANT[x.k] + Math.abs(a + j - mid) * .01; if (v < s - 1e-6) { s = v; from = l; best = x; } })); if (!best) continue;
      from.splice(from.indexOf(best), 1); n[best.k] = (n[best.k] || 0) + 1; out.push(best);
    }
  }
  return out.sort(ORDER);
}
// квадратик запису: фото, відео зі значком і тривалістю, голосове, нотатка
function tile(x, z, it) {
  const u = z / TILE, k = it.k; x.setTransform(1, 0, 0, 1, 0, 0); x.imageSmoothingQuality = 'high'; x.textBaseline = 'alphabetic'; x.textAlign = 'left';
  if (k === 'a') {
    const g = x.createLinearGradient(0, 0, z, z); g.addColorStop(0, '#ff7a45'); g.addColorStop(1, '#ff3d5e'); x.fillStyle = g; x.fillRect(0, 0, z, z); x.fillStyle = '#fff';
    [26, 52, 84, 46, 98, 66, 34, 58, 88, 50, 28, 62, 40].forEach((H, j) => { const h = H * u, a = z * .5 + (j - 6) * 19.5 * u; x.beginPath(); if (x.roundRect) x.roundRect(a - 5 * u, z / 2 - h / 2, 10 * u, h, 5 * u); else x.rect(a - 5 * u, z / 2 - h / 2, 10 * u, h); x.fill(); });
    return;
  }
  if (k === 'n') {
    x.fillStyle = '#232327'; x.fillRect(0, 0, z, z); x.fillStyle = '#f5f5f7'; x.font = `600 ${38 * u}px ${FONT}`;
    const words = it.t.slice(0, 160).split(/\s+/), lines = []; let l = '', more = it.t.length > 160;
    for (const w of words) { const t = l ? l + ' ' + w : w; if (l && x.measureText(t).width > 264 * u) { lines.push(l); l = w; if (lines.length === 5) { more = true; l = ''; break; } } else l = t; }
    if (l) lines.push(l); if (more) lines[lines.length - 1] = lines[lines.length - 1].replace(/[\s.,;:!?–—-]*$/, '') + '…';
    lines.forEach((t, j) => x.fillText(t, 36 * u, (78 + j * 52) * u)); return;
  }
  const w = it.img.naturalWidth, h = it.img.naturalHeight, s = Math.max(z / w, z / h); x.fillStyle = '#222225'; x.fillRect(0, 0, z, z); x.drawImage(it.img, (z - w * s) / 2, (z - h * s) / 2, w * s, h * s);
  if (k === 'v') {
    const g = x.createLinearGradient(0, z * .5, 0, z); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.5)'); x.fillStyle = g; x.fillRect(0, 0, z, z); x.fillStyle = x.strokeStyle = '#fff'; x.lineJoin = 'round'; x.lineWidth = 12 * u;
    x.beginPath(); x.moveTo(z / 2 - 24 * u, z / 2 - 36 * u); x.lineTo(z / 2 + 38 * u, z / 2); x.lineTo(z / 2 - 24 * u, z / 2 + 36 * u); x.closePath(); x.stroke(); x.fill(); if (it.sec) { x.font = `600 ${36 * u}px ${FONT}`; x.fillText(it.sec, 24 * u, z - 26 * u); }
  }
}

/* ---------- відеокарта ----------
   Невеликий набір без бібліотек: програми, картинки, проміжне полотно */
function gpu() {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { antialias: false, depth: false, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' }); if (!gl) return null;
  const G = { gl, canvas, dpr: 1 };
  const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2DArray;\n' + src); gl.compileShader(s); return s; };
  G.prog = (vs, fs) => {
    const p = gl.createProgram(), a = compile(gl.VERTEX_SHADER, vs), b = compile(gl.FRAGMENT_SHADER, fs); gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error([gl.getShaderInfoLog(a), gl.getShaderInfoLog(b), gl.getProgramInfoLog(p)].join('\n') || 'gl');
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; let unit = 0;
    for (let i = 0; i < n; i++) { const f = gl.getActiveUniform(p, i), name = f.name.replace(/\[0\]$/, ''); u[name] = { at: gl.getUniformLocation(p, f.name), type: f.type }; if (f.type === gl.SAMPLER_2D || f.type === gl.SAMPLER_2D_ARRAY) u[name].unit = unit++; }
    const put = (f, v) => {
      if (f.type === gl.FLOAT) gl.uniform1f(f.at, v); else if (f.type === gl.FLOAT_VEC2) gl.uniform2fv(f.at, v); else if (f.type === gl.FLOAT_VEC3) gl.uniform3fv(f.at, v); else if (f.type === gl.FLOAT_VEC4) gl.uniform4fv(f.at, v);
      else { const kind = f.type === gl.SAMPLER_2D ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY; gl.uniform1i(f.at, f.unit); gl.activeTexture(gl.TEXTURE0 + f.unit); gl.bindTexture(kind, v); }
    };
    return vals => { gl.useProgram(p); for (const k in vals) if (u[k]) put(u[k], vals[k]); gl.drawArrays(gl.TRIANGLES, 0, 6); };
  };
  // єдина фігура — прямокутник із двох трикутників
  gl.bindVertexArray(gl.createVertexArray()); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-.5, -.5, .5, -.5, .5, .5, -.5, -.5, .5, .5, -.5, .5]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const soft = kind => { gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); };
  const fresh = kind => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(kind, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); return t; };
  G.tex = src => { const t = fresh(gl.TEXTURE_2D); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); soft(gl.TEXTURE_2D); gl.generateMipmap(gl.TEXTURE_2D); return t; };
  // записи — окремі шари: сусідні не просвічують по краях
  G.layers = list => {
    const t = fresh(gl.TEXTURE_2D_ARRAY), c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); c.width = c.height = TILE;
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(TILE) + 1 | 0, gl.RGBA8, TILE, TILE, Math.max(1, list.length)); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    list.forEach((it, i) => { tile(x, TILE, it); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, TILE, TILE, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(x.getImageData(0, 0, TILE, TILE).data.buffer)); });
    soft(gl.TEXTURE_2D_ARRAY); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); return t;
  };
  // проміжне полотно: спершу малюємо в нього, потім дивимося на нього крізь скло
  G.target = () => {
    const f = gl.createFramebuffer(), o = { tex: null, w: 0, h: 0 };
    o.use = (w, h) => {
      if (w !== o.w || h !== o.h) { gl.deleteTexture(o.tex); o.tex = fresh(gl.TEXTURE_2D); o.w = w; o.h = h; gl.texStorage2D(gl.TEXTURE_2D, Math.log2(Math.max(w, h)) + 1 | 0, gl.RGBA8, w, h); soft(gl.TEXTURE_2D); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, o.tex, 0); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, w, h);
    };
    o.done = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, o.tex); gl.generateMipmap(gl.TEXTURE_2D); };
    return o;
  };
  // w і h — точки екрана, units — ширина полотна в одиницях
  G.size = (w, h, units) => { const d = Math.min(window.devicePixelRatio || 1, 2.5, Math.sqrt(2.2e6 / (w * h))), a = Math.round(w * d), b = Math.round(h * d); if (canvas.width !== a || canvas.height !== b) { canvas.width = a; canvas.height = b; } canvas.style.width = px(w); canvas.style.height = px(h); G.dpr = a / units; };
  G.clear = () => { gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); };
  G.lost = () => gl.isContextLost();
  G.free = () => { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); canvas.remove(); };
  return G;
}

/* ---------- рідке скло ----------
   Картка з товстим гладким краєм і вертикальними гранями. Усе, що потрапило всередину, видно крізь скло: грані ріжуть і зсувають картинку,
   край її загинає, а поверхня сама тягнеться до запису, що летить. melt — скло проясняється справа наліво, flat — краю вже не видно */
const BOX = 'float box(vec2 q, vec2 b, float r) { q = abs(q) - b + r; return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - r; } float hash(vec2 v) { return fract(sin(dot(v, vec2(12.9898, 78.233))) * 43758.5453); }\n';
// місце на екрані в одиницях → місце на полотні; uV — який шматок екрана малюємо
const VS = `layout(location=0) in vec2 p; uniform vec4 uV, uBox; uniform float uRot, uPad; out vec2 q;
void main() { q = p * (uBox.zw + uPad * 2.); float c = cos(uRot), s = sin(uRot); vec2 t = (uBox.xy + vec2(q.x * c - q.y * s, q.x * s + q.y * c) - uV.xy) / uV.zw; gl_Position = vec4(t.x * 2. - 1., 1. - t.y * 2., 0., 1.); }`;
const HEAD = `in vec2 q; out vec4 o; uniform vec4 uBox; uniform float uRad, uA, uMist; ${BOX}
float cover(out float d) { d = box(q, uBox.zw * .5, uRad); return (uMist > .5 ? 1. - smoothstep(-uMist * 2., 0., d) : clamp(.5 - d / fwidth(d), 0., 1.)) * uA; }
`;
const PIC = HEAD + `uniform sampler2DArray uPics; uniform float uI, uRing, uBlur;
void main() { float d, a = cover(d); if (a < .004) discard; float k = uBox.z / uBox.w; vec2 t = q / uBox.zw; if (k > 1.) t.y /= k; else t.x *= k;
  vec3 c = vec3(0.); if (uBlur > .01) { for (int i = 0; i < 12; i++) { float f = (float(i) + .5) / 12., g = float(i) * 2.4; c += textureLod(uPics, vec3(t + .5 + sqrt(f) * .20 * uBlur * vec2(cos(g), sin(g)), uI), uBlur * 4.4).rgb / 12.; } } else c = texture(uPics, vec3(t + .5, uI)).rgb;
  float px = fwidth(d); c += .16 * smoothstep(1.6, 0., abs(d + .8)) * (1. - uRing) * smoothstep(.12, -.42, q.y / uBox.w) * step(uMist, .5);
  if (uRing > 0. && uMist < .5) { float w = uBox.z * .034, r = smoothstep(px, 0., abs(d + w * 1.3) - w * .5), g = atan(q.x, -q.y) / 6.2832; g = g < 0. ? g + 1. : g; c = mix(c, vec3(1.), r * (g < uRing ? 1. : .28)); }
  o = vec4(c, 1.) * a; }`;
// обкладинка: uAt — яку частину фото видно: місце (як background-position) і наближення, uLod — розмита в м'яке світло
const ART = HEAD + `uniform sampler2D uPic; uniform vec2 uSize; uniform vec3 uAt; uniform float uLod;
void main() { float d, a = cover(d); if (a < .004) discard; float k = (uBox.z / uBox.w) / (uSize.x / uSize.y); vec2 s = vec2(min(1., k), min(1., 1. / k)) / uAt.z, t = (q / uBox.zw + .5) * s + (1. - s) * uAt.xy; vec3 c = vec3(0.);
  if (uLod > 0.) { for (int i = 0; i < 12; i++) { float f = (float(i) + .5) / 12., g = float(i) * 2.4; c += textureLod(uPic, t + sqrt(f) * .16 * vec2(cos(g), sin(g)), uLod).rgb / 12.; } } else c = texture(uPic, t).rgb; o = vec4(c, 1.) * a; }`;
const SHADE = HEAD + 'uniform float uSoft; void main() { float d = box(q, uBox.zw * .5, uRad), k = 1. - smoothstep(-uSoft, uSoft, d); o = vec4(0., 0., 0., k * k * uA); }';
const LAMP = 'in vec2 q; out vec4 o; uniform vec4 uBox; uniform vec3 uTone; uniform float uA; void main() { float k = max(0., 1. - length(q / uBox.zw) * 2.); o = vec4(uTone * k * k * uA, 0.); }';
const GLASS = `in vec2 q; out vec4 o; uniform sampler2D uIn; uniform vec4 uBox, uR, uC, uDrop1, uDrop2, uWave1, uWave2, uWave3, uWave4; uniform float uRad, uPx, uRibW, uMelt, uFlat, uGlow, uT, uFoot, uA; ${BOX}
float pull(vec2 v, float d, vec4 b) { if (b.w <= .5) return d; float e = length(v - b.xy) - b.z, h = max(b.w - abs(d - e), 0.) / b.w; return min(d, e) - h * h * b.w * .25; }
float shape(vec2 v) { return pull(v, pull(v, box(v - uC.xy, uC.zw, uRad), uDrop1), uDrop2); }
vec3 look(vec2 v, float lod) { v = clamp(v, vec2(uC.x - uC.z + 1., uR.y + 1.), uC.xy + uC.zw - 1.); vec2 t = (v - uR.xy) / uR.zw; return textureLod(uIn, vec2(t.x, 1. - t.y), lod).rgb; }
void main() {
  vec2 p = q + uBox.xy; float d = shape(p);
  vec3 halo = look(clamp(p, uC.xy - uC.zw * .9, uC.xy + uC.zw * .9), 6.5) * exp(-max(d, 0.) / 30.) * uGlow * uA * mix(.30, 1., smoothstep(-.2, .9, (p.y - uC.y) / uC.w));
  if (d > 1.2) { o = vec4(halo, 0.); return; }
  vec2 n = normalize(vec2(shape(p + vec2(1., 0.)) - shape(p - vec2(1., 0.)), shape(p + vec2(0., 1.)) - shape(p - vec2(0., 1.))) + 1e-5), l = p - uC.xy + uC.zw;
  float x = l.x / (uC.z * 2.), front = mix(1.14, -.14, uMelt) + .016 * sin(l.y * .035 + uT * 3.), amp = 1. - smoothstep(front - .12, front + .06, x), keep = 1. - uFlat;
  float t = clamp(-d / 24., 0., 1.), lens = pow(1. - t, 2.6) * keep; vec2 v = p - n * lens * 32.;
  float s = (fract(l.x / uRibW) - .5) * 2.; v.x += uRibW * .5 * s * (.95 + .95 * s * s) * amp;
  float swell = 0.; vec4 ws[4] = vec4[4](uWave1, uWave2, uWave3, uWave4);
  for (int i = 0; i < 4; i++) { float g = ws[i].z; if (ws[i].w > 0.) { vec2 w = p - ws[i].xy; float r = length(w), k = (r - g * 330.) / 30., a = ws[i].w * exp(-k * k) * exp(-g * 2.6); v += w / (r + 1.) * a * sin(k * 2.2) * 9.; swell += a * cos(k * 2.2); } }
  float j = hash(floor(p * uPx)) - .5, sp = amp * uRibW * .27 + lens * 5., lod = clamp(log2(max(1., sp * uPx / 5.)), 0., 4.); vec3 c = vec3(0.), sum = vec3(0.);
  if (sp < .05) c = look(v, 0.); else { for (int i = 0; i < 13; i++) { float f = float(i) / 6. - 1.; vec3 k = max(vec3(0.), 1.05 - abs(f - vec3(.42, 0., -.42))); c += look(v + vec2(f * sp, 0.) + n * f * lens * 3., lod) * k; sum += k; } c /= sum; }
  float edge = smoothstep(.72, 1., abs(s));
  c *= 1. + amp * (-.12 * s - .20 * edge * step(0., s)); c += amp * (.17 * exp(-pow((s + .93) / .075, 2.)) + .030 * (1. - s * s)) * (.55 + c);
  float foot = 1. - (uC.w * 2. - l.y) / uFoot; c *= 1. - .72 * clamp((foot - .35) / .65, 0., 1.);
  c += keep * (.055 * (1. - smoothstep(0., .55, l.y / (uC.w * 2.))) + .02) + swell * .05 * keep;
  float lit = dot(n, vec2(-.60, -.80)), rim = exp(-pow((d + 1.0) / .80, 2.)), body = exp(-pow((d + 6.) / 5., 2.)), side = pow(max(lit, 0.), 2.2) + .62 * pow(max(-lit, 0.), 3.);
  c *= 1. - keep * .30 * exp(-pow((d + 3.6) / 1.7, 2.)); c += keep * (rim * (.12 + .95 * side) + body * (.05 + .16 * side) + lens * lens * .05);
  c += j * .030 * max(amp, .25 * keep);
  float a = clamp(.5 - d * uPx, 0., 1.) * uA; o = vec4(c * a + halo * (1. - a), a);
}`;
function brushes(G) {
  const gl = G.gl, pic = G.prog(VS, PIC), art = G.prog(VS, ART), shade = G.prog(VS, SHADE), lamp = G.prog(VS, LAMP), glass = G.prog(VS, GLASS), T = G.target(), NONE = [0, 0, 0, 0];
  let view = [0, 0, 390, 780], all = view, R = view; const at = (b, pad, a) => ({ uV: view, uBox: [b.x, b.y, b.w, b.h], uRot: b.a || 0, uPad: pad, uRad: b.r || 0, uA: a });
  gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return {
    screen(v) { view = all = v; },
    // те, що лежить у склі, спершу малюється окремо, із запасом навколо картки
    inside(c, draw) { const m = 26, top = 78; R = [c.x - m, c.y - top, c.w + m * 2, c.h + top + m]; view = R; T.use(Math.round(R[2] * G.dpr), Math.round(R[3] * G.dpr)); gl.clearColor(.045, .045, .053, 1); gl.clear(gl.COLOR_BUFFER_BIT); draw(); T.done(); view = all; },
    pic(tex, i, b, o = {}) { pic(Object.assign(at(b, 1.5, o.a == null ? 1 : o.a), { uPics: tex, uI: i, uRing: o.ring || 0, uMist: o.mist || 0, uBlur: o.blur || 0 })); },
    art(s, b, o = {}) { art(Object.assign(at(b, 1.5, o.a == null ? 1 : o.a), { uPic: s.tex, uSize: s.size, uAt: s.at, uLod: o.lod || 0, uMist: 0 })); },
    shade(b, soft, a) { shade(Object.assign(at(b, soft * 1.2, a), { uSoft: soft })); },
    lamp(b, tone, a) { lamp(Object.assign(at(b, 0, a), { uTone: tone })); },
    glass(c, o) { const x = c.x + c.w / 2, y = c.y + c.h / 2, w = o.waves, d = o.drops; glass(Object.assign(at({ x, y, w: c.w, h: c.h, r: c.r }, 70, o.a), { uIn: T.tex, uR: R, uC: [x, y, c.w / 2, c.h / 2], uPx: G.dpr, uRibW: c.rib, uMelt: o.melt, uFlat: o.flat, uGlow: o.glow, uT: o.t, uFoot: o.foot, uDrop1: d[0] || NONE, uDrop2: d[1] || NONE, uWave1: w[0] || NONE, uWave2: w[1] || NONE, uWave3: w[2] || NONE, uWave4: w[3] || NONE })); }
  };
}

/* ---------- заготовка: картинки наперед ----------
   kit (cloudview.js): { kind — tall чи wide, words(ch) — назва й дати, як на картці, zoom — розмір назви, cover — обкладинка { path, m, e } або null,
   coverBlob(), small(m, e) — маленька копія (Blob), circle, textOf, sec, months, fx, fy, fz } */
function prepare(ch, kit) {
  const all = itemsOf(ch, kit), cov = kit.cover, dates = [...new Set(all.map(x => x.d))].sort(), me = { ch, kit, all, urls: [], over: false }; if (!all.length || !window.WebGL2RenderingContext || X.calm()) return null;
  const home = cov && all.find(x => x.m && x.m === cov.m); me.home = home || null; me.cal = calendar(dates, kit.months, home && home.d);
  const seen = new Set(me.cal.cells.map(c => c.d)), near = all.filter(x => seen.has(x.d)), first = choose(near, home), rest = [];
  me.near = near; me.first = first; me.cal.cells.forEach(c => { const l = near.filter(x => x.d === c.d); if (l.length && !l.some(x => first.includes(x))) rest.push(l.find(x => x !== home && /[pvo]/.test(x.k)) || l[0]); });
  const load = async blob => { if (!blob || me.over) throw new Error('none'); const url = URL.createObjectURL(blob), img = new Image(); me.urls.push(url); img.src = url; await img.decode(); if (!img.naturalWidth) throw new Error('none'); return img; };
  const get = async x => { if (x.k === 'a' || x.k === 'n') { x.ok = true; return; } if (x.k === 'v') x.sec = x.m.duration ? kit.sec(x.m.duration) : ''; try { x.img = await load(await kit.small(x.m, x.e)); x.ok = true; } catch (_) {} };
  // спершу обкладинка й те, що полетить, потім решта днів. По шість разом
  const pool = async list => { let i = 0; await Promise.all(Array.from({ length: Math.min(6, list.length) }, async () => { while (i < list.length && !me.over) await get(list[i++]); })); };
  const face = cov ? (async () => { const blob = await kit.coverBlob(), img = await load(blob); me.shot = { blob, img, iw: img.naturalWidth, ih: img.naturalHeight }; })().catch(() => {}) : Promise.resolve();
  const many = Promise.all([face, pool(first)]); me.done = many.then(() => pool(rest));
  // досить, щоб почати: обкладинка й більшість записів
  me.enough = () => new Promise(res => { many.then(res); const look = () => { if (me.over || ((!cov || me.shot) && first.filter(x => x.ok).length >= first.length * .6)) res(); else setTimeout(look, 60); }; look(); });
  me.end = () => { if (me.over) return; me.over = true; if (me.gl) me.gl.G.free(); me.gl = null; me.urls.forEach(u => URL.revokeObjectURL(u)); };
  return me;
}
// відеокарта й програми для неї: сотня мілісекунд, тож робимо це наперед, поки людина дивиться на розділ
function warm(me) { if (me.gl || me.over || me.bad) return me.gl; try { const G = gpu(); if (!G) throw new Error('gl'); me.gl = { G, K: brushes(G) }; } catch (_) { me.bad = true; me.gl = null; } return me.gl; }

/* ---------- сцена ----------
   saved — Promise: розділ уже в пам'яті пристрою (до того картка не відкривається). Повертає { start — звідки рости розділу, end() — прибрати сцену } */
async function play(me, saved) {
  let ready = false, broke = false, rush = false; saved.then(() => { ready = true; }, () => { broke = true; });
  if (!me || me.over || X.calm()) return null;
  await Promise.race([me.enough(), wait(900)]); if (broke || !warm(me)) return null;
  const { ch, kit, cal, home } = me, { G, K } = me.gl, wide = kit.kind === 'wide', list = choose(me.near.filter(x => x.ok), home), T = {};
  // обкладинка: фото або м'яке світло, як на картках без фото
  let shot = me.shot; if (!shot) { const S = X.SHAPE[kit.kind], c = C.light(ch.title || 'Розділ', S.w / 2, S.h / 2); shot = { img: c, iw: c.width, ih: c.height, light: true }; }
  const falls = !shot.light && home, fx = shot.light ? 50 : kit.fx, fy = shot.light ? 50 : kit.fy, fz = shot.light ? 1 : kit.fz || 1;
  try {
    const k = Math.min(1, 1400 / Math.max(shot.iw, shot.ih)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(shot.iw * k)); c.height = Math.max(1, Math.round(shot.ih * k)); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(shot.img, 0, 0, c.width, c.height);
    T.art = { tex: G.tex(c), size: [c.width, c.height], at: [fx / 100, fy / 100, fz] }; T.days = G.layers(list);
  } catch (_) { return null; }

  /* сторінка: календар, над ним полотно, найвище — назва */
  const cells = cal.cells.map((c, i) => Object.assign({ i, box: el('b', c.gone ? 'gone' : c.away ? 'away' : '', c.n), pics: list.some(x => x.d === c.d), none: !me.near.some(x => x.d === c.d) }, c)), byDay = new Map(cells.map(c => [c.d, c]));
  const words = X.words(kit.words(ch)), when = words.querySelector('.gc-when'), card = el('div', 'mk-card gc ' + kit.kind, el('i', 'gc-dim'), words), said = el('span', '', 'Збираю розділ…'), date = el('span', '', when ? when.textContent : '');
  if (when) when.replaceChildren(said, date); if (wide) card.style.setProperty('--z', kit.zoom(ch.title || 'Розділ').toFixed(2));
  const head = el('h3', '', cal.title), week = cal.week && el('p', '', ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'].map(d => el('i', '', d))), root = el('div', 'mk', el('div', 'mk-cal', head, week, cells.map(c => c.box)), G.canvas, card); root.setAttribute('role', 'status'); root.style.opacity = 0; document.body.append(root);
  // дні, з яких нічого не летить: звичайні картинки в клітинках, гаснуть разом із хвилею. Не завантажилися вчасно — з'являться, коли встигнуть
  const still = c => { const x = me.near.find(y => y.d === c.d && y.ok && y !== home && (y.img || /[an]/.test(y.k))); if (!x) return; let n = x.img; if (x.k !== 'p') { n = document.createElement('canvas'); n.width = n.height = 132; tile(n.getContext('2d'), 132, x); } if (x.k === 'o') c.box.classList.add('o'); n.alt = ''; n.style.opacity = 0; c.box.append(n); c.still = n; c.from = Math.max(time, .02 + c.i * .006); };

  // розміри: зверху календар, усе інше місце — картці. На комп'ютері картка такої форми, як у списку розділів
  let L = null, S = null, time = 0;
  function lay() {
    const w = root.clientWidth, h = root.clientHeight, u = wide ? clamp(h / 700, .7, 1.9) : Math.min(w / 390, h / 690), H = h / u, W = w / u, css = getComputedStyle(root), sat = parseFloat(css.paddingTop) / u || 0, sab = parseFloat(css.paddingBottom) / u || 0, gap = 6, c = (350 - gap * 6) / 7, r = cal.rows, x = (W - 350) / 2, HEAD = cal.week ? 66 : 48;
    let ch_, cw, chh, y0;
    if (wide) { cw = Math.min(520, W - 40); chh = cw * .525; ch_ = clamp((H - 44 - HEAD - 24 - chh - gap * (r - 1)) / r, 22, c); y0 = Math.max(18, (H - HEAD - ch_ * r - gap * (r - 1) - 24 - chh) / 2) + HEAD; }
    else { cw = 350; const room = H - sat - HEAD - 18 - 46 - sab * .2; ch_ = clamp((room * .415 - gap * (r - 1)) / r, 28, c); chh = room + 4 - ch_ * r - gap * (r - 1); const spare = Math.max(0, chh - 470); chh -= spare; y0 = sat + 18 + HEAD + spare / 2; }
    const y1 = y0 + ch_ * r + gap * (r - 1), a = { x: (W - cw) / 2, y: y1 + (wide ? 24 : 22), w: cw, h: chh, r: wide ? 28 : 42 }; a.rib = cw / (wide ? 20 : 15);
    const left = Math.max(0, a.x - 90), right = Math.min(W, a.x + a.w + 90); L = { u, H, c, ch: ch_, card: a, base: Math.min(a.w, a.h * .85), view: [left, 0, right - left, H] };
    G.size((right - left) * u, h, right - left); G.canvas.style.left = px(left * u);
    root.style.setProperty('--u', u.toFixed(4) + 'px'); head.style.left = px(x * u); head.style.top = px((y0 - HEAD) * u); if (week) { week.style.left = px(x * u); week.style.top = px((y0 - 25) * u); week.style.width = px(350 * u); }
    cells.forEach((q, i) => { q.x = x + c / 2 + (i % 7) * (c + gap); q.y = y0 + ch_ / 2 + (i / 7 | 0) * (ch_ + gap); Object.assign(q.box.style, { left: px((q.x - c / 2) * u), top: px((q.y - ch_ / 2) * u), width: px(c * u), height: px(ch_ * u) }); });
    Object.assign(card.style, { left: px(a.x * u), top: px(a.y * u), width: px(a.w * u), height: px(a.h * u) }); X.fit(root); L.foot = card.querySelector('.gc-dim').offsetHeight / u;
  }
  // куди саме падає кожен: ніщо не вилазить за краї скла
  const aim = () => { const { card: c, base } = L; S.cov.hit = null; S.list.forEach(q => { const p = SPOTS[q.i % SPOTS.length], w = (q.k === 'a' ? .60 : q.k === 'o' ? .38 : p[2]) * base, m = w / c.w / 2 + .05, v = Math.min(.5, (q.k === 'a' ? w / 3.1 : w) / c.h / 2 + .03); Object.assign(q, { w, sx: clamp(p[0], m, 1 - m), sy: clamp(p[1], v, 1 - v), hit: null }); }); };
  // хто й коли падає
  function plan() {
    const l = list.map((x, i) => ({ i, k: x.k, home: byDay.get(x.d), at: LEAD + i * GAP, ring: x.k === 'o' ? .25 + (x.i * .37) % .6 : 0 })), cov = { at: LEAD + l.length * GAP + .10 }; cov.in = cov.at + FLY * .60; cov.full = cov.in + SPREAD;
    cells.forEach(q => { const n = l.find(z => z.home.i >= q.i); q.off = falls && q.d === home.d ? 1e9 : n ? n.at - (n.home.i - q.i) * .05 : cov.at - .1; });
    S = { list: l, cov, end: cov.full + CLEAR }; aim();
  }
  // обкладинка чекає, доки розділ збережеться: увесь кінець сцени зсувається
  const later = by => { const { cov } = S; cov.at += by; cov.in += by; cov.full += by; S.end += by; };
  // де запис у цю мить: спершу трохи підіймається, потім падає й м'яко гальмує вже у склі
  function where(q, t) {
    const u = clamp((t - q.at) / FLY), e = DROP(u), A = q.home, c = L.card, a = q.k === 'a' ? 3.1 : 1, k = lerp(1, a, smooth(seg(e, 0, .5))), rest = smooth(seg(t - q.at - FLY * .7, 0, 1)), m = smooth(seg(e, .02, .8)), s = smooth(clamp(e * 1.05)), up = 1 + .10 * Math.sin(PI * clamp(u / .34));
    const w = lerp(L.c, q.w, s) * up, h = lerp(L.ch, q.w / a, s) * up;
    return { x: lerp(A.x, c.x + q.sx * c.w, m) + rest * 2 * Math.sin(t * .9 + q.i * 2.1), y: lerp(A.y, c.y + q.sy * c.h, e) - 9 * Math.sin(PI * clamp(u / .30)) * (1 - e) + rest * 2 * Math.cos(t * .8 + q.i * 1.3), w, h: q.k === 'a' ? w / k : h, a: (q.i % 2 ? 1 : -1) * .09 * Math.sin(PI * smooth(u)), r: q.k === 'o' ? lerp(11, w / 2, smooth(seg(e, 0, .3))) : q.k === 'a' ? lerp(11, w / k / 2, smooth(seg(e, 0, .5))) : lerp(11, q.w * .17, e), u, e };
  }
  function coverAt(t) {
    const { cov } = S, c = L.card, A = byDay.get(home.d), u = clamp((t - cov.at) / FLY), e = DROP(u), m = smooth(seg(e, .02, .8)), g = smooth(seg(t, cov.in, cov.full)), up = 1 + .10 * Math.sin(PI * clamp(u / .34)), s = smooth(clamp(e * 1.05)), z = L.base * .46, w = lerp(L.c, z, s) * up, h = lerp(L.ch, z, s) * up;
    return { x: lerp(lerp(A.x, c.x + c.w / 2, m), c.x + c.w / 2, g), y: lerp(lerp(A.y, c.y + c.h * .42, e) - 9 * Math.sin(PI * clamp(u / .30)) * (1 - e), c.y + c.h / 2, g), w: lerp(w, c.w, g), h: lerp(h, c.h, g), r: lerp(lerp(11, 26, e), c.r * .7, g), a: 0, u, e, g };
  }
  // у яку мить нижній край запису торкнувся скла
  const touch = (q, f) => { for (let u = 0; u < 1; u += .02) { const t = q.at + u * FLY, b = f(t); if (b.y + b.h / 2 > L.card.y) return t; } return q.at + FLY; };

  function render() {
    const t = time, { list: l, cov } = S, up = out3(seg(t, 0, .62)), c = Object.assign({}, L.card), waves = [], drops = [], fall = []; let sag = 0; G.clear(); K.screen(L.view);
    for (const q of l) if (t > q.at) fall.push([q, where(q, t)]); const last = falls && t > cov.at ? coverAt(t) : null;
    // поверхня тягнеться назустріч, картка трохи просідає під кожним записом, і по склу розходиться коло
    const enter = (b, id, f) => {
      const top = c.y, k = (b.y + b.h / 2 - top) / (b.h + 26); if (k > 0 && b.u < 1) { const g = smooth(seg(k, 0, .42)) * (1 - smooth(seg(k, .62, 1.15))); if (g > .01) drops.push([clamp(b.x, c.x + c.r + 14, c.x + c.w - c.r - 14), Math.max(b.y + b.h * .10, top + 4 - b.h * .55), Math.min(b.w, b.h * 1.4) * .50 * g, 46 * g]); }
      if (id.hit == null) id.hit = touch(id, f); if (t > id.hit) { const g = t - id.hit; sag += 2.6 * Math.exp(-g * 4.2) * Math.sin(g * 11); if (g < 1.5) waves.push([b.x, top + 6, g, .9]); }
    };
    for (const [q, b] of fall) enter(b, q, x => where(q, x)); if (last && last.g < .5) enter(last, cov, coverAt); c.y += (1 - up) * 46 + sag;
    const alpha = smooth(seg(t, .05, .45)), clear = smooth(seg(t, cov.full - .16, S.end)), flat = smooth(seg(t, cov.full + .06, S.end)), rich = clamp(fall.filter(([, b]) => b.e > .5).length / 6);

    // дні: картинка, що полетить, уже лежить у своїй клітинці. З одного дня летить кілька — видно наступну
    for (const q of cells) {
      const a = smooth(seg(t, .02 + q.i * .006, .26 + q.i * .006)); if (q.still) q.still.style.opacity = (smooth(seg(t, q.from, q.from + .24)) * (1 - smooth(seg(t, q.off, q.off + .34)))).toFixed(3); else if (!q.pics && !q.none && !(falls && q.d === home.d)) still(q);
      if (falls && q.d === home.d && !last && a > .01) K.art(T.art, { x: q.x, y: q.y, w: L.c * lerp(.86, 1, a), h: L.ch * lerp(.86, 1, a), r: 11 }, { a });
      const n = l.find(z => z.home === q && t <= z.at); if (!n || a < .01) continue; const o = n.k === 'o', z = Math.min(L.c, L.ch), s = lerp(.86, 1, a);
      const next = l.find(z => z.home === q && z.at > n.at); if (next && n.at - t < .1) K.pic(T.days, next.i, { x: q.x, y: q.y, w: L.c, h: L.ch, r: 11 });
      K.pic(T.days, n.i, { x: q.x, y: q.y, w: (o ? z : L.c) * s, h: (o ? z : L.ch) * s, r: o ? z / 2 : 11 }, { a });
    }
    // ті, що падають: тінь і сам запис
    const live = fall.filter(([, b]) => b.u < 1).map(([q, b]) => [b, () => K.pic(T.days, q.i, b, { ring: q.ring })]); if (last && last.g < .02) live.push([last, () => K.art(T.art, last)]);
    for (const [b] of live) K.shade(Object.assign({}, b, { y: b.y + 9 * Math.sin(PI * clamp(b.u * 1.2)), w: b.w * .96, h: b.h * .96 }), 15, .55 * Math.sin(PI * clamp(b.u * 1.1 + .04)));
    for (const [, f] of live) f();

    // усередині скла: м'яке світло майбутньої обкладинки й усе, що вже впало
    K.inside(c, () => {
      const whole = { x: c.x + c.w / 2, y: c.y + c.h / 2, w: c.w, h: c.h, r: 0 }; K.art(T.art, { x: whole.x, y: whole.y - 20, w: c.w + 120, h: c.h + 160, r: 0 }, { lod: 5, a: .30 * smooth(seg(t, cov.at, cov.in)) });
      K.lamp({ x: c.x + c.w * (.24 + .05 * Math.sin(t * .7)), y: c.y + c.h * .10, w: c.w * 1.1, h: c.h * .9 }, [.46, .58, .92], .50 * (1 - rich * .3)); K.lamp({ x: c.x + c.w * (.86 - .04 * Math.sin(t * .6)), y: c.y + c.h * .72, w: c.w * .9, h: c.h * .8 }, [.44, .40, .86], .34 * (1 - rich * .3));
      for (const [q, b] of fall) if (b.y + b.h > c.y - 78) {
        const g = smooth(seg(t, q.at + FLY * .74, q.at + FLY * .74 + 1.3)), z = 1 + .62 * g;
        if (g < 1) K.shade(Object.assign({}, b, { y: b.y + 5 }), 12, .42 * (1 - g)); K.pic(T.days, q.i, Object.assign({}, b, { w: b.w * z, h: (q.k === 'a' ? b.h * (1 + .8 * g) : b.h) * z, r: b.r * z }), { ring: q.ring, mist: g * Math.min(b.w, b.h) * .42, blur: g, a: 1 - .10 * g });
      }
      if (last && last.y + last.h > c.y - 78) { if (last.g < 1) K.shade(Object.assign({}, last, { y: last.y + 6 }), 16, .5); K.art(T.art, last); }
      if (!falls) K.art(T.art, whole, { a: smooth(seg(t, cov.in - .3, cov.full)) });
    });
    K.glass(c, { melt: clear, flat, glow: lerp(.16, .55, rich) * (1 - flat), t, foot: L.foot, a: alpha, drops, waves: waves.slice(-4) });
    root.style.opacity = smooth(seg(t, 0, .34)).toFixed(3); card.style.transform = `translateY(${px(((1 - up) * 46 + sag) * L.u)})`; card.style.opacity = smooth(seg(t, .15, .5)).toFixed(3); said.style.opacity = (1 - smooth(seg(clear, .1, .5))).toFixed(3); date.style.opacity = smooth(seg(clear, .5, .9)).toFixed(3);
  }

  const size = () => { lay(); aim(); }, tap = () => { if (time > .5) rush = true; };
  try { lay(); plan(); render(); } catch (_) { root.remove(); return null; }
  window.addEventListener('resize', size); root.addEventListener('pointerdown', tap);
  // темп завжди спокійний. Торкнулися екрана — картка відкривається одразу (щойно розділ збережено). Відеокарта не встигає (менш як 14 кадрів на секунду) — так само: краще без сцени, ніж ривками
  const cut = await new Promise(res => {
    let was = 0, over = false, n = 0, heavy = 0; const end = x => { if (over) return; over = true; clearTimeout(late); res(x); }, late = setTimeout(() => saved.then(() => end(true), () => end(true)), (S.end + 7) * 1000);
    const tick = now => {
      if (over) return; const gap = was ? now - was : 0, dt = Math.min(gap / 1000, .05); was = now; time += dt; if (++n > 3 && gap < 1000) { heavy = gap > 70 ? heavy + 1 : 0; if (heavy > 6) rush = true; } if (!ready && time > S.cov.at - .05) later(dt);
      if (broke || G.lost()) { if (broke || ready) return end(true); } else { try { render(); } catch (_) { return saved.then(() => end(true), () => end(true)); } }
      if (ready && (time >= S.end || rush)) return end(time < S.end); requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  window.removeEventListener('resize', size); root.removeEventListener('pointerdown', tap);
  const end = () => { root.remove(); me.end(); };
  if (broke) { await X.run(200, k => { root.style.opacity = 1 - k; }); end(); return null; }
  const r = L.card, u = L.u, k = Math.max(r.w * u / shot.iw, r.h * u / shot.ih) * fz;
  return { end, start: { card, from: { x: r.x * u, y: r.y * u, w: r.w * u, h: r.h * u, r: r.r * u }, shot, at: { k, x: (r.w * u - shot.iw * k) * fx / 100, y: (r.h * u - shot.ih * k) * fy / 100 }, same: !wide && !card.classList.contains('own') && !card._cut, fade: cut ? .34 : 0, on: e => { root.style.opacity = 1 - smooth(clamp(e * 1.6)); } } };
}

window.CSMake = { prepare, warm, play, calendar, choose };
})();
