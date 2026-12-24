/* Chapters: картинка превʼю розділу (2.11.0, 24.12.2026). Telegram, WhatsApp та iMessage показують її під посиланням на розділ.
   Вигляд — «розворот книги»: ліворуч фото з обкладинки (вертикальне видно майже цілим), праворуч сторінка в темі розділу з назвою
   й датами. Розділ без фото на обкладинці — титульна сторінка: назва й дати посередині.
   Малює сам телефон або програма на комп’ютері, коли створюють чи оновлюють посилання; картинка лежить у Google Drive автора поруч
   зі сторінкою розділу (chapters/links/). Файл однаковий у телефоні (chapters-mobile/preview-card.js) і в програмі
   (ui/preview-card.js): змінили один — скопіюйте в другий (перевіряє tests/phone/card_test.js). */
(function () {
'use strict';
const W = 1200, H = 630;  // розмір, який месенджери показують великою картинкою
const REV = 1;            // змінили вигляд картинки — збільште число: відкриті посилання перемалюють її самі
const MAX_BYTES = 300000; // WhatsApp не показує важких картинок
const SANS = '-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif', SERIF = 'Georgia,"Iowan Old Style","Times New Roman",serif';
// кольори тем розділу (chapter-page.css); «Авто» малюємо темною: яка тема в того, хто отримає посилання, невідомо
const THEMES = {
  dark: { page: '#1c1c1e', t: '#f5f5f7', t2: '#98989f', line: '#48484c', fold: 'rgba(0,0,0,.42)', head: SANS },
  light: { page: '#ffffff', t: '#1d1d1f', t2: '#6e6e73', line: '#c7c7cc', fold: 'rgba(60,45,25,.16)', head: SANS },
  paper: { page: '#faf6ee', t: '#2a2622', t2: '#8a7e70', line: '#cfc4b3', fold: 'rgba(60,45,25,.16)', head: SERIF }
};

// дати коротко: «3 жовтня 2026 — 9 жовтня 2026» → «3–9 жовтня 2026», «28 вересня 2026 — 3 жовтня 2026» → «28 вересня — 3 жовтня 2026»
function dates(s) {
  s = String(s == null ? '' : s).trim();
  const m = /^(\d{1,2}) (\S+) (\d{4}) — (\d{1,2}) (\S+) (\d{4})$/.exec(s);
  if (!m || m[3] !== m[6]) return s;
  if (m[2] === m[5] && m[1] === m[4]) return `${m[1]} ${m[2]} ${m[3]}`;
  return m[2] === m[5] ? `${m[1]}–${m[4]} ${m[5]} ${m[6]}` : `${m[1]} ${m[2]} — ${m[4]} ${m[5]} ${m[6]}`;
}
// мітка картинки: змінилося те, що на ній видно, — змінилася й мітка. o: { title, dates, theme, cover (яке фото), fx, fy }
function mark(o) {
  const s = JSON.stringify([REV, o.title || '', o.dates || '', o.theme || '', o.cover || '', o.cover ? [o.fx, o.fy] : 0]);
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

// фото у своє поле: зайве зрізаємо з того боку, який людина вибрала, коли рухала обкладинку пальцем
function photo(g, img, x, y, w, h, fx, fy) {
  const iw = img.naturalWidth, ih = img.naturalHeight, k = Math.max(w / iw, h / ih), sw = w / k, sh = h / k;
  g.drawImage(img, (iw - sw) * fx / 100, (ih - sh) * fy / 100, sw, sh, x, y, w, h);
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

/* o: { title, dates, theme, fx, fy } — назва, дати (вже короткі), тема розділу, яку частину фото показати (у відсотках, як на обкладинці).
   src — фото обкладинки (Blob або адреса) чи null. Повертає JPEG */
async function draw(o, src) {
  const img = src ? await picture(src) : null;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { alpha: false }), th = THEMES[o.theme] || THEMES.dark;
  const title = String(o.title || '').replace(/\s+/g, ' ').trim() || 'Розділ', when = String(o.dates || '').replace(/\s+/g, ' ').trim();
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.textBaseline = 'alphabetic';
  g.fillStyle = th.page; g.fillRect(0, 0, W, H);
  const P = 54;
  let x = 120, max = W - 240, big = 116, mid = true;  // без фото: титульна сторінка
  if (img) {
    // горизонтальне фото займає майже квадрат, вертикальне — три чверті висоти завширшки: так на ньому майже нічого не зрізається
    const w = Math.round(Math.max(H * 0.75, Math.min(H * 0.95, H * img.naturalWidth / img.naturalHeight)));
    photo(g, img, 0, 0, w, H, num(o.fx), num(o.fy));
    const sh = g.createLinearGradient(w, 0, w + 46, 0);  // тінь біля корінця
    sh.addColorStop(0, th.fold); sh.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sh; g.fillRect(w, 0, 46, H);
    x = w + P; max = W - w - P * 2 + 12; big = 92; mid = false;
  }
  const at = (s, k) => mid ? (W - width(g, s, k)) / 2 : x;
  // дати — одним рядком, а довгі — двома, з переносом лише після тире: «28 вересня 2026 —» / «3 жовтня 2027»
  let d = { l: [] };
  if (when) {
    const f = z => `400 ${z}px ${th.head}`, one = when.replace(/ /g, '\u00a0');
    g.font = f(36);
    d = width(g, one, 0) <= max ? fit(g, one, max, () => 1, 44, 36, f, 0) : fit(g, when.replace(/ (?!\d+ \S+ \d{4}$)/g, '\u00a0'), max, () => 2, 44, 30, f, 0);
  }
  const top = P, room = H - P * 2 - 62, under = d.l.length ? 58 + d.l.length * 54 : 0;
  // назва: короткі слова («у», «на») не лишаються самі в кінці рядка; рядків — скільки вміщується у висоту, але не більше п’яти
  const t = fit(g, title.replace(/(^| )(\S{1,2}) (?=\S)/g, '$1$2\u00a0'), max, z => Math.max(1, Math.min(5, Math.floor((room - under) / (z * 1.08)))), big, 46, z => `700 ${z}px ${th.head}`, -0.03);
  const lh = t.z * 1.08;
  let y = top + Math.max(0, (room - t.l.length * lh - under) / 2) + t.z * 0.84;
  g.fillStyle = th.t; g.font = `700 ${t.z}px ${th.head}`;
  for (const l of t.l) { put(g, l, at(l, t.k), y, t.k); y += lh; }
  if (d.l.length) {
    y += 30 - lh + t.z * 0.24;
    g.fillStyle = th.line; g.fillRect(mid ? (W - 64) / 2 : x, y, 64, 3);
    g.fillStyle = th.t2; g.font = `400 ${d.z}px ${th.head}`;
    y += 66;
    for (const l of d.l) { put(g, l, at(l, 0), y, 0); y += 54; }
  }
  g.fillStyle = th.t2; g.font = `600 30px ${SANS}`; g.globalAlpha = 0.85;
  put(g, 'Chapters', at('Chapters', 0), H - P + 6, 0);
  return jpeg(c);
}
window.ChapterCard = { W, H, dates, mark, draw };
})();
