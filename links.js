/* Rozdily: посилання в записах (2.24.0) — у «Хронології», у «Дні», у розділі й у вікні програми на комп’ютері (вона бере цей самий файл).
   Під словами стоїть рядок із картинкою й назвою сторінки.
   Чужу сторінку браузер прочитати не дає, тому адреса один раз проходить через помічника (functions/look.js): він повертає назву й картинку
   і нічого не зберігає. Тут картинка стає маленькою (200 × 200 точок, близько 8 КБ) і лежить у пам’яті телефона, тож удруге нікуди не йдемо.
   Питаємо лише про ті посилання, які вже близько на екрані. Адреси з приватних записів не надсилаємо зовсім */
(() => {
'use strict';
const BOX = 'rozdily-links', SIDE = 200, MAX = 1500, AT_ONCE = 3, DAY = 864e5;
const base = () => String((window.CHAPTERS_CONFIG || {}).linkBase || '').trim();
let dbp = null;
const db = () => dbp || (dbp = new Promise((res, rej) => {
  const q = indexedDB.open(BOX, 1);
  q.onupgradeneeded = () => q.result.createObjectStore('l', { keyPath: 'u' });
  q.onsuccess = () => { q.result.onversionchange = () => { q.result.close(); dbp = null; }; res(q.result); };
  q.onerror = () => rej(q.error);
}).catch(e => { dbp = null; throw e; }));
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('l', mode), q = fn(t.objectStore('l')); t.oncomplete = () => res(q && q.result); t.onerror = t.onabort = () => rej(t.error); }); };

const mem = new Map();  // адреса → { u, t: назва, s: сайт, p: картинка (data:…) або '', at: коли питали, n: скільки разів поспіль не вийшло }
let era = 0;
const boot = tx('readonly', s => s.getAll()).then(l => {
  (l || []).forEach(x => { if (!mem.has(x.u)) mem.set(x.u, x); });
  if (l && l.length > MAX) { const old = l.sort((a, b) => a.at - b.at).slice(0, l.length - MAX); tx('readwrite', s => { old.forEach(x => { mem.delete(x.u); s.delete(x.u); }); }).catch(() => {}); }
}).catch(() => {});

const key = url => { try { const u = new URL(url); u.hash = ''; return u.href; } catch (e) { return ''; } };
const peek = url => mem.get(key(url)) || null;
// чи час питати: картинку оновлюємо раз на пів року, сторінку без картинки — раз на місяць, а яка не відповіла — за день, тиждень, місяць
const due = x => !x || Date.now() - x.at > DAY * (x.p ? 180 : x.n ? [1, 7, 30][Math.min(x.n, 3) - 1] : 30);

const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
async function small(blob) {
  const u = URL.createObjectURL(blob);
  try {
    const i = new Image(); await new Promise((res, rej) => { i.onload = res; i.onerror = rej; i.src = u; });
    const w = i.naturalWidth, h = i.naturalHeight, side = Math.min(w, h); if (side < 40) return '';
    const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = c.height = SIDE; x.fillStyle = '#fff'; x.fillRect(0, 0, SIDE, SIDE); x.imageSmoothingQuality = 'high';
    x.drawImage(i, (w - side) / 2, (h - side) * .3, side, side, 0, 0, SIDE, SIDE);
    return c.toDataURL('image/jpeg', .82);
  } finally { URL.revokeObjectURL(u); }
}
async function pull(url) {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 25000);
  try {
    // у вікні програми помічник — вона сама («/»): такі запити стають у спільну чергу браузера, щоб їх не було забагато водночас
    const r = await fetch(`${base()}look?u=${b64(url)}`, { credentials: base() === '/' ? 'same-origin' : 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: stop.signal }), h = r.headers.get('x-look');
    if (r.status === 502 || r.status === 400) return { bad: 1 };
    if (!h || (r.status !== 200 && r.status !== 204)) return null;  // відповів не помічник або його ще немає: спитаємо іншим разом
    let o = {}; try { o = JSON.parse(unb64(h)) || {}; } catch (e) {}
    return { t: String(o.t || '').slice(0, 200), s: String(o.s || '').slice(0, 80), p: r.status === 200 ? await small(await r.blob()).catch(() => '') : '' };
  } finally { clearTimeout(t); }
}

const wait = new Map(), queue = [], fails = new Map(); let going = 0;  // wait: адреса → обіцянка, що про неї питають
function next() {
  while (going < AT_ONCE && queue.length) {
    const j = queue.shift(), my = era; going++;
    pull(j.k).then(r => {
      if (my !== era) return; const was = mem.get(j.k); if (!r) { fails.set(j.k, (fails.get(j.k) || 0) + 1); return; }
      const x = r.bad ? { ...(was || { u: j.k, t: '', s: '', p: '' }), at: Date.now(), n: ((was && was.n) || 0) + 1 } : { u: j.k, t: r.t, s: r.s, p: r.p || (was && was.p) || '', at: Date.now(), n: 0 };
      mem.set(j.k, x); tx('readwrite', s => s.put(x)).catch(() => {});
    }).catch(() => { fails.set(j.k, (fails.get(j.k) || 0) + 1); }).finally(() => { going--; wait.delete(j.k); j.done(mem.get(j.k) || null); next(); });
  }
}
// спитати про адресу; повертає те, що вже знаємо чи щойно дізналися
async function want(url) {
  await boot; const k = key(url), x = mem.get(k) || null; if (!k || !due(x) || !base() || navigator.onLine === false || (fails.get(k) || 0) > 1) return x;
  if (!wait.has(k)) wait.set(k, new Promise(done => { queue.push({ k, done }); }));
  const p = wait.get(k); next(); return p;
}
// перед тим як складати сторінку розділу: дочекатися картинок, але не довше за ms
async function ready(urls, ms) {
  await boot; const l = [...new Set(urls)].filter(u => due(peek(u))); if (!l.length || !ms) return;
  await Promise.race([Promise.all(l.map(u => want(u).catch(() => null))), new Promise(r => setTimeout(r, ms))]);
}

/* ---------- слова й рядки ---------- */
const esc = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// адреси в словах (уже безпечних для сторінки) стають живими. Показуємо їх коротше: без https:// і без довгого хвоста, обриваємо на межі частин
const words = safe => safe.replace(/(https?:\/\/[^\s<]+)/g, m => {
  let u = m, tail = '';
  while (u && '.,;:!?)»'.includes(u[u.length - 1])) { tail = u[u.length - 1] + tail; u = u.slice(0, -1); }
  let t = u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''); if (!t) return m;
  if (t.length > 36 && !t.slice(0, 33).includes('&')) { const s = t.slice(0, 33), k = s.lastIndexOf('/'); t = k > t.indexOf('/') ? `${s.slice(0, k)}/…` : `${s.slice(0, 32)}…`; tail = tail.replace(/^\.+/, ''); }
  return `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>${tail}`;
});
/* Рядки посилань. Адресу, яка стоїть у тексті окремим рядком, з тексту прибираємо: її показує рядок із картинкою. links — посилання самої публікації:
   [{ url, title }]. Картинки чи назви ще не знаємо — на їхньому місці значок і адреса сайту. Повертає { txt, rows, urls }; такі самі рядки
   складає для розділу програма на комп’ютері (chapters.py, link_rows) */
const SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="', ICON = `${SVG}M10 13.500a4.200 4.200 0 0 0 6.100.300l3-3a4.200 4.200 0 0 0-6-6l-1.400 1.400M14 10.500a4.200 4.200 0 0 0-6.100-.300l-3 3a4.200 4.200 0 0 0 6 6l1.400-1.400"/></svg>`, GO = `${SVG}M7 17 17 7M8.500 7H17v8.500"/></svg>`;
function split(txt, links) {
  const list = [], seen = new Set();
  const add = (url, title) => {  // false — це не адреса
    let u; try { u = new URL(url); } catch (_) { return false; }
    const key = u.href.replace(/\/$/, ''); if (seen.has(key)) return true; seen.add(key);
    const host = ((/^https?:\/\/(?:[^/?#]*@)?([^/?#]+)/i.exec(url) || [])[1] || u.host).toLowerCase().replace(/^www\./, '');  // як записали: «приклад.укр», а не xn--…
    let path = (u.pathname + u.search).replace(/\/$/, ''); try { path = decodeURI(path); } catch (_) {}
    const x = peek(url) || {}, name = title && title.toLowerCase() !== host ? title : x.t;
    list.push([url, name || host, name ? host : path, x.p]);
    return true;
  };
  (links || []).forEach(l => { if (/^https?:\/\//i.test(l.url || '')) add(l.url, String(l.title || '').trim()); });
  const keep = String(txt || '').split('\n').filter(line => {
    const good = (line.match(/https?:\/\/\S+/g) || []).map(u => add(u.replace(/[.,;:!?)»]+$/, '')));
    return !(good.length && good.every(Boolean) && !line.replace(/https?:\/\/\S+/g, '').trim());
  });
  return { txt: list.length ? keep.join('\n').replace(/\n{3,}/g, '\n\n').trim() : String(txt || ''),
    rows: list.length ? `<div class="lks">${list.map(([u, t, s, p]) => `<a class="lk" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${p ? `<img alt="" src="${p}">` : `<em>${ICON}</em>`}<span><b>${esc(t)}</b>${s ? `<small>${esc(s)}</small>` : ''}</span>${GO}</a>`).join('')}</div>` : '',
    urls: list.map(x => x[0]) };
}
/* Рядки вже на сторінці (el — їхня рамка .lks): більше п’яти — решту відкриває кнопка; картинки й назви просимо самі. grown — картка стала вищою */
const MOST = 4;
function tidy(el, quiet, grown) {
  const more = [...el.children].slice(MOST), n = more.length, a = n % 10, b = n % 100;
  if (n > 1) {
    const go = document.createElement('button'); go.type = 'button'; go.className = 'lk-more'; go.textContent = `Ще ${n} ${a > 0 && a < 5 && (b < 11 || b > 14) ? 'посилання' : 'посилань'}`;
    go.onclick = e => { e.stopPropagation(); go.remove(); more.forEach(x => { x.hidden = false; }); if (grown) grown(); };
    more.forEach(x => { x.hidden = true; }); el.append(go);
  }
  return dress(el, quiet);
}
const box = (rows, quiet, grown) => { const t = document.createElement('div'); t.innerHTML = rows; const el = t.firstChild; el.remove(); return tidy(el, quiet, grown); };

// рядок уже на сторінці: ставимо в нього картинку й назву. soft — плавно
function fill(a, x, soft) {
  if (!x) return; const b = a.querySelector('b'), s = a.querySelector('small'), em = a.querySelector(':scope > em'), D = a.ownerDocument;
  const host = ((/^https?:\/\/(?:[^/?#]*@)?(?:www\.)?([^/?#]+)/i.exec(a.getAttribute('href')) || [])[1] || '').toLowerCase();
  if (x.t && b && b.textContent === host) { b.textContent = x.t; if (s) s.textContent = host; else { const n = D.createElement('small'); n.textContent = host; b.after(n); } }  // своєї назви в посилання не було: там стояла адреса сайту
  if (x.p && em) { const i = D.createElement('img'); i.alt = ''; i.src = x.p; em.replaceWith(i); if (soft && i.animate) i.animate([{ opacity: 0 }, { opacity: 1 }], 320); }
}
const seen = new WeakMap(), eye = window.IntersectionObserver ? new IntersectionObserver(l => l.forEach(e => { if (!e.isIntersecting) return; eye.unobserve(e.target); const f = seen.get(e.target); if (f) f(); }), { rootMargin: '500px 0px' }) : null;
/* рядки посилань у root. quiet — запис приватний (або перелік адрес із приватних записів): показуємо лише те, що вже знаємо */
function dress(root, quiet) {
  root.querySelectorAll('a.lk').forEach(a => {
    const url = a.getAttribute('href') || '', ask = () => want(url).then(x => fill(a, x, true)).catch(() => {}); if (!/^https?:/i.test(url)) return;
    boot.then(() => { const x = peek(url); fill(a, x, false); if ((quiet && (!quiet.has || quiet.has(url))) || !due(x)) return; if (eye && a.ownerDocument === document) { seen.set(a, ask); eye.observe(a); } else ask(); });
  });
  return root;
}
// вийшли з Google: про чужі посилання телефон нічого не пам’ятає
function forget() { era++; mem.clear(); queue.length = 0; wait.clear(); fails.clear(); return tx('readwrite', s => s.clear()).catch(() => {}); }
window.CSLinks = { peek, want, ready, words, split, box, tidy, dress, forget };
})();
