/* Rozdily: скляна картка розділу (3-тя версія, 30.12.2026). Тут два малюнки з одного скла:
   1) картинка превʼю — її Telegram, WhatsApp та iMessage показують під посиланням на розділ (2.11.0). Малює сам телефон або програма на
      комп’ютері, коли створюють чи оновлюють посилання; картинка лежить у Google Drive автора поруч зі сторінкою розділу (chapters/links/);
   2) ребристе скло для карток у списку розділів (pane, light — cards.js).
   Вигляд: фото на всю картку, ліва частина — під товстим ребристим склом, унизу назва й дати. Фото зсуваємо так, щоб головне на ньому
   було праворуч від скла, а під склом його продовжує відбиток. Розділ без фото на обкладинці — м’яке кольорове світло замість знімка.
   Файл однаковий у телефоні (chapters-mobile/preview-card.js) і в програмі (ui/preview-card.js): змінили один — скопіюйте в другий
   (перевіряє tests/phone/card_test.js). */
(function () {
'use strict';
const W = 1200, H = 630;  // розмір, який месенджери показують великою картинкою
const REV = 3;            // змінили вигляд картинки — збільште число: відкриті посилання перемалюють її самі
const MAX_BYTES = 300000; // WhatsApp не показує важких картинок
const SANS = '-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif';
const CUT = 600, RIB = 60;  // скільки картинки закриває скло і яка завширшки одна грань

// дати коротко: «3 жовтня 2026 — 9 жовтня 2026» → «3–9 жовтня 2026», «28 вересня 2026 — 3 жовтня 2026» → «28 вересня — 3 жовтня 2026»
function dates(s) {
  s = String(s == null ? '' : s).trim();
  const m = /^(\d{1,2}) (\S+) (\d{4}) — (\d{1,2}) (\S+) (\d{4})$/.exec(s);
  if (!m || m[3] !== m[6]) return s;
  if (m[2] === m[5] && m[1] === m[4]) return `${m[1]} ${m[2]} ${m[3]}`;
  return m[2] === m[5] ? `${m[1]}–${m[4]} ${m[5]} ${m[6]}` : `${m[1]} ${m[2]} — ${m[4]} ${m[5]} ${m[6]}`;
}
// мітка картинки: змінилося те, що на ній видно, — змінилася й мітка. o: { title, dates, cover (яке фото), fx, fy, fz (у скільки разів наближене) }
function mark(o) {
  const s = JSON.stringify([REV, o.title || '', o.dates || '', o.cover || '', o.cover ? [o.fx, o.fy, ...(o.fz > 1 ? [o.fz] : [])] : 0]);
  let x = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; }
  return x.toString(36) + s.length.toString(36);
}

/* --- текст: відстань між літерами, рядки, розмір --- */
const SPACED = 'letterSpacing' in CanvasRenderingContext2D.prototype;  // старі iPhone не вміють: ставимо літери самі
const glyphs = s => window.Intl && Intl.Segmenter ? [...new Intl.Segmenter('uk', { granularity: 'grapheme' }).segment(s)].map(x => x.segment) : Array.from(s);
function width(g, s, k) {
  if (!SPACED) return g.measureText(s).width + k * glyphs(s).length;
  g.letterSpacing = k + 'px';
  return g.measureText(s).width;
}
function put(g, s, x, y, k) {
  if (SPACED || !k) { if (SPACED) g.letterSpacing = k + 'px'; g.fillText(s, x, y); return; }
  let before = '', n = 0;
  for (const c of glyphs(s)) { before += c; g.fillText(c, x + g.measureText(before).width - g.measureText(c).width + k * n++, y); }
}
// рядки: переносимо лише на звичайних пробілах. hard — слово, довше за рядок, розрізаємо
function wrap(g, s, max, k, hard) {
  const out = []; let cur = '';
  for (let word of s.split(' ')) {
    if (cur && width(g, cur + ' ' + word, k) <= max) { cur += ' ' + word; continue; }
    if (cur) out.push(cur);
    while (hard && width(g, word, k) > max) {
      const a = glyphs(word); let n = a.length;
      while (n > 1 && width(g, a.slice(0, n).join(''), k) > max) n--;
      out.push(a.slice(0, n).join('')); word = a.slice(n).join('');
      if (n >= a.length) break;
    }
    cur = word;
  }
  if (cur) out.push(cur);
  return out;
}
// найбільший розмір (from…to), за якого текст уміщується в n(розмір) рядків, а рядки — якомога рівніші. Не вміщується й
// найменшим — кінець замінює «…»
function fit(g, s, max, rows, from, to, font, em) {
  for (let z = from; ; z -= 2) {
    const last = z <= to, k = em * z, n = rows(z);
    g.font = font(z);
    let l = wrap(g, s, max, k, last);
    if (!last && (l.length > n || l.some(x => width(g, x, k) > max))) continue;
    if (l.length > n) {
      l.length = n;
      const a = glyphs(l[n - 1]);
      while (a.length > 1 && width(g, a.join('').trimEnd() + '…', k) > max) a.pop();
      l[n - 1] = a.join('').trimEnd() + '…';
    } else for (let m = max - 8; l.length > 1 && m > max / 2; m -= 8) {
      const e = wrap(g, s, m, k, last);
      if (e.length > l.length || e.some(x => width(g, x, k) > m)) break;
      l = e;
    }
    return { z, k, l };
  }
}

/* --- фото під склом --- */
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, smooth = t => t * t * (3 - 2 * t);
/* Де стоїть фото на картці w × h, ліві cut точок якої закриває скло. Головне на фото — середина того, що видно на обкладинці розділу
   (кадр 4:5 з точкою fx, fy, яку людина вибрала пальцем, наближений у fz разів; 2.22.0, стоячий — з 2.26.0): ставимо його посередині відкритої частини.
   Зліва від фото може лишитися місце — воно завжди під склом, і там відбиток. Повертає масштаб і лівий верхній кут фото */
function spot(iw, ih, w, h, cut, fx, fy, fz) {
  const z = fz > 1 ? fz : 1, f = iw / ih, a = Math.min(1, .8 / f) / z, b = Math.min(1, f / .8) / z, cx = a / 2 + (1 - a) * fx / 100, cy = b / 2 + (1 - b) * fy / 100;
  const most = cut * .88, k = Math.max((w - most) / iw, h / ih) * z, pw = iw * k, ph = ih * k;
  return { k, x: clamp((cut + w) / 2 - cx * pw, w - pw, most), y: clamp(h * .46 - cy * ph, h - ph, 0) };
}
// фото й відбиток зліва від нього
function lay(g, img, iw, ih, at) {
  const pw = iw * at.k, ph = ih * at.k;
  g.drawImage(img, 0, 0, iw, ih, at.x, at.y, pw, ph);
  if (at.x > 0) { g.save(); g.translate(at.x + 1, 0); g.scale(-1, 1); g.drawImage(img, 0, 0, iw, ih, 0, at.y, pw, ph); g.restore(); }
}
/* Ребристе скло. src — точки того, що лежить під ним, q — скільки точок у одиниці розміру. o: { cut, w, h — скільки закриває скло й
   розмір картки, rib — ширина грані, r — скруглення картки, rim — чи є в скла товстий край ліворуч, угорі й унизу }.
   Кожна грань — вузька лінза: стискає картинку всередині себе, розмиває її вздовж, а червоне й синє трохи розходяться, як у призмі */
const TAPS = 13, KR = [], KG = [], KB = [];
{ const add = (a, m) => { let s = 0; for (let i = 0; i < TAPS; i++) s += a[i] = Math.max(0, 1.05 - Math.abs(i / 6 - 1 - m)); for (let i = 0; i < TAPS; i++) a[i] /= s; }; add(KR, .42); add(KG, 0); add(KB, -.42); }
const NOISE = (() => { const a = new Float32Array(4096); let x = 7; for (let i = 0; i < 4096; i++) { x = Math.imul(x, 1103515245) + 12345 & 0x7fffffff; a[i] = (x / 0x7fffffff - .5) * 7.6; } return a; })();
function ribbed(src, q, o) {
  const { cut, w, h, rib, r = 0, rim } = o, X = Math.round(cut * q), Y = Math.round(h * q), out = new ImageData(X, Y), S = src.data, D = out.data, SW = src.width, SH = src.height;
  const at = new Int32Array(X * TAPS), mul = new Float32Array(X), plus = new Float32Array(X), bend = new Float32Array(X), px = (v, n) => clamp(Math.round(v * q - .5), 0, n - 1);
  for (let x = 0; x < X; x++) {
    const u = (x + .5) / q, s = (u / rib % 1 - .5) * 2, edge = smooth(clamp((Math.abs(s) - .72) / .28, 0, 1)), lit = .17 * Math.exp(-(((s + .93) / .075) ** 2)) + .03 * (1 - s * s);
    bend[x] = rib * .5 * s * (.95 + .95 * s * s); mul[x] = 1 - .12 * s - .2 * edge * (s > 0 ? 1 : 0) + lit; plus[x] = lit * .55 * 255;
    for (let i = 0; i < TAPS; i++) at[x * TAPS + i] = px(u + bend[x] + (i / 6 - 1) * rib * .27, SW) * 4;
  }
  for (let y = 0; y < Y; y++) {
    const v = (y + .5) / q, row = px(v, SH) * SW * 4, sky = (.055 * (1 - smooth(clamp(v / h / .55, 0, 1))) + .02) * 255;
    for (let x = 0; x < X; x++) {
      const u = (x + .5) / q, to = (y * X + x) * 4; let R = 0, G = 0, B = 0, a = 1, d = -99, nx = 0, ny = 0, lens = 0;
      if (rim && (u < 25 || v < 25 || v > h - 25)) {
        const cx = u - w / 2, cy = v - h / 2, ax = Math.abs(cx) - w / 2 + r, ay = Math.abs(cy) - h / 2 + r, mx = Math.max(ax, 0), my = Math.max(ay, 0), l = Math.hypot(mx, my);
        d = Math.min(Math.max(ax, ay), 0) + l - r; if (d * q > .5) continue;
        if (l > 0) { nx = mx / l * Math.sign(cx); ny = my / l * Math.sign(cy); } else if (ax > ay) nx = Math.sign(cx); else ny = Math.sign(cy);
        lens = (1 - clamp(-d / 24, 0, 1)) ** 2.6; a = clamp(.5 - d * q, 0, 1);
      }
      if (lens > .002) {
        const sp = rib * .27 + lens * 5, vx = u - nx * lens * 32 + bend[x], vy = v - ny * lens * 32;
        for (let i = 0; i < TAPS; i++) { const f = i / 6 - 1, j = px(clamp(vy + ny * f * lens * 3, 1, h - 1), SH) * SW * 4 + px(clamp(vx + f * sp + nx * f * lens * 3, 1, w - 1), SW) * 4; R += S[j] * KR[i]; G += S[j + 1] * KG[i]; B += S[j + 2] * KB[i]; }
      } else for (let i = 0, k = x * TAPS; i < TAPS; i++) { const j = row + at[k + i]; R += S[j] * KR[i]; G += S[j + 1] * KG[i]; B += S[j + 2] * KB[i]; }
      let m = mul[x], p = plus[x] + sky + NOISE[x * 7 + y * 131 & 4095];
      if (d > -24) {  // товстий край: темна смужка всередині й світла кромка, яскравіша там, де на неї падає світло
        const lit = -.6 * nx - .8 * ny, side = Math.max(lit, 0) ** 2.2 + .62 * Math.max(-lit, 0) ** 3, dark = 1 - .3 * Math.exp(-(((d + 3.6) / 1.7) ** 2));
        m *= dark; p = p * dark + (Math.exp(-(((d + 1) / .8) ** 2)) * (.12 + .95 * side) + Math.exp(-(((d + 6) / 5) ** 2)) * (.05 + .16 * side) + lens * lens * .05) * 255;
      }
      D[to] = R * m + p; D[to + 1] = G * m + p; D[to + 2] = B * m + p; D[to + 3] = a * 255;
    }
  }
  return out;
}
const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const size = i => [i.naturalWidth || i.width, i.naturalHeight || i.height];
/* Скляна частина картки окремою картинкою (canvas): її кладуть на фото ліворуч. o: { w, h, cut, rib, r, rim, q, fx, fy, fz } */
function pane(img, o) {
  const { w, h, cut, rib, q } = o, [iw, ih] = size(img), at = o.at || spot(iw, ih, w, h, cut, num(o.fx), num(o.fy), o.fz), sw = cut + rib * 1.4;
  // спершу вдвічі менше, потім назад: скло трохи матове, і це прибирає зерно
  const a = sheet(sw * q / 2, h * q / 2), g = a.getContext('2d'); g.imageSmoothingQuality = 'high'; g.setTransform(q / 2, 0, 0, q / 2, 0, 0); lay(g, img, iw, ih, at);
  const b = sheet(sw * q, h * q), e = b.getContext('2d', { willReadFrequently: true }); e.imageSmoothingQuality = 'high'; e.drawImage(a, 0, 0, b.width, b.height);
  const c = sheet(cut * q, h * q); c.getContext('2d').putImageData(ribbed(e.getImageData(0, 0, b.width, b.height), q, o), 0, 0); return c;
}
/* Розділ без фото: темне тло і два м’які світла. Кольори — за назвою, щоб картки в списку відрізнялися */
const GLOW = [['#4d6df0', '#7a4ee0'], ['#1f9fb8', '#3f5fd8'], ['#e0683f', '#a83c7c'], ['#2f9d6e', '#2c6fb0'], ['#b9557f', '#5a4fd0'], ['#c98a2e', '#b4483f']];
function light(name, w, h) {
  let n = 0; for (const c of String(name || '')) n = n * 31 + c.codePointAt(0) >>> 0;
  const c = sheet(w, h), g = c.getContext('2d'), [p, s] = GLOW[n % GLOW.length], z = Math.max(w, h);
  g.fillStyle = '#141418'; g.fillRect(0, 0, w, h);
  for (const [t, x, y, r, a] of [[p, .22, .12, .72, .85], [s, .92, .62, .66, .8], [p, .5, 1.1, .5, .45]]) { const f = g.createRadialGradient(x * w, y * h, 0, x * w, y * h, r * z); f.addColorStop(0, t); f.addColorStop(1, t + '00'); g.globalAlpha = a; g.fillStyle = f; g.fillRect(0, 0, w, h); }
  return c;
}
// src — файл (Blob) або адреса картинки в самій програмі. Фото з телефона показуємо так, як його тримали (EXIF враховує сам браузер)
async function picture(src) {
  const url = src instanceof Blob ? URL.createObjectURL(src) : src, img = new Image();
  try {
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('photo')); img.src = url; });
    if (img.decode) await img.decode().catch(() => {});
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('photo');
    return img;
  } finally { if (url !== src) setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
async function jpeg(c) {
  let b = null;
  for (const q of [0.86, 0.76, 0.64]) {
    b = await new Promise(res => c.toBlob(res, 'image/jpeg', q));
    if (!b) throw new Error('toBlob');
    if (b.size <= MAX_BYTES) break;
  }
  return b;
}
const num = v => typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(100, v)) : 50;

// наскільки світлий шматок картинки: 0 — чорний, 1 — білий
function bright(c, x, y, w, h) {
  const s = sheet(24, 12), g = s.getContext('2d', { willReadFrequently: true }); g.drawImage(c, x, y, w, h, 0, 0, 24, 12);
  const p = g.getImageData(0, 0, 24, 12).data; let n = 0;
  for (let i = 0; i < p.length; i += 4) n += p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11;
  return n / (p.length / 4) / 255;
}
/* Картинка превʼю. o: { title, dates, fx, fy, fz } — назва, дати (вже короткі), яку частину фото показати (як на обкладинці: місце у відсотках і наближення).
   src — фото обкладинки (Blob або адреса) чи null. Повертає JPEG */
async function draw(o, src) {
  const img = src ? await picture(src) : null, c = sheet(W, H), g = c.getContext('2d', { alpha: false });
  const title = String(o.title || '').replace(/\s+/g, ' ').trim() || 'Розділ', when = String(o.dates || '').replace(/\s+/g, ' ').trim();
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.textBaseline = 'alphabetic';
  const art = img || light(title, W, H), [iw, ih] = size(art), at = img ? spot(iw, ih, W, H, CUT, num(o.fx), num(o.fy), o.fz) : { k: 1, x: 0, y: 0 };
  lay(g, art, iw, ih, at);
  g.drawImage(pane(art, { w: W, h: H, cut: CUT, rib: RIB, q: 1, at }), 0, 0);
  // край скла: тоненька світла риска й тінь праворуч від неї
  const sh = g.createLinearGradient(CUT, 0, CUT + 64, 0); sh.addColorStop(0, 'rgba(0,0,0,.32)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = sh; g.fillRect(CUT, 0, 64, H); g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(CUT, 0, 3, H);
  // назва й дати внизу ліворуч. Назва — до чотирьох рядків; короткі слова («у», «на») не лишаються самі в кінці рядка
  const x = 60, max = W - 2 * x, foot = 58;
  let d = null;
  if (when) {
    const f = z => `500 ${z}px ${SANS}`, one = when.replace(/ /g, '\u00a0'); g.font = f(36);
    d = width(g, one, 0) <= max ? fit(g, one, max, () => 1, 46, 36, f, 0) : fit(g, when.replace(/ (?!\d+ \S+ \d{4}$)/g, '\u00a0'), max, () => 2, 46, 30, f, 0);
  }
  const under = d ? d.l.length * d.z * 1.3 + 20 : 0;
  const t = fit(g, title.replace(/(^| )(\S{1,2}) (?=\S)/g, '$1$2\u00a0'), max, z => z > 88 ? 2 : z > 68 ? 3 : 4, 112, 52, z => `700 ${z}px ${SANS}`, -0.03), lh = t.z * 1.05;
  const top = H - foot - under - t.l.length * lh;
  // затемнення під текстом: починається трохи вище за назву, а на світлому фото густіше
  const lum = bright(c, 0, Math.max(0, top - 20), W, H - Math.max(0, top - 20));
  const more = clamp((lum - .3) * .55, 0, .3), y0 = Math.max(0, top - 190), dim = g.createLinearGradient(0, y0, 0, H), k = clamp((top - y0) / (H - y0), 0, .8);
  dim.addColorStop(0, `rgba(0,0,0,${y0 ? 0 : (.25 + more).toFixed(2)})`); dim.addColorStop(k, `rgba(0,0,0,${(.32 + more).toFixed(2)})`); dim.addColorStop(1, `rgba(0,0,0,${(.66 + more).toFixed(2)})`);
  g.fillStyle = dim; g.fillRect(0, y0, W, H - y0);
  let y = top + t.z * .86; g.fillStyle = '#fff'; g.font = `700 ${t.z}px ${SANS}`;
  for (const l of t.l) { put(g, l, x, y, t.k); y += lh; }
  if (d) { y = H - foot - d.l.length * d.z * 1.3 + d.z * 1.02; g.fillStyle = 'rgba(255,255,255,.86)'; g.font = `500 ${d.z}px ${SANS}`; for (const l of d.l) { put(g, l, x, y, 0); y += d.z * 1.3; } }
  if (top > 130) {  // слово Rozdily вгорі ліворуч; на світлому фото — теж із легким затемненням
    const l = clamp((bright(c, 40, 30, 220, 70) - .42) * 1.1, 0, .5);
    if (l) { const f = g.createRadialGradient(0, 0, 0, 0, 0, 1); f.addColorStop(0, `rgba(0,0,0,${l.toFixed(2)})`); f.addColorStop(.55, `rgba(0,0,0,${(l * .62).toFixed(2)})`); f.addColorStop(1, 'rgba(0,0,0,0)'); g.save(); g.setTransform(330, 0, 0, 190, 90, 40); g.fillStyle = f; g.fillRect(-1, -1, 2, 2); g.restore(); }
    g.fillStyle = 'rgba(255,255,255,.88)'; g.font = `600 32px ${SANS}`; put(g, 'Rozdily', x, 78, 0);
  }
  return jpeg(c);
}
window.ChapterCard = { W, H, dates, mark, draw, spot, pane, light, picture };
})();
