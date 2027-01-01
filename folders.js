/* Rozdily: папки в календарі «День» (2.24.0). День, у якому є записи, — папка: на її язичку число, у правому нижньому куті — скільки в дні
   записів, а зсередини визирає знімок цього дня. Знімка немає (лише текст чи голосове) — папка порожня.
   Знімок: перше фото дня; фото немає — обкладинка відео (своя або його кадр), далі кружечок, далі обкладинка документа. Приватні записи сюди не потрапляють.
   Маленькі знімки робимо лише для місяця, який на екрані, по три дні одразу; готові лежать у пам’яті телефона (та сама коробка, що й у
   календаря на комп’ютері, wide.js, з назвою «f:день»), тож удруге місяць малюється одразу й без інтернету */
(() => {
'use strict';
const BOX = 'rozdily-days', KEY = 'f:', W = 144, H = 96;  // 48 × 32 точки на екрані, утричі чіткіше
let dbp = null;
const db = () => dbp || (dbp = new Promise((res, rej) => {
  const q = indexedDB.open(BOX, 1);
  q.onupgradeneeded = () => q.result.createObjectStore('t', { keyPath: 'd' });
  q.onsuccess = () => { q.result.onversionchange = () => { q.result.close(); dbp = null; }; res(q.result); };
  q.onerror = () => rej(q.error);
}).catch(e => { dbp = null; throw e; }));
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('t', mode), q = fn(t.objectStore('t')); t.oncomplete = () => res(q && q.result); t.onerror = t.onabort = () => rej(t.error); }); };

// передня стінка папки з язичком. Малюнок один на всі розміри: клітинка завжди тієї самої форми
const FRONT = 'M0 100V41c0-4.400 3.600-8 8-8h27.500c3.100 0 5.300.9 7.500 3.100l6.300 6.300c2.200 2.200 4.300 3.100 7.400 3.100H84c4.400 0 8 3.600 8 8V100z';
const front = () => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  s.setAttribute('viewBox', '0 0 92 100'); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', FRONT); s.append(p); return s;
};
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

// K — те, що дає cloudview.js: хмара й ті самі правила, за якими показуються записи
function create(K) {
  const cloud = K.cloud, tiles = new Map(), urls = new Map(), jobs = [], tried = new Map();
  let going = 0, run = 0, root = null, need = {};
  const urlOf = d => { const t = tiles.get(d); if (!t || !t.b) return ''; if (!urls.has(d)) urls.set(d, URL.createObjectURL(t.b)); return urls.get(d); };
  const cell = d => root && root.querySelector(`[data-d="${d}"]`);

  const many = n => n > 99 ? '99+' : String(n);
  // вміст клітинки: папка з числом і лічильником. n — скільки в дні записів
  function face(b, d, n) {
    b.classList.add('fd'); const u = urlOf(d), inside = el('i', 'fd-in');
    if (u) inside.append(pic(u));
    b.replaceChildren(inside, front(), el('b', '', String(+d.slice(8))), el('small', '', many(n)));
  }
  // скільки записів насправді: щойно видалений запис у календарі ще рахується, доки його не розкладуть по днях
  function count(d, n) {
    const b = cell(d); if (!b || !need[d]) return; const s = b.querySelector('small');
    if (!n) { b.classList.remove('fd'); b.replaceChildren(String(+d.slice(8))); } else if (s) s.textContent = many(n); else face(b, d, n);
  }
  const pic = u => { const im = el('img'); im.alt = ''; im.decoding = 'async'; im.src = u; return im; };
  function paint(d) {
    const b = cell(d), i = b && b.querySelector('.fd-in'); if (!i) return; const u = urlOf(d), was = i.firstChild;
    if (!u) { i.replaceChildren(); return; }
    const im = pic(u); if (!was) im.className = 'new'; i.replaceChildren(im);
  }

  // якість знімка: фото краще за кадр відео, той — за кружечок, той — за обкладинку документа
  const usable = m => !!(K.ownCover(m) || m.view || m.thumb || K.isPoster(m.poster) || (m.kind === 'image' && (m.blob || m.full)));
  const rank = (m, e) => m.kind === 'image' ? 0 : m.kind === 'video' ? (K.isCircleMedia(m, e) ? 2 : 1) : 3;
  function best(list) {
    let win = null, r = 9; for (const e of list) if (!e.private) for (const m of e.media || []) { const k = rank(m, e); if (k < r && usable(m)) { win = m; r = k; } }
    return win;
  }
  async function source(m) {
    if (m.blob && m.kind === 'image') return m.blob;
    for (const p of [K.ownCover(m, 't'), m.thumb, m.view, m.kind === 'image' && !m.thumb && !m.view && (m.size || 0) < 2e7 ? m.full : '']) if (p && !K.isVidPath(p)) { try { return await cloud.getMedia(p, { noCache: true }); } catch (e) { if (e && e.code === 'offline' && !K.isPoster(m.poster)) throw e; } }
    return K.isPoster(m.poster) ? K.posterBlob(m.poster) : null;
  }
  async function small(b) {
    const u = URL.createObjectURL(b);
    try {
      const i = new Image(); await new Promise((res, rej) => { i.onload = res; i.onerror = rej; i.src = u; });
      const c = el('canvas'), w = i.naturalWidth, h = i.naturalHeight, k = Math.max(W / w, H / h), x = c.getContext('2d'); c.width = W; c.height = H;
      // з високого фото беремо частину трохи вище середини: там обличчя
      x.imageSmoothingQuality = 'high'; x.drawImage(i, (W - w * k) / 2, (H - h * k) * .38, w * k, h * k);
      return await new Promise(r => c.toBlob(r, 'image/jpeg', .84));
    } finally { URL.revokeObjectURL(u); }
  }
  const forced = new Map();  // день → число записів, заради якого його вже перечитували
  async function read(d) {
    let r = await cloud.getDay(d, { ttl: 600000 }), n = (r.entries || []).length;
    // у календарі записів інше число: збережений день застарів, один раз беремо свіжий
    if (need[d] && n !== need[d] && !r.error && forced.get(d) !== need[d]) { forced.set(d, need[d]); r = await cloud.getDay(d, { ttl: 0 }); }
    if (r.error && !(r.entries || []).length) throw r.error;
    return r.entries || [];
  }
  async function make(d, got) {
    const my = run, list = (got || await read(d)).filter(e => !K.isDeletedLocal(e.id)), m = best(list), id = m ? m.id + K.ownCover(m, 't') : '', old = tiles.get(d), n = list.length, at = Date.now();
    if (gone(my)) return; count(d, n);
    if (old && old.id === id && (old.b || !m)) { if (old.n !== n || at - (old.at || 0) > 36e5) { old.n = n; old.at = at; tx('readwrite', x => x.put(old)).catch(() => {}); } return; }
    const src = m ? await source(m) : null, t = { d: KEY + d, n, id, at, b: src ? await small(src).catch(() => null) : null };
    if (gone(my)) return;
    tiles.set(d, t); if (urls.has(d)) { URL.revokeObjectURL(urls.get(d)); urls.delete(d); }
    tx('readwrite', x => x.put(t)).catch(() => {}); paint(d);
  }
  let era = 0;  // вийшли з Google: недороблене не дописуємо
  const gone = my => my < era;
  function work() { while (going < 3 && jobs.length) { const d = jobs.shift(); going++; make(d).then(() => tried.delete(d), () => {}).finally(() => { going--; work(); }); } }
  function ask(d) { const n = tried.get(d) || 0; if (jobs.includes(d) || n > 2) return; tried.set(d, n + 1); jobs.push(d); }

  // календар намальовано: ставимо знімки. days — { '2026-12-31': скільки записів }
  async function fill(box, days) {
    root = box; need = days; const my = ++run, all = Object.keys(days), k = all[0] ? all[0].slice(0, 7) : ''; jobs.length = 0; if (!k) return;
    const have = all.every(d => tiles.has(d)) ? [] : await tx('readonly', s => s.getAll(IDBKeyRange.bound(KEY + k, KEY + k + '~'))).catch(() => []);
    if (my !== run) return;
    (have || []).forEach(t => { const d = t.d.slice(KEY.length); if (!tiles.has(d)) { tiles.set(d, t); if (t.b && days[d]) paint(d); } });
    // найновіші дні першими: вони частіше перед очима. День, у якому змінилося число записів, перечитуємо одразу, решту — раз на добу
    all.sort().reverse(); const old = [], now = Date.now();
    all.forEach(d => { const t = tiles.get(d); if (!t || t.n !== days[d] || (t.id && !t.b)) ask(d); else if (now - (t.at || 0) > 864e5) old.push(d); });
    old.forEach(ask); work();
  }
  // день відкрили, і його записи вже є: знімок і число звіряємо без зайвого читання (нове фото, видалений запис)
  function seen(d, list) { if (need[d]) make(d, list).catch(() => {}); }
  // у цих відео інша обкладинка (2.27.0): дні, на папках яких вони видні, — і ті, де досі не було чого показати
  function redo(mids) { for (const d of Object.keys(need)) { const t = tiles.get(d); if (t && (!t.id || mids.some(x => t.id.startsWith(x)))) { tried.delete(d); ask(d); } } work(); }
  function clear() { era = ++run; need = {}; root = null; jobs.length = 0; tried.clear(); forced.clear(); tiles.clear(); urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); }
  return { face, fill, seen, redo, clear, best };
}
window.CSFolders = { create, front };
})();
