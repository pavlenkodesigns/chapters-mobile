/* Локальний кеш записаних кружечків (щоб не зникали після відправки в transit/ і обробки ПК) */
(function () {
  const DB = 'chapters_circles', ST = 'circles', MAX = 60;
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error('no-idb'));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(ST)) r.result.createObjectStore(ST, { keyPath: 'name' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  window.CSCircleCache = {
    async put(name, blob) {
      if (!name || !blob) return;
      const db = await open();
      await new Promise((res, rej) => {
        const tx = db.transaction(ST, 'readwrite');
        tx.objectStore(ST).put({ name, blob, t: Date.now() });
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
      const all = await new Promise((res) => {
        const tx = db.transaction(ST, 'readonly');
        const rq = tx.objectStore(ST).getAll();
        rq.onsuccess = () => res(rq.result || []);
        rq.onerror = () => res([]);
      });
      if (all.length > MAX) {
        all.sort((a, b) => (a.t || 0) - (b.t || 0));
        const drop = all.slice(0, all.length - MAX);
        const tx = db.transaction(ST, 'readwrite');
        const st = tx.objectStore(ST);
        drop.forEach(x => st.delete(x.name));
      }
    },
    async get(name) {
      if (!name) return null;
      try {
        const db = await open();
        return await new Promise((res) => {
          const tx = db.transaction(ST, 'readonly');
          const rq = tx.objectStore(ST).get(name);
          rq.onsuccess = () => res(rq.result ? rq.result.blob : null);
          rq.onerror = () => res(null);
        });
      } catch (e) { return null; }
    }
  };
})();

/* Екрани «Архів» (Хронологія + День), «Chapters» і «Пошук». Працює через провайдера (cloud). Весь текст через textContent. */
(function () {
'use strict';
/* Локальний список видалених записів (щоб записи в статусі «чекає на ПК» не повертались після оновлення) */
const DEL_KEY = 'cs_deleted_ids';
function getDeletedMap() {
  try {
    const raw = JSON.parse(localStorage.getItem(DEL_KEY) || '{}');
    const now = Date.now(), out = {};
    for (const [k, t] of Object.entries(raw)) if (now - t < 60 * 86400000) out[k] = t;
    return out;
  } catch (e) { return {}; }
}
function markDeletedLocal(id) {
  if (!id) return;
  try {
    const m = getDeletedMap();
    m[id] = Date.now();
    localStorage.setItem(DEL_KEY, JSON.stringify(m));
  } catch (e) {}
}
function isDeletedLocal(id) {
  return !!getDeletedMap()[id];
}

const h = (tag, props, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e[k] = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  kids.flat().forEach(c => c != null && e.append(c)); return e;
};
const pad = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (ds, delta) => { const d = new Date(ds + 'T12:00'); d.setDate(d.getDate() + delta); return isoDay(d); };
const MN = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
const escHtml = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// скільки разів застосунок згортали: відео, якого довго чекали, саме після повернення не вмикаємо (2.13.2)
let hides = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden) hides++; });

function mount(a) {
  const cloud = a.cloud, T = new Date(), today = isoDay(T);
  // (2.17.0) широке вікно комп’ютера: архів, розділи й майстер показує wide.js. big() — цей вигляд, коли він зараз на екрані, або null
  let W = null, live = false;  // live — людина ввійшла, архів уже показували
  const big = () => (W && W.on() ? W : null);
  const sure = async (text, yes) => { const w = big(); return w ? w.ask(text, yes) : confirm(text); };
  // чи підключалась уже програма на ПК до цього Drive. Хто поки працює тільки з телефона, тому написи про комп’ютер не показуємо
  const hasPc = () => !!(cloud.state && cloud.state().pc);
  // (2.10.2) програма на ПК зберігає оригінали в Google Drive: повних версій глав вона не збирає, відео й так лежать у Drive
  const pcDrive = () => !!(cloud.state && cloud.state().pcDrive);
  // обкладинка відео, яку зробив телефон: лише справжня картинка data:image/…;base64 (без лапок — безпечно і в атрибуті файлу глави)
  const isPoster = s => typeof s === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s);
  /* Як показати запис (2.6.0): 'text' — просто текст (нотатка); 'zam' — «Замітка»: фото, відео,
     голосове чи кружечок, під ним короткий неяскравий підпис (або без підпису); 'pub' — «Публікація»: фото й відео
     (кілька гортаються вбік), під ними повний текст, під ним голосове — одним цілим. Так і в Хронології, і в дні, і в главах.
     Нові записи несуть тип самі: допис (kind 'post') або style: 'note'. Старі — за таким правилом:
     підпис до 150 знаків — замітка, довший підпис і дописи з кількох файлів — публікація */
  const LONG_CAP = 150;
  const isCircleMedia = (m, e) => !!m && m.kind === 'video' && (/circle|video_note/i.test(m.name || '') || e.kind === 'video_note');
  const isVisual = (m, e) => !!m && (m.kind === 'image' || m.kind === 'video') && !isCircleMedia(m, e);
  const textOf = e => String((e.kind === 'note' || e.kind === 'post' ? e.text : e.caption) || '');
  function lookOf(e) {
    if (e.kind === 'note') return 'text';
    if (e.kind === 'post' || (e.media || []).length > 1) return 'pub';
    if (e.style === 'note') return 'zam';
    return [...textOf(e).trim()].length > LONG_CAP ? 'pub' : 'zam';  // довжина в знаках, як у програмі на ПК
  }
  let mode = 'timeline'; // за замовчуванням: «Хронологія»
  let V = { y: T.getFullYear(), m: T.getMonth() + 1 }, sel = today, urls = [], focusId = null;

  const keep = u => { urls.push(u); return u; };
  // великий файл іде хвилинами: біля запису видно, скільки вже в Google Drive (2.13.1). Картку заради цифри не перемальовуємо: у ній може грати відео
  // Файли вже там, а легка копія довгого відео ще робиться — «майже готово»: 100%, які довго стоять, виглядали б так, ніби щось застрягло (2.19.0)
  const sentText = (text, pending, id) => {
    const q = pending === 'sending' && cloud.state ? cloud.state().sending : null;
    return !q || q.id !== id || q.total <= 4e6 ? text : q.lite != null ? text.replace('надсилається', 'майже готово') : q.make != null ? `${text.replace('надсилається', 'готую копію')} ${Math.floor(q.make * 100)}%` : `${text} ${Math.floor(q.sent / q.total * 100)}%`;
  };
  if (cloud.onChange) cloud.onChange(() => document.querySelectorAll('.cmeta[data-snd]').forEach(el => {
    const t = sentText(el.getAttribute('data-txt'), 'sending', el.getAttribute('data-snd')); if (el.textContent !== t) el.textContent = t;
  }));
  const closeAllMenus = except => {
    document.querySelectorAll('.more-menu').forEach(m => { if (m !== except) m.hidden = true; });
  };
  document.addEventListener('click', () => closeAllMenus(null));
  /* «⋯» з невеликим меню, як у записів. items: [[текст, дія, клас]] */
  function moreMenu(label, items) {
    const menu = h('div', { class: 'more-menu', hidden: true },
      items.map(([text, fn, cls]) => h('button', { class: cls || '', type: 'button', text, onclick: () => { menu.hidden = true; fn(); } })));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '16'); svg.setAttribute('height', '16');
    svg.setAttribute('fill', 'currentColor'); svg.setAttribute('aria-hidden', 'true');
    [5, 12, 19].forEach(cx => {
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', String(cx)); c.setAttribute('cy', '12'); c.setAttribute('r', '1.8');
      svg.append(c);
    });
    const btn = h('button', { class: 'more-btn', type: 'button', 'aria-label': label, title: label, onclick: ev => {
      ev.stopPropagation();
      const open = menu.hidden;
      closeAllMenus(menu);
      menu.hidden = !open;
    } }, svg);
    return h('div', { class: 'more-wrap' }, btn, menu);
  }
  const freeUrls = () => { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; };

  function openLightbox(src, cap, fullPath) {
    const w = big(); if (w) { w.light(src, cap); return; }
    const lb = document.querySelector('#lightbox'), body = document.querySelector('#lb-body'), capEl = document.querySelector('#lb-cap');
    if (!lb || !body) return;
    body.textContent = '';
    body.style.transition = '';
    body.style.transform = '';
    lb.style.transition = '';
    lb.style.background = '';
    const im = h('img', { src, alt: '' });
    body.append(im);
    if (capEl) capEl.textContent = cap || '';
    document.body.classList.add('lb-open');
    lb.hidden = false;
    // спершу одразу показуємо превʼю, а оригінал фото з хмари тихо підміняє його, коли завантажиться.
    // fullPath — шлях у Google Drive або функція, яка сама дістає оригінал (фото з телефона, яке ще не обробив ПК)
    if (fullPath) (typeof fullPath === 'function' ? fullPath() : cloud.getMedia(fullPath, { noCache: true }))
      .then(b => { if (b && im.isConnected && !lb.hidden) im.src = keep(URL.createObjectURL(b)); }).catch(() => {});
  }

  const fmtSec = sec => {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const s = Math.floor(sec), m = Math.floor(s / 60);
    return `${m}:${pad(s % 60)}`;
  };
  const svgIcon = (d, size = 18) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', String(size)); s.setAttribute('height', String(size));
    s.setAttribute('fill', 'currentColor'); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d); s.append(p); return s;
  };
  const PLAY_D = 'M8 5.14v14l11-7-11-7z', PAUSE_D = 'M6 5h4v14H6zm8 0h4v14h-4z';
  const isVidPath = p => /\.(mp4|mov|webm|m4v|ogv)(\?|$)/i.test(p || ''), isImgPath = p => /\.(jpe?g|png|webp|gif)(\?|$)/i.test(p || '');
  // відео грає легка версія, якщо вона є (2.10.3): коли оригінали в Google Drive, там лежить і оригінал довгого відео — він у кілька разів більший
  const vidPick = pm => pm.lite || pm.full || (isVidPath(pm.view) ? pm.view : '');
  // (2.18.1) фото для розділу, його файлу й посилання. lq — у Drive поки лише маленька копія із самого запису або жодної (keeper.js): беремо
  // оригінал, як і до впорядкування архіву. vidFrame — кадр самого відео: чітка копія, а маленька лише тоді, коли чіткої немає
  const bestPic = m => (m.lq && m.full) || m.view || m.thumb || (!hasPc() && m.full) || '';
  const vidFrame = (m, z) => (z === 't' && m.thumb) || (isImgPath(m.view) ? m.view : '') || m.thumb || '';
  /* Своя обкладинка відео (2.27.0, covers.js): фото, яке людина поставила замість кадру. Лежить окремо від запису, тож питаємо про неї першою —
     і в «Хронології», і в розділах, і для посилань. z = 't' — маленька копія. vidCover — те, що видно на відео, поки воно не грає */
  const ownCover = (m, z) => m && m.kind === 'video' && m.id && cloud.coverOf ? cloud.coverOf(m.id, z) : '';
  const vidCover = (m, z) => ownCover(m, z) || vidFrame(m, z);
  // сама картинка. Своя обкладинка не дісталася (немає зв’язку) — показуємо кадр
  async function filmPic(m, z) {
    let bad = null; for (const p of [ownCover(m, z), vidFrame(m, z)]) if (p) { try { return await cloud.getMedia(p); } catch (e) { bad = e; } }
    if (isPoster(m.poster)) return posterBlob(m.poster);
    throw bad || new Error('none');
  }
  /* Відео, якого ще немає (2.13.2). Програма на комп’ютері забирає надіслане відео з transit/ і хвилину-дві робить легку копію. У цей час
     узяти його ніде, але це не помилка: показуємо, що відео готується, і самі перевіряємо, чи вже можна його дивитися.
     step — як часто перевіряємо, max — скільки чекаємо, soon — скільки часу після запису вважаємо, що копію ще роблять */
  const VW = Object.assign({ step: 6000, max: 600000, soon: 6 * 3600e3 }, (window.CHAPTERS_CONFIG || {}).videoWait);
  const VW_TEXT = 'Відео готується, зачекай трохи.';
  const nap = ms => new Promise(r => setTimeout(r, ms));
  const beingMade = e => Date.now() - Math.max(e.sentAt || 0, Date.parse(e.updated_at || '') || 0) < VW.soon;
  // файл, який щойно додали на цьому телефоні: поки застосунок відкритий, він ще тут, тож грає одразу
  const nearOf = m => (cloud.nearFile && m && m.id && cloud.nearFile(m.id)) || null;
  // документи (2.23.0, docs.js): картка PDF з обкладинкою й відкриття на весь екран; інші файли зберігаються на дотик
  const docs = window.CSDocs.create({ cloud, nearOf, isPoster, posterBlob: u => posterBlob(u), toast: t => toastMsg(t) }), { isDoc, isPdf } = window.CSDocs;
  // чи людина це місце зараз не бачить: прогорнула далі або закрила розділ. Убік — за серединою кадру: у стрічці кадрів сусідній трохи заходить на екран
  const unseen = el => { const w = el.ownerDocument.defaultView, r = el.getBoundingClientRect(), x = (r.left + r.right) / 2; return !w || r.bottom < 0 || r.top > w.innerHeight || x < 0 || x > w.innerWidth; };
  // get() — узяти відео. Файлу ще немає — чекаємо й пробуємо знову, поки картка на екрані (alive). onWait — показати, що відео готується.
  // fresh — копію ще можуть робити. Запис старий, і комп’ютер його не брав (err.taken) — чекати нічого: файлу справді немає
  async function untilReady(get, fresh, alive, onWait) {
    const until = Date.now() + VW.max;
    for (;;) {
      try { return await get(); }
      catch (err) {
        if (!err || err.code !== 'notfound' || !(err.taken || fresh) || !alive()) throw err;
        if (Date.now() >= until) throw Object.assign(err, { late: true });
        onWait(); await nap(VW.step);
      }
    }
  }
  /* Голосове (2.9.0): спершу копія, яку ПК зробив для будь-якого пристрою (m.voice — AAC .m4a), потім сам файл.
     Старі голосові Google Drive віддає як «невідомий файл»: тип ставимо за назвою, інакше iPhone їх не грає (у файлі глави — «error») */
  const AUD_T = { m4a: 'audio/mp4', mp4: 'audio/mp4', m4b: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm', weba: 'audio/webm', wav: 'audio/wav', flac: 'audio/flac', amr: 'audio/amr' };
  const extOf = p => ((String(p || '').split('?')[0].match(/\.([a-z0-9]+)$/i) || [])[1] || '').toLowerCase();
  const audioTyped = (b, name) => { const t = AUD_T[extOf(name)]; return b && t && !/^audio\//i.test(b.type || '') ? new Blob([b], { type: t }) : b; };
  const videoTyped = (b, name) => b && !/^video\//i.test(b.type || '') ? new Blob([b], { type: extOf(name) === 'mov' ? 'video/quicktime' : extOf(name) === 'webm' ? 'video/webm' : 'video/mp4' }) : b;
  const audPick = pm => pm.voice || pm.full;
  async function audioBlob(m, e, topt) {
    if (m.blob) return m.blob;
    if (m.voice) { try { return audioTyped(await cloud.getMedia(m.voice), m.voice); } catch (_) {} }
    const here = nearOf(m); if (here) return audioTyped(here, m.name);
    const p = m.full || m.view;
    if (p) return audioTyped(await cloud.getMedia(p), p);
    if (m.transit && e) return audioTyped(await transitMedia(m, e, audPick, topt), m.name || m.transit);
    return null;
  }
  /* Файл запису, який ще не обробив ПК, беремо з transit/ у Google Drive. Коли ПК його обробить, звідти файл зникає:
     тоді беремо копію, яку зібрав ПК (pick обирає її шлях). Так працюють і розділи, зібрані з таких записів */
  async function transitMedia(m, e, pick, opt) {
    try { return await cloud.getMedia(m.transit, opt); }
    catch (err) {
      if (!err || err.code !== 'notfound' || !cloud.processedMedia) throw err;
      const pm = await cloud.processedMedia(e.date, e.id, m.id).catch(() => null);
      const p = pm && pick(pm);
      if (!p) { err.taken = !!pm && !pm.left; throw err; }  // комп’ютер запис уже взяв, а копії ще немає
      return cloud.getMedia(p, opt);
    }
  }

  // brief — поруч із хвилькою лише один час: скільки триває, а коли грає — скільки вже минуло (картки на комп’ютері, wide.js)
  function voicePlayerEl(m, e, brief) {
    const speeds = [1, 1.2, 1.5, 2];
    let spIdx = 0, audio = null, loading = false, dur = m.duration || 0;
    const box = h('div', { class: 'vp' });
    box._off = () => { if (audio) { audio.pause(); URL.revokeObjectURL(audio.src); audio = null; } };  // картку прибрали зі сторінки (wide.js)
    const playBtn = h('button', { class: 'vp-play', type: 'button', 'aria-label': 'Відтворити' }, svgIcon(PLAY_D, 16));
    const wave = h('div', { class: 'vp-wave', 'aria-label': 'Перемотка голосового' });
    const seedStr = String(m.id || m.name || 'voice');
    let seed = 0; for (let i = 0; i < seedStr.length; i++) seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
    const bars = [];
    for (let i = 0; i < 44; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const pct = 20 + (seed % 80);
      const bar = h('span', { class: 'vp-bar' });
      bar.style.height = pct + '%';
      bars.push(bar);
      wave.append(bar);
    }
    const timeEl = h('div', { class: 'vp-time', text: brief ? fmtSec(dur) : dur ? `0:00 / ${fmtSec(dur)}` : '0:00' });
    const spdBtn = h('button', { class: 'vp-spd', type: 'button', text: '1×' });
    const mid = h('div', { class: 'vp-mid' }, wave, timeEl);
    box.append(playBtn, mid, spdBtn);

    const paint = () => {
      const cur = audio ? audio.currentTime : 0;
      const total = (audio && isFinite(audio.duration) && audio.duration > 0) ? audio.duration : dur;
      const frac = total > 0 ? Math.min(1, Math.max(0, cur / total)) : 0;
      const activeCount = Math.round(frac * bars.length);
      bars.forEach((b, i) => b.classList.toggle('on', i < activeCount));
      timeEl.textContent = brief ? fmtSec(cur || total) : total > 0 ? `${fmtSec(cur)} / ${fmtSec(total)}` : fmtSec(cur);
    };

    const ensureAudio = async () => {
      if (audio) return audio;
      if (loading) return null;
      loading = true; playBtn.disabled = true;
      try {
        const b = await audioBlob(m, e);
        if (!b) throw new Error('no-src');
        audio = new Audio(m.own ? URL.createObjectURL(b) : keep(URL.createObjectURL(b)));  // own — голосове в новому записі: його посилання стрічка, перемальовуючись, не чіпає
        audio.playbackRate = speeds[spIdx];
        audio.addEventListener('loadedmetadata', paint);
        audio.addEventListener('timeupdate', paint);
        const icon = () => playBtn.replaceChildren(svgIcon(audio.paused ? PLAY_D : PAUSE_D, 16));
        audio.addEventListener('play', () => { pauseOtherVideos(null, audio); voices.add(audio); icon(); });
        audio.addEventListener('pause', () => { voices.delete(audio); icon(); });
        audio.addEventListener('ended', () => { voices.delete(audio); icon(); paint(); });
        return audio;
      } finally {
        loading = false; playBtn.disabled = false;
      }
    };

    playBtn.onclick = async () => {
      try {
        const a = await ensureAudio();
        if (!a) return;
        if (a.paused) await a.play(); else a.pause();
      } catch (err) {
        timeEl.textContent = m.transit ? 'Спробуй ще раз' : e.pending ? 'Очікує відправки' : 'Аудіо недоступне';
      }
    };

    spdBtn.onclick = () => {
      spIdx = (spIdx + 1) % speeds.length;
      const r = speeds[spIdx];
      spdBtn.textContent = r + '×';
      if (audio) audio.playbackRate = r;
    };

    let scrubbing = false;
    const seekAt = clientX => {
      if (!audio || !isFinite(audio.duration) || audio.duration <= 0) return;
      const rect = wave.getBoundingClientRect();
      const frac = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      audio.currentTime = frac * audio.duration;
      paint();
    };
    wave.addEventListener('pointerdown', async ev => {
      scrubbing = true;
      if (wave.setPointerCapture) wave.setPointerCapture(ev.pointerId);
      if (!audio) await ensureAudio().catch(() => {});
      seekAt(ev.clientX);
    });
    wave.addEventListener('pointermove', ev => { if (scrubbing) seekAt(ev.clientX); });
    wave.addEventListener('pointerup', () => { scrubbing = false; });
    wave.addEventListener('pointercancel', () => { scrubbing = false; });

    return box;
  }

  function circleVideoEl(m, e) {
    let vid = null, loadingPromise = null;
    const wrap = h('div', { class: 'vcircle-wrap' });
    const circle = h('div', { class: 'vcircle' });
    const R = 109, C = 2 * Math.PI * R;
    const ringSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ringSvg.setAttribute('class', 'vc-ring'); ringSvg.setAttribute('viewBox', '0 0 224 224');
    const cBg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    cBg.setAttribute('class', 'vc-ring-bg'); cBg.setAttribute('cx', '112'); cBg.setAttribute('cy', '112'); cBg.setAttribute('r', String(R));
    const cFg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    cFg.setAttribute('class', 'vc-ring-fg'); cFg.setAttribute('cx', '112'); cFg.setAttribute('cy', '112'); cFg.setAttribute('r', String(R));
    cFg.setAttribute('stroke-dasharray', String(C)); cFg.setAttribute('stroke-dashoffset', String(C));
    ringSvg.append(cBg, cFg);

    const poster = h('img', { class: 'vc-poster', alt: '' });
    if (vidCover(m)) {
      cloud.getMedia(vidCover(m)).then(b => {
        poster.src = keep(URL.createObjectURL(b));
        circle.classList.add('ready');
      }).catch(() => {});
    } else if (isPoster(m.poster)) { poster.src = m.poster; circle.classList.add('ready'); }  // обкладинка, яку зробив сам телефон
    circle.append(poster, ringSvg);
    wrap.append(circle);

    const setPlayingState = on => {
      if (on) {
        const w = wrap.clientWidth || 280;
        const cw = circle.offsetWidth || 224;
        const shift = Math.max(0, (w - cw) / 2);
        const scale = Math.min(1.16, Math.max(1.06, (w - 12) / cw));
        circle.style.setProperty('--vc-shift', shift.toFixed(1) + 'px');
        circle.style.setProperty('--vc-scale', scale.toFixed(3));
        wrap.classList.add('is-playing');
        circle.classList.add('playing');
      } else {
        wrap.classList.remove('is-playing');
        circle.classList.remove('playing');
      }
    };

    const updateRing = () => {
      if (!vid || !isFinite(vid.duration) || vid.duration <= 0) return;
      const frac = Math.min(1, Math.max(0, vid.currentTime / vid.duration));
      cFg.setAttribute('stroke-dashoffset', String(C * (1 - frac)));
    };

    const loadVideo = () => {
      if (vid) return Promise.resolve(vid);
      if (loadingPromise) return loadingPromise;
      loadingPromise = (async () => {
        // лише відеофайл: у m.view може лежати картинка-обкладинка, яку ПК робить з 17.12.2026
        const srcPath = m.lite || m.full || (/\.(mp4|mov|webm|m4v|ogv)(\?|$)/i.test(m.view || '') ? m.view : '');
        let url = '';
        const cachedBlob = !m.blob && m.name && window.CSCircleCache ? await window.CSCircleCache.get(m.name) : null;
        if (m.blob) url = keep(URL.createObjectURL(m.blob));
        else if (cachedBlob) url = keep(URL.createObjectURL(cachedBlob));
        else if (srcPath) url = keep(URL.createObjectURL(await cloud.getMedia(srcPath, { noCache: true })));
        else if (m.transit) url = keep(URL.createObjectURL(await transitMedia(m, e, vidPick, { noCache: true })));
        else {
          const gw = String((window.CHAPTERS_CONFIG && window.CHAPTERS_CONFIG.gateway) || '').replace(/\/+$/, '');
          let tok = ''; try { tok = JSON.parse(localStorage.getItem('lf_token') || '""'); } catch (ex) {}
          if (!gw || !tok) throw new Error('pc-only');
          const qs = new URLSearchParams({ date: e.date || '', time: e.time || '', name: m.name || '' });
          if (m.tgFileId) qs.set('file_id', m.tgFileId);
          const r = await fetch(`${gw}/tg/circle?${qs}`, { headers: { Authorization: 'Bearer ' + tok } });
          if (!r.ok) throw new Error('tg-not-found');
          url = keep(URL.createObjectURL(await r.blob()));
        }
        const v = h('video', { src: url, playsinline: true, preload: 'metadata' });
        v.loop = false;
        v.muted = false;
        v.addEventListener('loadedmetadata', () => {
          if (v.currentTime === 0 && isFinite(v.duration) && v.duration > 0.1) {
            try { v.currentTime = 0.05; } catch (ex) {}
          }
          updateRing();
        });
        v.addEventListener('loadeddata', () => { circle.classList.add('ready'); updateRing(); });
        v.addEventListener('timeupdate', updateRing);
        v.addEventListener('play', () => { pauseOtherVideos(v); setPlayingState(true); });
        v.addEventListener('pause', () => setPlayingState(false));
        v.addEventListener('ended', () => {
          setPlayingState(false);
          cFg.setAttribute('stroke-dashoffset', String(C));
          try { v.currentTime = 0.05; } catch (ex) {}
        });
        poster.replaceWith(v);
        vid = v;
        return v;
      })();
      loadingPromise.catch(() => { loadingPromise = null; });
      return loadingPromise;
    };

    if (!vidCover(m) && !isPoster(m.poster)) {
      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver(entries => {
          if (entries.some(en => en.isIntersecting)) {
            io.disconnect();
            loadVideo().catch(() => {});
          }
        }, { rootMargin: '220px' });
        io.observe(circle);
      } else {
        loadVideo().catch(() => {});
      }
    }

    circle.onclick = async () => {
      circle.classList.remove('vc-tap');
      void circle.offsetWidth;
      circle.classList.add('vc-tap');
      try {
        const v = await loadVideo();
        if (!v) return;
        if (v.paused) {
          v.muted = false;
          if (v.ended || (isFinite(v.duration) && v.currentTime >= v.duration - 0.1)) {
            v.currentTime = 0;
          }
          await v.play();
          setPlayingState(true);
        } else {
          v.pause();
          setPlayingState(false);
        }
      } catch (err) {}
    };

    return wrap;
  }

  // одночасно грає лише одне відео: решту ставимо на паузу. Позначка held — відео, яке ще вантажиться,
  // після завантаження не перебиває інше, а чекає дотику
  const voices = new Set();  // голосові, які зараз звучать: вони не на сторінці, тож пам’ятаємо їх самі (2.17.0)
  const pauseOtherVideos = (cur, voice) => {
    document.querySelectorAll('video.cv-video, .vcircle video').forEach(o => { if (o !== cur && !o.paused) { if (o.matches('.cv-video')) o.dataset.held = '1'; o.pause(); } });
    [...voices].forEach(x => { if (x !== voice) x.pause(); });
  };

  /* ---------- рендер картки запису (спільний для Хронології і Дня) ---------- */
  function mediaEl(m, e, compactMulti) {
    const wrap = h('div', { class: 'cm' });
    const path = m.view || m.thumb;
    const capText = e.caption || m.title || '';
    const isCircle = m.kind === 'video' && (/circle|video_note/i.test(m.name || '') || e.kind === 'video_note');
    if (isCircle) {
      wrap.append(circleVideoEl(m, e));
      return wrap;
    }
    if (m.blob && m.kind === 'image') {
      const u = keep(URL.createObjectURL(m.blob));
      // після відправки в телефоні лишається лише копія для показу (2.4.2): оригінал на весь екран — із Google Drive.
      // Не кешуємо його в телефоні, інакше фото знову зайняло б там місце
      const orig = m.small && m.transit ? () => transitMedia(m, e, pm => pm.full || pm.view, { noCache: true }) : null;
      const img = h('img', { alt: '', src: u, onclick: () => openLightbox(u, capText, orig) });
      wrap.append(img); if (window.CSDevelop) window.CSDevelop.on(wrap, img, e, m, () => cloud.state(), mode === 'day' || e.date === isoDay(new Date()));  // щойно додане фото проявляється, поки надсилається (2.21.0)
      return wrap;
    }
    if (m.kind === 'video') {
      // плеєр — той самий, що й у розділі (parts.js, 2.26.0): лише прозора риска внизу, двічі — на весь екран
      const playerOf = o => { const p = window.CSParts.video(wrap, Object.assign({ play: pauseOtherVideos }, o)); p.badge.classList.add('vplay'); p.shape(m.w, m.h); return p; };
      // перший кадр відео справді на екрані: лише тоді обкладинку над ним можна прибрати
      const firstFrame = (v, done) => {
        v.addEventListener('playing', () => { if (v.requestVideoFrameCallback) { v.requestVideoFrameCallback(done); setTimeout(done, 500); } else done(); });
        v.addEventListener('timeupdate', () => { if (v.currentTime > 0.3 && !v.paused) done(); });
      };
      const isVid = p => /\.(mp4|mov|webm|m4v|ogv)(\?|$)/i.test(p || ''), isImg = p => /\.(jpe?g|png|webp|gif)(\?|$)/i.test(p || '');
      // що грати: легку версію довгого відео (lite) або оригінал короткого (full). Оригінал довгого відео лежить на ПК,
      // а коли оригінали в Google Drive (2.10.3) — і там, але телефон його не качає: він у кілька разів більший.
      // Запис, який ПК ще не обробив, — з transit/ у Google Drive
      const vidSrcPath = m.lite || m.full || (isVid(m.view) ? m.view : '') || m.transit || '';
      if (m.blob) {
        // запис ще не відправлено: відео лежить у самому телефоні
        const v = h('video', { class: 'cv-video' }), own = ownCover(m), cover = own || isPoster(m.poster) ? h('img', { alt: '', src: own ? null : m.poster }) : null, p = playerOf();
        if (own) filmPic(m).then(b => { cover.src = keep(URL.createObjectURL(b)); }, () => cover.remove());
        wrap._film = { m, e, small: compactMulti, idle: () => v.paused && !(v.currentTime > 0.1), pic: () => cover };
        v.preload = 'metadata';
        v.setAttribute('webkit-playsinline', '');
        v.setAttribute('playsinline', '');
        // без обкладинки iPhone показав би порожнє поле: #t просить його намалювати перший кадр
        v.src = keep(URL.createObjectURL(m.blob)) + (cover ? '' : '#t=0.001');
        p.frame.append(v);
        if (cover) { p.frame.append(cover); firstFrame(v, () => cover.remove()); }
        p.see(v);
        return wrap;
      }
      const z = compactMulti ? 't' : '', own = ownCover(m, z), thumbPath = own || (!compactMulti && isImg(m.view) ? m.view : '') || m.thumb || (isImg(m.view) ? m.view : '');
      // обкладинка, яку зробив сам телефон, коли людина додала відео (data:…): поки ПК не зробив свою
      const posterUrl = !thumbPath && isPoster(m.poster) ? m.poster : '';
      const canPlay = !!(vidSrcPath || nearOf(m));
      if (thumbPath || canPlay) {
        // обкладинки немає зовсім: просте сіре поле. Порожня картинка без адреси на iPhone може не показатися зовсім
        const ph = thumbPath ? h('img', { alt: m.title || '', class: 'ph', loading: 'lazy' }) : posterUrl ? h('img', { alt: m.title || '', src: posterUrl }) : h('div', { class: 'vph' });
        const loadPoster = thumbPath
          ? (own ? filmPic(m, z) : cloud.getMedia(thumbPath)).then(b => {
              const u = keep(URL.createObjectURL(b));
              ph.src = u; ph.classList.remove('ph');
              return u;
            }).catch(() => '')
          : Promise.resolve(posterUrl);
        // у рамці плеєра: обкладинка, поверх неї ▶; плеєр сам прийме форму обкладинки, щойно та з’явиться
        let p = null, badge = null;
        const pic = () => ph.tagName === 'IMG' ? ph : null; wrap._film = { m, e, small: compactMulti, z, idle: () => true, pic };
        const framed = o => { p = playerOf(o); badge = p.badge; badge.setAttribute('aria-label', 'Відтворити відео'); wrap.classList.add('vpost'); p.frame.append(ph); if (ph.tagName === 'IMG') ph.addEventListener('load', () => { if (!(m.w > 0 && ownCover(m))) p.shape(ph.naturalWidth, ph.naturalHeight); }); };  // форму задає саме відео, а не обкладинка, яку поставила людина
        const say = (text, cls) => { const n = wrap.querySelector('.cnote'); if (n) n.remove(); if (text) wrap.append(h('div', { class: 'cnote' + (cls || ''), text })); };
        // відео ще готується: замість ▶ крутиться коло, внизу кадру — пояснення
        const waitLook = () => {
          if (badge.classList.contains('wait')) return;
          badge.classList.add('wait'); badge.setAttribute('aria-label', 'Відео готується'); badge.replaceChildren(h('span', { class: 'spinner' }));
          say(VW_TEXT, ' vwait');
        };
        if (canPlay) {
          // Відео з хмари вантажимо лише після дотику: легка версія важить десятки МБ, а день може мати кілька відео.
          // Обкладинка — звичайна картинка поверх плеєра; прибираємо її самі, щойно відео справді заграло.
          // Вбудовану обкладинку плеєра (poster) не ставимо: на iPhone вона інколи лишається поверх відео, яке вже грає.
          framed({ go: () => go() });
          let v = null, state = 'idle'; // idle → loading → ready (iPhone чекає ще одного дотику) → shown
          wrap._film.idle = () => state === 'idle' || (state !== 'shown' && !!pic());
          const playIcon = () => { badge.classList.remove('loading', 'wait'); badge.setAttribute('aria-label', 'Відтворити відео'); badge.innerHTML = window.CSParts.PLAY; };
          const reveal = vv => {
            if (v !== vv || state === 'shown') return;
            state = 'shown';
            // саме відео не чіпаємо (не переставляємо), прибираємо лише обкладинку й пояснення
            ph.remove(); say(''); playIcon();
            wrap.classList.remove('vpost', 'vload');
            p.see(vv);
          };
          // картку цього відео міняємо на нову (стан файлу змінився); на весь екран такі речі не тягнемо
          const again = (now, run) => { p.quit(); const el = mediaEl(now, e, compactMulti); wrap.replaceWith(el); if (run && el._go) el._go(); };
          const fail = text => {
            if (v) { v.remove(); v = null; }
            state = 'idle';
            wrap.classList.remove('vload');
            playIcon(); say(text);
          };
          const start = vv => {
            let p = null;
            try { p = vv.play(); } catch (err) {}
            if (p && p.catch) p.catch(() => {
              // iPhone не дав запустити відео без нового дотику: знову показуємо ▶, наступний дотик запустить його одразу
              if (v === vv && vv.paused && state === 'loading') { state = 'ready'; playIcon(); }
            });
          };
          const go = wrap._go = async () => {
            if (state === 'ready' || state === 'shown') { start(v); return; }
            if (state === 'loading') {
              // повторний дотик, поки відео вантажиться: саме воно заграє після завантаження
              delete v.dataset.held;
              try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (err) {}
              return;
            }
            if (state !== 'idle') return;
            const here = nearOf(m);  // відео ще в цьому телефоні: нічого не качаємо
            if (!here && !vidSrcPath) { again(m); return; }  // було лише тут, а телефон його вже прибрав
            state = 'loading'; say('');
            // Плеєр одразу ставимо на сторінку під обкладинку і запускаємо ще під час дотику:
            // тоді iPhone дозволить грати зі звуком, коли відео завантажиться
            const vv = v = h('video', { class: 'cv-video' });
            vv.setAttribute('playsinline', ''); vv.setAttribute('webkit-playsinline', '');
            vv.preload = 'auto';
            vv.addEventListener('play', () => { if (state !== 'shown') pauseOtherVideos(vv); });  // далі про це каже сам плеєр
            vv.addEventListener('loadedmetadata', () => p.shape(vv.videoWidth, vv.videoHeight));
            firstFrame(vv, () => reveal(vv));
            vv.addEventListener('error', () => {
              if (v !== vv || !vv.getAttribute('src') || state === 'shown') return;
              if (!here) { fail('Не вдалося відтворити відео на цьому пристрої.'); return; }
              // телефон уже прибрав цей файл або не вміє його грати: беремо відео з Google Drive
              cloud.dropNear(m.id); again(m, true);
            });
            wrap.classList.add('vload');
            p.frame.prepend(vv);
            try { const p0 = vv.play(); if (p0 && p0.catch) p0.catch(() => {}); } catch (err) {}
            const lbl = h('b', { text: '0%' });
            const hid = hides; let waited = false;
            const pctLook = () => { badge.classList.remove('wait'); badge.classList.add('loading'); badge.replaceChildren(lbl); };
            if (!here) pctLook();
            try {
              const vOpt = { noCache: true, onProgress: (got, total) => {
                if (badge.classList.contains('wait')) { say(''); pctLook(); }
                lbl.textContent = total ? Math.min(99, Math.floor(got / total * 100)) + '%' : (got / 1048576).toFixed(0) + ' МБ';
              } };
              let b = here || (vidSrcPath !== m.transit ? await cloud.getMedia(vidSrcPath, vOpt)
                // запис ще в черзі (pending), а файлу в transit/ вже немає — отже, його забрав комп’ютер, хоч би скільки часу минуло
                : await untilReady(() => transitMedia(m, e, vidPick, vOpt), !!e.pending || beingMade(e), () => v === vv && wrap.isConnected, () => { waited = true; waitLook(); }));
              if (v !== vv) return;
              say('');
              if (!wrap.isConnected) { fail(''); return; } // запис уже закрили: не вмикаємо відео, якого не видно
              if (!/^video\//i.test(b.type || '')) b = new Blob([b], { type: /\.mov(\?|$)/i.test(here ? m.name : vidSrcPath) ? 'video/quicktime' : 'video/mp4' });
              // поки вантажилось, увімкнули інше відео або, поки воно готувалося, картку прогорнули чи застосунок згорнули: саме не вмикається, чекає дотику
              const off = waited && (hides !== hid || unseen(wrap));
              if (off) vv.pause();  // play() із самого дотику ще діє: без паузи відео заграло б, щойно отримає файл
              vv.src = keep(URL.createObjectURL(b));
              if (vv.dataset.held || off) { state = 'ready'; playIcon(); return; }
              start(vv);
            } catch (err) {
              if (v === vv) fail(err && err.late ? 'Відео ще готується. Спробуй за кілька хвилин.'
                : err && err.code === 'toobig' ? err.message : err && err.code === 'offline' ? `Немає зв’язку. ${big() ? 'Натисни' : 'Торкнися'} ще раз, коли з’явиться інтернет.` : `Не вдалося завантажити відео. ${big() ? 'Натисни' : 'Торкнися'} ще раз.`);
            }
          };
        } else if (beingMade(e)) {
          // комп’ютер уже забрав відео й робить легку копію: щойно вона буде в Google Drive, картка сама стане звичайним відео
          framed({ full: false, line: false, go() {} }); waitLook();
          (async () => {
            const until = Date.now() + VW.max;
            while (Date.now() < until) {
              await nap(VW.step);
              if (!wrap.isConnected) return;  // картку перемалювали або закрили
              if (document.hidden) continue;
              const pm = await cloud.processedMedia(e.date, e.id, m.id).catch(() => null);
              if (!wrap.isConnected) return;
              if (pm && vidPick(pm)) { const now = Object.assign({}, m); CLOUD_KEYS.forEach(k => { if (pm[k]) now[k] = pm[k]; }); wrap.replaceWith(mediaEl(now, e, compactMulti)); return; }
            }
            badge.remove(); say('Відео ще готується. Зазирни сюди трохи пізніше.');
          })();
        } else {
          wrap.append(ph); wrap._film.pic = () => null;
          loadPoster.then(pUrl => {
            if (!pUrl) { ph.replaceWith(h('div', { class: 'cnote', text: 'Превʼю відео недоступне' })); return; }
            ph.onclick = () => openLightbox(pUrl, capText);
            if (!compactMulti) wrap.append(h('div', { class: 'cnote', text: 'Відео (оригінал на ПК)' }));
          });
        }
      } else {
        wrap.append(h('div', { class: 'cnote', text: 'Відео: ' + (m.name || '') }));
      }
    } else if (m.kind === 'image') {
      if (path) {
        const img = h('img', { alt: m.title || '', class: 'ph', loading: 'lazy' });
        wrap.append(img);
        cloud.getMedia(m.view || m.thumb || path).then(b => {
          const u = keep(URL.createObjectURL(b));
          img.src = u; img.classList.remove('ph');
          // оригінал запису, який ще не став на свій день (його чітку копію зробив той, хто надсилав), лежить у transit/ (2.18.0)
          img.onclick = () => openLightbox(u, capText, m.full || (m.transit ? () => transitMedia(m, e, pm => pm.full || pm.view, { noCache: true }) : null));
        }).catch(() => img.replaceWith(h('div', { class: 'cnote', text: 'Превʼю недоступне' })));
      } else if (isPoster(m.poster)) {
        // фото, якого ПК ще не обробив, з іншого пристрою (2.5.0): маленька копія від телефона, оригінал на весь екран — із Google Drive
        const orig = m.transit ? () => transitMedia(m, e, pm => pm.full || pm.view, { noCache: true }) : null;
        wrap.append(h('img', { alt: m.title || '', src: m.poster, onclick: () => openLightbox(m.poster, capText, orig) }));
      } else if (m.transit || m.full) {
        // такий самий запис, але від старої версії, без маленької копії, або фото, копії якого зробити не вийшло (2.18.0): оригінал качаємо
        // лише на дотик, щоб не тягнути мегабайти
        const btn = h('button', { class: 'cnote cphoto', type: 'button', text: 'Фото · натисни, щоб відкрити' });
        btn.onclick = () => {
          if (btn.disabled) return;
          btn.disabled = true; btn.textContent = 'Фото · завантажую…';
          (m.transit ? transitMedia(m, e, pm => pm.view || pm.full, { noCache: true }) : cloud.getMedia(m.full, { noCache: true })).then(b => {
            const u = keep(URL.createObjectURL(b));
            btn.replaceWith(h('img', { alt: m.title || '', src: u, onclick: () => openLightbox(u, capText) }));
            openLightbox(u, capText);
          }).catch(() => { btn.disabled = false; btn.textContent = 'Фото не завантажилось · спробувати ще раз'; });
        };
        wrap.append(btn);
      } else {
        wrap.append(h('div', { class: 'cnote', text: 'Фото: ' + (m.name || '') }));
      }
    } else if (m.kind === 'audio') {
      if (m.blob || m.voice || m.full || m.transit) {
        wrap.append(voicePlayerEl(m, e));
      } else {
        wrap.append(h('div', { class: 'cnote', text: 'Аудіо: ' + (m.title || m.name) + (e.pending ? '' : ' (на ПК)') }));
      }
    } else {
      wrap.append(docs.card(m, e));
    }
    return wrap;
  }

  /* Кілька фото й відео в публікації (2.6.0): гортаються пальцем убік, кожне видно цілком, без обрізки.
     Під ними крапки — скільки всього файлів (якщо їх більше 10 — замість крапок лічильник у куті).
     Висота стрічки — за першим фото (не вужча за 3:4 і не ширша за 1,91:1), решта вписуються в неї цілком */
  const CAR_MIN = 0.75, CAR_MAX = 1.91;
  function carouselEl(list, e) {
    const n = list.length, track = h('div', { class: 'ccar-track' });
    const slides = list.map(m => { const s = h('div', { class: 'ccar-slide' }, mediaEl(m, e, false)); track.append(s); return s; });
    const dots = n <= 10 ? h('div', { class: 'ccar-dots', 'aria-hidden': 'true' }, list.map((_, i) => h('i', { class: i ? '' : 'on' }))) : null;
    const count = n > 10 ? h('span', { class: 'ccar-n', text: `1/${n}` }) : null;
    let cur = 0, raf = 0, ratioSet = false;
    const setRatio = (w, hh) => { if (ratioSet || !w || !hh) return; ratioSet = true; track.style.setProperty('--car', String(Math.max(CAR_MIN, Math.min(CAR_MAX, w / hh)))); };
    if (list[0] && list[0].w && list[0].h) setRatio(list[0].w, list[0].h);
    // подія load не спливає, тож ловимо її на шляху вниз: перше фото (чи обкладинка відео) задає висоту стрічки
    track.addEventListener('load', ev => { const t = ev.target; if (t && t.tagName === 'IMG' && slides[0].contains(t) && t.naturalWidth) setRatio(t.naturalWidth, t.naturalHeight); }, true);
    track.addEventListener('scroll', () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const i = Math.max(0, Math.min(n - 1, Math.round(track.scrollLeft / (track.clientWidth || 1))));
        if (i === cur) return;
        cur = i;
        if (dots) [...dots.children].forEach((d, k) => d.classList.toggle('on', k === i));
        if (count) count.textContent = `${i + 1}/${n}`;
        // відео, яке відгорнули, замовкає
        slides.forEach((s, k) => { if (k !== i) s.querySelectorAll('video').forEach(v => { try { v.pause(); } catch (x) {} }); });
      });
    }, { passive: true });
    // мишкою гортати вбік незручно: стрілки (видно лише на пристроях із мишкою)
    const go = d => track.scrollTo({ left: Math.max(0, Math.min(n - 1, cur + d)) * track.clientWidth, behavior: 'smooth' });
    return h('div', { class: 'ccar' }, track, count, dots,
      h('button', { class: 'ccar-btn prev', type: 'button', 'aria-label': 'Попереднє', text: '‹', onclick: ev => { ev.stopPropagation(); go(-1); } }),
      h('button', { class: 'ccar-btn next', type: 'button', 'aria-label': 'Наступне', text: '›', onclick: ev => { ev.stopPropagation(); go(1); } }));
  }
  // повний текст (нотатка, публікація): довгий тане й розгортається так само, як у розділі (parts.js, 2.26.0)
  const headEnd = () => { const t = document.querySelector('.ch-wiz-head') || document.getElementById('top'), b = t && t.getBoundingClientRect(); return b && b.height ? b.bottom : 0; };
  function textBlock(txt) {
    const el = h('div', { class: 'ctx' }); el.innerHTML = chLinkifyHtml(escHtml(txt));
    window.CSParts.tuck(el, { floor: headEnd });
    return el;
  }
  // підпис замітки: дрібний і неяскравий, довгий так само тане
  function capBlock(txt) {
    const el = h('div', { class: 'ccap' }); el.innerHTML = chLinkifyHtml(escHtml(txt));
    window.CSParts.tuck(el, { floor: headEnd, seen: 150, long: 240, rows: 4, tall: 8, peek: 2.2 });
    return el;
  }

  // картка запису без верхнього рядка: спільна для Хронології, Дня й хронології розділу в майстрі (2.26.0)
  function entryCard(e) {
    const look = lookOf(e), ms = e.media || [];
    const vis = ms.filter(m => isVisual(m, e)), rest = ms.filter(m => !isVisual(m, e));
    const el = h('article', { class: 'cen look-' + look + (vis.length ? ' media-first' : '') });
    const body = h('div', { class: 'cbody' });
    const { txt, el: links } = linksOf(e);
    if (look === 'pub') {
      // публікація: фото й відео → повний текст → голосове та інші файли, одним цілим
      if (vis.length > 1) body.append(carouselEl(vis, e));
      else vis.forEach(m => body.append(mediaEl(m, e, false)));
      if (txt) body.append(textBlock(txt));
      rest.forEach(m => body.append(mediaEl(m, e, false)));
    } else if (look === 'zam') {
      // замітка: фото, відео, голосове чи кружечок, під ним підпис
      ms.forEach(m => body.append(mediaEl(m, e, false)));
      if (txt) body.append(capBlock(txt));
    } else {
      if (txt) body.append(textBlock(txt));
      ms.forEach(m => body.append(mediaEl(m, e, false)));
    }
    if (links) body.append(links);  // рядки посилань, як у розділі (2.24.0)
    return { el, body };
  }
  function entryEl(e, onMutate) {
    const { el, body } = entryCard(e); if (e.id === focusId) el.classList.add('focus');
    // «чекає на ПК» — лише коли програма на ПК уже підключена. Хто поки працює тільки з телефона, у того запис просто лежить у Google Drive
    const sentLabel = cloud.state && cloud.state().pc ? 'надіслано, чекає на ПК' : '';
    const pLabel = e.pending === 'queued' ? 'очікує відправки' : e.pending === 'sending' ? 'надсилається' : e.pending === 'sent' ? sentLabel : e.pending === 'failed' ? 'помилка відправки' : '';
    const meta = [e.time ? e.time.slice(0, 5) : '', e.private ? '🔒' : '', pLabel].filter(Boolean).join(' · ');
    const act = h('div', { class: 'cact', hidden: true });
    const menu = h('div', { class: 'more-menu', hidden: true },
      h('button', { type: 'button', text: 'Змінити', onclick: () => { menu.hidden = true; editEntryInline(e, body, act, onMutate); } }),
      filmsOf(e).length ? h('button', { type: 'button', text: COVER_TXT, onclick: () => { menu.hidden = true; filmSheet(e); } }) : null,
      h('button', { class: 'danger', type: 'button', text: 'Видалити', onclick: async () => { menu.hidden = true; if (!await sure(hasPc() ? 'Видалити запис? На ПК він піде в кошик.' : 'Видалити запис?')) return; markDeletedLocal(e.id); await cloud.deleteEntry(e); onMutate(); } })
    );
    const dotsSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    dotsSvg.setAttribute('viewBox', '0 0 24 24'); dotsSvg.setAttribute('width', '16'); dotsSvg.setAttribute('height', '16');
    dotsSvg.setAttribute('fill', 'currentColor'); dotsSvg.setAttribute('aria-hidden', 'true');
    [5, 12, 19].forEach(cx => {
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', String(cx)); c.setAttribute('cy', '12'); c.setAttribute('r', '1.8');
      dotsSvg.append(c);
    });
    const moreBtn = h('button', {
      class: 'more-btn', type: 'button', 'aria-label': 'Дії з записом',
      onclick: ev => {
        ev.stopPropagation();
        const open = menu.hidden;
        closeAllMenus(menu);
        menu.hidden = !open;
      }
    }, dotsSvg);
    const topRow = h('div', { class: 'cen-top' },
      h('div', { class: 'cmeta', text: sentText(meta, e.pending, e.id), 'data-snd': e.pending === 'sending' ? e.id : null, 'data-txt': e.pending === 'sending' ? meta : null }),
      h('div', { class: 'more-wrap' }, moreBtn, menu)
    );
    el.append(topRow, body, act);
    return el;
  }

  /* ---------- своя обкладинка відео (2.27.0, covers.js) ----------
     «⋯» → «Обкладинка відео». Відео одне й обкладинки в нього ще немає — одразу вибираємо фото. Інакше невелике вікно: біля кожного відео «Вибрати фото»
     чи «Інше фото» і «Повернути кадр із відео». Фото обрізаємо під форму самого відео (crop.js), тож картка не змінює розміру */
  const COVER_TXT = 'Обкладинка відео', BAD_PIC = 'Це фото тут не відкривається. Вибери інше.';
  const filmsOf = e => window.CSCrop && cloud.canCover && cloud.canCover() ? (e.media || []).filter(m => m.id && m.kind === 'video' && !isCircleMedia(m, e)) : [];
  // форма відео: із запису, а немає її там — з його кадру
  async function filmShape(m) {
    if (m.w > 0 && m.h > 0) return m.w / m.h;
    const p = vidFrame(m, 't'), im = await window.CSCrop.picture(p ? await cloud.getMedia(p) : posterBlob(m.poster)); URL.revokeObjectURL(im._u); return im.naturalWidth / im.naturalHeight;
  }
  // вікно вибору фото відкривається лише просто з натискання: до нього нічого не чекаємо
  async function pickFilm(m) {
    const b = await window.CSCrop.pick({ ratio: filmShape(m).catch(() => 0), bad: () => toastMsg(BAD_PIC) }); if (!b) return false;
    try { await cloud.setCover(m.id, b); return true; } catch (x) { toastMsg((x && x.code === 'error' && x.message) || 'Не вдалося зберегти обкладинку. Спробуй ще раз.'); return false; }
  }
  function filmSheet(e) {
    const list = filmsOf(e), prev = document.querySelector('#cov-sheet'); if (prev) prev._shut(); if (!list.length) return;
    if (list.length === 1 && !ownCover(list[0])) { pickFilm(list[0]); return; }
    let mine = []; const box = h('div'), free = () => { mine.forEach(u => URL.revokeObjectURL(u)); mine = []; }, shut = () => { free(); wrap.remove(); };
    const done = ok => { if (!ok) return; if (list.length > 1) draw(); else shut(); };  // відео одне: нова обкладинка вже видна на самій картці
    const row = m => {
      const own = !!ownCover(m), im = h('img', { alt: '' }); filmPic(m, 't').then(b => { const u = URL.createObjectURL(b); mine.push(u); im.src = u; }, () => im.remove());
      return h('div', { class: 'cov' }, h('span', { class: 'cov-p' }, im), h('div', { class: 'cov-b' },
        h('button', { class: 'chip', type: 'button', text: own ? 'Інше фото' : 'Вибрати фото', onclick: () => pickFilm(m).then(done) }),
        own ? h('button', { class: 'link', type: 'button', text: 'Повернути кадр із відео', onclick: () => cloud.setCover(m.id, null).then(() => done(true), () => {}) }) : null));
    };
    const draw = () => { free(); box.replaceChildren(...list.map(row)); };
    const wrap = h('div', { id: 'cov-sheet', class: 'sheet', role: 'dialog', 'aria-label': COVER_TXT, onclick: ev => { if (ev.target === wrap) shut(); } },
      h('div', { class: 'panel' }, h('div', { class: 'sheet-handle' }), h('div', { class: 'ph' }, h('b', { text: COVER_TXT }), h('button', { class: 'link', type: 'button', text: 'Готово', onclick: shut })), box));
    wrap._shut = shut; draw(); document.body.append(wrap);
  }
  // обкладинка змінилася: міняємо саму картинку, картка й стрічка не рухаються. Картинки на картці немає — картка робиться заново. Те, що грає, не чіпаємо
  function repaintFilm(wrap) {
    const f = wrap._film, i = f.pic(); if (!f.idle()) return;
    const anew = () => { if (wrap.isConnected && f.idle()) wrap.replaceWith(mediaEl(f.m, f.e, f.small)); };
    if (i && i.isConnected) filmPic(f.m, f.z).then(b => { i.src = keep(URL.createObjectURL(b)); i.classList.remove('ph'); }, anew); else anew();
  }

  function editEntryInline(e, body, act, onMutate) {
    act.hidden = false;
    const old = e.kind === 'note' || e.kind === 'post' ? e.text : e.caption;
    const ta = h('textarea', { rows: '4' }); ta.value = old || '';
    body.textContent = ''; body.append(ta); act.textContent = '';
    act.append(
      h('button', { class: 'chip', type: 'button', text: 'Зберегти', onclick: async () => { if (ta.value.trim() !== (old || '').trim()) await cloud.editEntry(e, { text: ta.value }); onMutate(); } }),
      h('button', { class: 'link', type: 'button', text: 'Скасувати', onclick: () => onMutate() })
    );
    ta.focus();
  }

  /* ---------- 1. ХРОНОЛОГІЯ (головний режим Архіву) ---------- */
  const TL_SNAP_KEY = 'cs_tl_snap_v1';
  let tlDates = [], tlCursor = 0, tlBusy = false, tlLastY = null, tlLastM = null, tlObs = null;
  let tlLoaded = false, tlDirty = false, tlSig = '';
  // кожне перемальовування Хронології має свій номер: якщо поки воно чекало на дані, почалося новіше, старе нічого
  // не малює. Інакше два оновлення одночасно (наприклад, свайп униз і записи з іншого пристрою) дублювали дні (2.5.0)
  let tlGen = 0, tlDrawing = 0;
  const TL_BATCH = 7;

  function makeDaySection(dateStr, entries) {
    const frag = document.createDocumentFragment();
    const y = +dateStr.slice(0, 4), m = +dateStr.slice(5, 7);
    if (y !== tlLastY) { frag.append(h('div', { class: 'tl-year', text: String(y) })); tlLastY = y; tlLastM = null; }
    if (m !== tlLastM) { frag.append(h('div', { class: 'tl-month', text: MN[m - 1] })); tlLastM = m; }
    const dt = new Date(dateStr + 'T12:00');
    const dayBox = h('section', { class: 'tl-day', 'data-day': dateStr },
      h('div', { class: 'tl-dh' },
        h('button', {
          class: 'tl-date-btn',
          type: 'button',
          text: dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', weekday: 'short' }).replace(/^./, c => c.toUpperCase()),
          onclick: () => openDayMode(dateStr)
        })
      )
    );
    entries.forEach(e => dayBox.append(entryEl(e, () => { tlDirty = true; drawTimeline(false); })));
    frag.append(dayBox);
    return frag;
  }

  function snapSig(dates, dayDocs) {
    const dPart = (dates || []).slice(0, 30).map(x => `${x.date}:${x.count}`).join(',');
    const has = m => (m.lite || m.full || m.transit ? 1 : 0) + (m.view || m.thumb ? 2 : 0) + (m.voice ? 4 : 0);  // (2.13.2) які копії файлу вже є
    // (2.18.0) програми на ПК немає: «надіслано» на екрані нічим не відрізняється від «уже у своєму дні», тож стрічку заради цього не перемальовуємо
    const lane = e => e.pending === 'sent' && !hasPc() ? '' : e.pending || '';
    const ePart = (dayDocs || []).map(d => (d.entries || []).map(e => `${e.id}:${e.updated_at || ''}:${lane(e)}:${(e.media || []).map(has).join('')}`).join(';')).join('|');
    return `${dPart}#${ePart}`;
  }

  function saveTlSnap(dates, dayDocs) {
    try {
      let room = 600000;  // обкладинки від телефона (data:…) — лише в межах цього запасу: місця в localStorage мало
      const lite = dayDocs.map(d => ({
        date: d.date,
        entries: (d.entries || []).map(e => Object.assign({}, e, {
          media: (e.media || []).map(m => {
            const c = Object.assign({}, m, { blob: null });
            if (c.poster) { if (c.poster.length <= room) room -= c.poster.length; else c.poster = null; }
            return c;
          })
        }))
      }));
      localStorage.setItem(TL_SNAP_KEY, JSON.stringify({ dates, days: lite }));
    } catch (e) {}
  }

  function readTlSnap() {
    try { return JSON.parse(localStorage.getItem(TL_SNAP_KEY) || 'null'); } catch (e) { return null; }
  }

  async function loadMoreTimeline() {
    if (tlBusy || tlCursor >= tlDates.length) return;
    tlBusy = true;
    const sent = a.timeline.querySelector('#tl-sentinel'), gen = tlGen;
    if (sent) { sent.hidden = false; }
    try {
      const slice = tlDates.slice(tlCursor, tlCursor + TL_BATCH);
      tlCursor += slice.length;
      const results = await Promise.all(slice.map(item => cloud.getDay(item.date).catch(() => ({ date: item.date, entries: [] }))));
      if (gen !== tlGen) return;  // Хронологію тим часом перемалювали
      const frag = document.createDocumentFragment();
      results.forEach((d, idx) => {
        const visible = (d.entries || []).filter(e => !isDeletedLocal(e.id));
        if (!visible.length) return;
        frag.append(makeDaySection(slice[idx].date, visible));
      });
      if (sent) a.timeline.insertBefore(frag, sent); else a.timeline.append(frag);
      if (sent) sent.hidden = tlCursor >= tlDates.length;
    } finally {
      tlBusy = false;
    }
  }

  function mountSentinel() {
    if (tlObs) { tlObs.disconnect(); tlObs = null; }
    const sent = h('div', { id: 'tl-sentinel', class: 'tl-loader', hidden: tlCursor >= tlDates.length }, h('span', { class: 'spinner', 'aria-label': 'Завантаження' }));
    a.timeline.append(sent);
    if ('IntersectionObserver' in window) {
      tlObs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) loadMoreTimeline(); }, { rootMargin: '350px' });
      tlObs.observe(sent);
    }
  }

  // порожня Хронологія: що тут буде і з чого почати (2.15.0)
  const startBlock = () => h('div', { class: 'start' },
    h('div', { class: 'ghost', 'aria-hidden': 'true' }, h('span'), h('div', {}, h('em'), h('s'), h('s'))),
    h('h2', { text: 'Тут буде твоя хронологія' }),
    h('p', { text: 'Усе, що ти збережеш, стане на свій день. Почни із сьогодні або зі старого фото.' }),
    h('button', { class: 'primary', type: 'button', text: 'Додати перший запис', onclick: () => a.openComposer() }),
    h('p', { class: 'only-wide w-dim', text: 'або перетягни фото просто у вікно' }));
  // чи є на екрані записи: якщо все видалено, теж показуємо початок. Застосунку кажемо, чи є що показувати (підказка про значок)
  function tlShown() {
    const any = !!a.timeline.querySelector('.tl-day');
    if (!any && tlLoaded && tlCursor >= tlDates.length && !a.timeline.querySelector('.start, .empty')) a.timeline.append(startBlock());
    if (a.onTimeline) a.onTimeline(mode === 'timeline' && any);
  }
  // поки відео на весь екран, стрічку під ним не перемальовуємо: воно зникло б разом зі своєю карткою (2.26.0)
  const watched = () => window.CSParts.full() ? window.CSParts.idle() : null;
  async function drawTimeline(force) {
    const gen = ++tlGen; tlDrawing++;
    if (watched()) await watched();
    try { await drawTimelineNow(force, gen); } finally { tlDrawing--; }
    if (gen === tlGen) tlShown();
  }
  async function drawTimelineNow(force, gen) {
    if (tlObs) { tlObs.disconnect(); tlObs = null; }
    const snap = !force && !tlLoaded ? readTlSnap() : null;
    if (snap && snap.dates && snap.dates.length && snap.days && snap.days.length) {
      freeUrls();
      a.timeline.textContent = '';
      tlLastY = null; tlLastM = null;
      tlDates = snap.dates;
      tlCursor = Math.min(TL_BATCH, tlDates.length);
      snap.days.forEach(d => {
        const visible = (d.entries || []).filter(e => !isDeletedLocal(e.id));
        if (visible.length) a.timeline.append(makeDaySection(d.date, visible));
      });
      tlSig = snapSig(tlDates, snap.days);
      tlLoaded = true; tlDirty = false;
      mountSentinel();
      syncTimelineQuiet(false);
      return;
    }

    freeUrls();
    a.timeline.textContent = '';
    tlLastY = null; tlLastM = null; tlCursor = 0;
    const initLoader = h('div', { class: 'tl-loader' }, h('span', { class: 'spinner', 'aria-label': 'Завантаження' }));
    a.timeline.append(initLoader);
    const ld = await cloud.listDates({ force });
    if (gen !== tlGen) return;  // почалося новіше перемальовування
    initLoader.remove();
    tlDates = ld.dates || [];
    if (!tlDates.length) {
      tlLoaded = true; tlDirty = false; tlSig = '';
      a.timeline.append(ld.error ? h('p', { class: 'empty', text: ld.error.code === 'auth' ? 'Записи з’являться тут після входу.' : ld.error.msg }) : startBlock());
      return;
    }
    const firstSlice = tlDates.slice(0, TL_BATCH);
    const firstDocs = await Promise.all(firstSlice.map(item => cloud.getDay(item.date, { force }).catch(() => ({ date: item.date, entries: [] }))));
    if (gen !== tlGen) return;
    tlCursor = firstSlice.length;
    firstDocs.forEach((d, idx) => {
      const visible = (d.entries || []).filter(e => !isDeletedLocal(e.id));
      if (visible.length) a.timeline.append(makeDaySection(firstSlice[idx].date, visible));
    });
    tlSig = snapSig(tlDates, firstDocs);
    saveTlSnap(tlDates, firstDocs.map((d, idx) => ({ date: firstSlice[idx].date, entries: d.entries || [] })));
    tlLoaded = true; tlDirty = false;
    mountSentinel();
  }

  let quietBusy = false, quietAgain = false;
  async function syncTimelineQuiet(force) {
    if (!tlLoaded) return;
    if (quietBusy) { quietAgain = true; return; }  // попросили, поки йде попереднє: повторимо, щойно воно скінчиться
    quietBusy = true;
    const gen = tlGen;
    try {
      const ld = await cloud.listDates({ force: !!force });
      const freshDates = ld.dates || [];
      if (!freshDates.length) return;
      const firstSlice = freshDates.slice(0, TL_BATCH);
      const firstDocs = await Promise.all(firstSlice.map(item => cloud.getDay(item.date, { force: !!force }).catch(() => ({ date: item.date, entries: [] }))));
      // поки чекали на дані, Хронологію почали перемальовувати повністю: вона й покаже свіже
      if (gen !== tlGen || tlDrawing) return;
      if (window.CSOpen) { await window.CSOpen.done; if (gen !== tlGen || tlDrawing) return; }  // анімація відкриття ще летить до верхнього запису: хай спершу стане на місце (2.16.0)
      if (watched()) { await watched(); if (gen !== tlGen || tlDrawing) return; }
      const newSig = snapSig(freshDates, firstDocs);
      const mapped = firstDocs.map((d, idx) => ({ date: firstSlice[idx].date, entries: d.entries || [] }));
      saveTlSnap(freshDates, mapped);
      if (newSig !== tlSig) {
        tlGen++;  // а якщо в цей час чекає старіше підвантаження, хай не дописує свої дні
        if (tlObs) { tlObs.disconnect(); tlObs = null; }
        freeUrls();
        a.timeline.textContent = '';
        tlLastY = null; tlLastM = null;
        tlDates = freshDates;
        tlCursor = firstSlice.length;
        mapped.forEach(d => {
          const visible = (d.entries || []).filter(e => !isDeletedLocal(e.id));
          if (visible.length) a.timeline.append(makeDaySection(d.date, visible));
        });
        tlSig = newSig;
        tlDirty = false;
        mountSentinel();
        tlShown();
      }
    } finally {
      quietBusy = false;
      if (quietAgain) { quietAgain = false; syncTimelineQuiet(false); }
    }
  }

  /* ---------- 2. ДЕНЬ (календар + перехід між сусідніми днями) ---------- */
  const cal = h('div', { class: 'ccal' }), day = h('div', { class: 'cday' });
  a.archive.textContent = ''; a.archive.append(cal, day);

  // дні із записами — папки зі знімком і числом записів (2.24.0, folders.js)
  const folders = window.CSFolders.create({ cloud, isPoster, isVidPath, isCircleMedia, isDeletedLocal, ownCover, posterBlob: u => posterBlob(u) });
  let calSig = '', calGen = 0, dayGen = 0;
  async function drawCal(force) {
    const gen = ++calGen, y = V.y, m = V.m, r = await cloud.listMonth(y, m, { force });
    if (gen !== calGen) return;  // поки чекали, перегорнули на інший місяць
    const first = (new Date(y, m - 1, 1).getDay() + 6) % 7, n = new Date(y, m, 0).getDate(), cells = [], days = {}, sig = `${y}-${m}:` + JSON.stringify(r.days);
    for (const d of Object.keys(r.days)) days[`${y}-${pad(m)}-${pad(d)}`] = r.days[d];
    if (sig === calSig) {  // місяць той самий: змінився лише обраний день, папки не перемальовуємо
      cal.querySelectorAll('.cd').forEach(b => b.classList.toggle('sel', b.dataset.d === sel)); folders.fill(cal, days); return;
    }
    calSig = sig;
    ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'].forEach(x => cells.push(h('span', { class: 'wd', text: x })));
    for (let i = 0; i < first; i++) cells.push(h('span'));
    for (let d = 1; d <= n; d++) {
      const k = `${y}-${pad(m)}-${pad(d)}`, b = h('button', {
        type: 'button',
        class: 'cd' + (k === sel ? ' sel' : '') + (k === today ? ' now' : ''),
        'data-d': k,
        'aria-label': `${d} ${MN[m - 1]}${r.days[d] ? ', записів: ' + r.days[d] : ''}`,
        text: String(d),
        onclick: () => { sel = k; focusId = null; drawCal(); drawDay(); }
      });
      if (r.days[d]) folders.face(b, k, r.days[d]);
      cells.push(b);
    }
    const go = dm => { V.m += dm; if (V.m < 1) { V.m = 12; V.y--; } if (V.m > 12) { V.m = 1; V.y++; } drawCal(); };
    cal.textContent = '';
    cal.append(
      h('div', { class: 'chead' },
        h('button', { class: 'icon', type: 'button', 'aria-label': 'Попередній місяць', text: '‹', onclick: () => go(-1) }),
        h('b', { text: `${MN[V.m - 1]} ${V.y}` }),
        h('button', { class: 'icon', type: 'button', 'aria-label': 'Наступний місяць', text: '›', onclick: () => go(1) }),
        h('button', { class: 'link', type: 'button', text: 'Сьогодні', onclick: () => { V = { y: T.getFullYear(), m: T.getMonth() + 1 }; sel = today; drawCal(); drawDay(); } })
      ),
      h('div', { class: 'cgrid' }, cells)
    );
    folders.fill(cal, days);
  }

  async function drawDay(force) {
    if (watched()) await watched();
    freeUrls();
    const at = sel, gen = ++dayGen, d = await cloud.getDay(at, { force }), dt = new Date(at + 'T12:00');
    if (gen !== dayGen) return;  // поки чекали, обрали інший день
    day.textContent = '';
    day.append(
      h('div', { class: 'dhead' },
        h('div', {}, h('b', { text: dt.toLocaleDateString('uk-UA', { weekday: 'long' }) }), h('div', { class: 'dsub', text: dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' }) })),
        // у майбутні дні записів не додаємо (2.6.0)
        at <= isoDay(new Date()) ? h('button', { class: 'chip', type: 'button', text: 'Додати в цей день', onclick: () => a.openComposer(at) }) : null
      )
    );
    const dayEntries = (d.entries || []).filter(e => !isDeletedLocal(e.id));
    if (d.stale) day.append(h('p', { class: 'cnote', text: 'Показано збережену копію, свіжих даних немає.' }));
    if (d.error && !dayEntries.length && !d.stale) day.append(h('p', { class: 'cnote', text: d.error.msg }));
    if (!dayEntries.length && !d.error) day.append(h('p', { class: 'empty', text: 'У цей день записів немає.' }));
    dayEntries.forEach(e => day.append(entryEl(e, () => { tlDirty = true; drawDay(); drawCal(); })));
    if (!d.error) folders.seen(at, d.entries || []);
    const f = day.querySelector('.focus'); if (f && f.scrollIntoView) f.scrollIntoView({ block: 'center' });
  }

  function setMode(m) {
    mode = m;
    a.modes.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    a.timeline.hidden = m !== 'timeline';
    a.archive.hidden = m !== 'day';
    if (m === 'timeline') {
      if (!tlLoaded || tlDirty) drawTimeline(false); else tlShown();
    } else {
      if (a.onTimeline) a.onTimeline(false);
      drawCal();
      drawDay();
    }
  }
  function openDayMode(date, id) {
    sel = date; focusId = id || null;
    V = { y: +date.slice(0, 4), m: +date.slice(5, 7) };
    setMode('day');
    if (a.onOpenDay) a.onOpenDay();
  }
  a.modes.querySelectorAll('button').forEach(b => { b.onclick = () => setMode(b.dataset.m); });

  /* ---------- 3. ПОШУК ---------- */
  const q = h('input', { type: 'search', placeholder: 'Слово, місяць або рік', enterkeyhint: 'search', 'aria-label': 'Пошук по архіву' });
  const res = h('div', { class: 'cres' });
  a.searchRoot.textContent = '';
  a.searchRoot.append(h('div', { class: 'csearch' }, q), res);

  let st = 0;
  async function doSearch() {
    const text = q.value.trim(), id = ++st; res.textContent = '';
    if (!text) { res.append(h('div', { class: 'find' }, h('p', { text: 'Знайди будь-який день за словом, місяцем або роком.' }), h('small', { text: 'Наприклад: море, липень, 2026' }))); return; }
    res.append(h('p', { class: 'empty', text: 'Шукаю…' }));
    const r = await cloud.searchArchive(text); if (id !== st) return;
    res.textContent = '';
    res.append(h('div', { class: 'rhead', text: r.results.length ? `Знайдено: ${r.results.length}` : 'Нічого не знайдено' }));
    if (r.error && r.error.code !== 'offline') res.append(h('p', { class: 'cnote', text: r.error.msg }));
    r.results.forEach(x => res.append(h('button', {
      class: 'rit', type: 'button',
      onclick: () => openDayMode(x.date, x.id)
    },
    h('b', { text: new Date(x.date + 'T12:00').toLocaleDateString('uk-UA', { day: 'numeric', month: 'short', year: 'numeric' }) + (x.pending ? ' · очікує' : '') }),
    h('span', { text: x.snippet }))));
  }
  let qt; q.oninput = () => { clearTimeout(qt); qt = setTimeout(doSearch, 280); };
  doSearch();

  /* ---------- 4. РОЗДІЛИ ---------- */
  function openChapterModal(renderFn) {
    const m = document.querySelector('#ch-modal'), p = document.querySelector('#ch-panel');
    if (!m || !p) return;
    p.textContent = '';
    renderFn(p, () => { m.hidden = true; });
    m.hidden = false;
    m.onclick = ev => { if (ev.target === m) m.hidden = true; };
  }

  /* ---------- Desktop-parity Chapter Engine (matches chapters.py 1:1) ---------- */
  const CH_MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
  const CH_MONTHS_N = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
  const CH_WEEKDAYS = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'п’ятниця', 'субота'];
  const chPlural = (n, f) => {
    const a = n % 10, b = n % 100;
    return a === 1 && b !== 11 ? f[0] : (a >= 2 && a <= 4 && (b < 12 || b > 14)) ? f[1] : f[2];
  };
  const chFDate = ds => {
    const dt = new Date(ds + 'T12:00');
    return isNaN(dt) ? ds : `${dt.getDate()} ${CH_MONTHS[dt.getMonth()]} ${dt.getFullYear()}`;
  };
  // дати розділу для обкладинки: від першого дня із записами до останнього
  const chRange = ch => {
    const days = (ch.days || []).filter(d => d.entries && d.entries.length);
    return days.length ? fmtChPeriod(days[0].date, days[days.length - 1].date) : (ch.period || '');
  };
  // слова з живими адресами й рядки посилань із картинками — спільні з вікном програми на комп’ютері (links.js)
  const LK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="', chLinkifyHtml = window.CSLinks.words, chLinks = window.CSLinks.split;
  const chTubes = ch => new Set(((ch && ch.tubes) || []).filter(x => typeof x === 'string'));  // які відео YouTube автор показав у розділі великою обкладинкою (2.27.0)
  const chUrls = (ch, hidden) => { const big = chTubes(ch); return (ch.days || []).flatMap(d => [...(hidden ? [] : [chLinks(String((ch.dayTexts || {})[d.date] || '').trim(), null, big)]), ...(d.entries || []).filter(e => !!e.private === !!hidden).map(e => chLinks(textOf(e).trim(), e.links, big))]).flatMap(x => x.urls); };
  // для підпису сторінки за посиланням картинки сайтів не рахуємо: на іншому телефоні та сама картинка стиснеться трохи інакше
  const chNoPics = s => s.replace(/(rel="noopener noreferrer"><img alt="" src=")data:[^"]+/g, '$1');
  // посилання запису в стрічці: текст без адрес, які показують рядки, і самі рядки. grown — картка стала вищою
  function linksOf(e, grown) { const { txt, rows } = chLinks(textOf(e).trim(), e.links); return { txt, el: rows ? window.CSLinks.box(rows, !!e.private, grown) : null }; }
  const chPlanRows = ars => {
    const rows = []; let i = 0, k = 0;
    const targets = [2.8, 3.4, 2.3];
    while (i < ars.length) {
      const a = ars[i], left = ars.length - i;
      if (a >= 2.0 || (a >= 1.45 && k % 4 === 0 && left > 1)) { rows.push(1); i++; k++; continue; }
      const t = targets[k % 3]; let s = 0, n = 0;
      while (i + n < ars.length && n < 3) { s += ars[i + n]; n++; if (s >= t) break; }
      if (ars.length - (i + n) === 1 && n < 3) n++;
      rows.push(n); i += n; k++;
    }
    return rows;
  };
  const chNormStyle = ch => {
    const st = (ch && ch.style) || {};
    // тему «Папір» (зі шрифтом старої книги) прибрано у 2.20.0: розділи, де її вибрали, показуємо світлими
    const said = st.theme || (ch && ch.theme), theme = said === 'paper' ? 'light' : ['auto', 'dark', 'light'].includes(said) ? said : 'auto';
    const cover = ['big', 'compact', 'minimal'].includes(st.cover) ? st.cover : 'big';
    const layout = 'rhythm';  // розкладка фото з телефона поки одна — «Ритмічні ряди» (2.8.0), і в старих главах теж
    const intro = String(st.intro || (ch && ch.intro) || '');
    return { theme, cover, layout, intro };
  };
  /* Обкладинка одного формату 4:5 (2.26.0; раніше 5:4): яку частину фото на ній видно. x, y — де вона, у відсотках; z — у скільки разів фото наближене, 1…4.
     У розділах, складених раніше, z немає, а x, y інколи записані частками 0…1 */
  const chFocus = f => {
    const part = f && !f.z && f.x <= 1 && f.y <= 1 ? 100 : 1, n = v => typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(100, Number((v * part).toFixed(2)))) : 50;
    return f ? [n(f.x), n(f.y), f.z > 1 ? Math.min(4, Number(Number(f.z).toFixed(3))) : 1] : [50, 50, 1];
  };
  // розмір назви там, де скрипти вимкнено (файл розділу в Telegram): найбільший, з яким вона вміститься. Зі скриптами його точно міряє сторінка
  const chTitleSize = t => { const n = [...t].length, w = Math.max(1, ...t.split(/\s+/).map(x => [...x].length)); return Math.max(24, Math.min(46, Math.floor(610 / w), Math.floor(267 / Math.sqrt(n || 1)))); };
  /* Обкладинка розділу (2.10.4). ch.coverPath — шлях превʼю фото в Google Drive, його робить програма на комп’ютері. Фото з телефона,
     якого вона ще не обробила (а в тих, хто користується лише телефоном, не обробить ніколи), превʼю не має. Раніше таке фото
     на обкладинку не потрапляло зовсім. Тепер для нього записуємо шлях, за яким комп’ютер поклав би превʼю
     (media/рік/місяць/день/<id фото>.view.webp): так програма на комп’ютері знаходить обкладинку сама, а телефон, поки превʼю немає,
     бере саме фото з розділу — копію в телефоні, оригінал із transit/ у Google Drive або маленьку копію із запису */
  const coverKey = (m, date) => m.view || m.thumb || (m.id && (m.blob || m.transit || m.sent || isPoster(m.poster) || (m.lq && m.full)) ? `media/${String(date).replace(/-/g, '/')}/${m.id}.view.webp` : '');
  // яке фото розділу стоїть на обкладинці: { path, m, e }; m немає, коли фото в розділі не знайшлося (тоді беремо файл за шляхом, як раніше)
  const coverOf = ch => {
    const path = ch && ch.coverPath;
    if (!path) return null;
    for (const d of ch.days || []) for (const e of d.entries || []) for (const m of e.media || []) {
      const date = e.date || d.date;
      if (m.kind === 'image' && (coverKey(m, date) === path || (m.id && path.includes(`/${m.id}.view.`)))) return { path, m, e: { id: e.id, date } };
    }
    return { path, m: null, e: null };
  };
  const posterBlob = u => {
    const i = u.indexOf(','), s = atob(u.slice(i + 1)), a = new Uint8Array(s.length);
    for (let k = 0; k < s.length; k++) a[k] = s.charCodeAt(k);
    return new Blob([a], { type: u.slice(5, u.indexOf(';')) });
  };
  // саме фото обкладинки. small — для картки й майстра вистачить маленької копії; для сторінки розділу беремо найкраще, що є.
  // how.small — кращого за маленьку копію зараз немає (картинка превʼю, 2.11.0)
  async function coverBlob(c, small, how) {
    let m = c.m;
    if (!m) return cloud.getMedia(c.path);
    if (!m.blob && !m.view && !m.thumb && !isPoster(m.poster)) {
      // розділ прийшов з іншого пристрою: у списку розділів картинок немає, вони є в самому записі
      const day = await cloud.getDay(c.e.date).catch(() => null);
      const fe = ((day && day.entries) || []).find(x => x.id === c.e.id);
      m = ((fe && fe.media) || []).find(x => x.id === m.id) || m;
    }
    if (m.blob) return m.blob;
    const p = m.view || m.thumb;
    if (m.full && bestPic(m) === m.full && (!small || !p)) {  // чіткої копії ще немає: беремо оригінал (2.18.1)
      try { return await cloud.getMedia(m.full, { noCache: true }); } catch (err) { if (!p) throw err; if (how) how.small = true; }
    }
    if (p) return cloud.getMedia(p);
    if (small && isPoster(m.poster)) return posterBlob(m.poster);
    if (m.transit) {
      try { return await transitMedia(m, c.e, bestPic, { noCache: true }); }
      catch (err) { if (!isPoster(m.poster)) throw err; }
    }
    if (isPoster(m.poster)) { if (how) how.small = true; return posterBlob(m.poster); }
    throw new Error('none');
  }
  const chStatsText = (days) => {
    let nPhoto = 0, nVid = 0, nAud = 0, nPost = 0, nNote = 0;
    (days || []).forEach(d => (d.entries || []).forEach(e => {
      if (e.kind === 'post') { nPost++; (e.media || []).forEach(m => { if (m.kind === 'image') nPhoto++; }); }
      else if (e.kind === 'note') nNote++;
      else {
        const ms = e.media || [];
        if (ms.length) ms.forEach(m => {
          if (m.kind === 'image') nPhoto++;
          else if (m.kind === 'video') nVid++;
          else if (m.kind === 'audio') nAud++;
        });
        else if (e.kind === 'video') nVid++;
        else if (e.kind === 'audio') nAud++;
      }
    }));
    const s = [`${days.length} ${chPlural(days.length, ['день', 'дні', 'днів'])}`];
    if (nPhoto) s.push(`${nPhoto} фото`);
    if (nVid) s.push(`${nVid} відео`);
    if (nAud) s.push(`${nAud} ${chPlural(nAud, ['аудіозапис', 'аудіозаписи', 'аудіозаписів'])}`);
    if (nPost) s.push(`${nPost} ${chPlural(nPost, ['публікація', 'публікації', 'публікацій'])}`);
    if (nNote) s.push(`${nNote} ${chPlural(nNote, ['нотатка', 'нотатки', 'нотаток'])}`);
    return s.join(' · ');
  };

  /* Повна версія глави. Оригінали довгих відео лежать лише на комп’ютері, тож главу з ними збирає програма на ПК:
     телефон кладе в главу запит full = {rev, videos}, ПК пише стан у chapters/builds.json. */
  const chPcOnlyVideos = days => (days || []).reduce((s, d) => s + (d.entries || []).reduce((t, e) => t + (e.media || []).filter(m => m && m.kind === 'video' && !m.full).length, 0), 0);
  const chFmtSize = n => n >= 1e8 ? `${(n / 1e9).toFixed(1).replace('.', ',')} ГБ` : `${Math.max(1, Math.round(n / 1e6))} МБ`;
  const chOrigText = n => n === 1 ? 'Оригінал 1 відео є лише на комп’ютері.' : `Оригінали ${n} відео є лише на комп’ютері.`;
  const chFullState = (ch, builds) => {
    if (!ch || !ch.full || !ch.full.rev) return null;
    const b = builds && builds[ch.id];
    // (2.10.2) оригінали в Google Drive: комп’ютер повних версій не збирає, тож «чекає на комп’ютер» не пишемо. Лишається лише готова
    if (pcDrive() && !(b && b.rev === ch.full.rev && b.state === 'done')) return null;
    // (2.9.0) скільки файлів цей телефон ще не надіслав у Google Drive: поки вони в дорозі, комп’ютеру нема з чого збирати
    const pend = cloud.state ? Number(cloud.state().pending) || 0 : 0;
    const sending = { cls: 'wait', text: `Повна версія: телефон ще надсилає файли (${pend})`, note: 'Не закривай Rozdily на цьому телефоні, доки файли не надішлються. Далі комп’ютер збере повну версію сам.' };
    if (b && b.rev === ch.full.rev) {
      if (b.state === 'done') return { cls: 'ok', final: true, text: `Повна версія готова · ${chFmtSize(b.size || 0)}`,
        note: 'Лежить на комп’ютері, у папці Chapters поруч із програмою.' + (b.missing ? ` Не знайдено на комп’ютері файлів: ${b.missing}.` : '') };
      if (b.state === 'building') return { cls: 'busy', text: 'Повна версія: комп’ютер збирає…', note: 'Не вимикай комп’ютер, поки збирання не закінчиться.' };
      if (b.state === 'waiting') return pend ? sending : { cls: 'wait', text: 'Повна версія: комп’ютер отримує файли з телефона',
        note: 'За кілька хвилин він збере повну версію сам — нічого робити не треба. Якщо файли додавали з іншого телефона, відкрий Rozdily на ньому.' };
      if (b.state === 'error') {
        const msg = String(b.msg || '').trim();
        return { cls: 'err', final: true, retry: true, text: 'Повну версію не вдалося зібрати', note: msg ? msg.charAt(0).toUpperCase() + msg.slice(1) : '' };
      }
    }
    if (ch.syncState && ch.syncState !== 'synced') return { cls: 'wait', text: 'Повна версія: чекає синхронізації з Google Drive', note: 'Розділ ще не потрапив у Google Drive. Перевір інтернет.' };
    if (pend) return sending;
    return { cls: 'wait', text: 'Повна версія: чекає, поки увімкнеться комп’ютер',
      note: `${chOrigText(ch.full.videos || 0)} Коли на комп’ютері буде відкрита програма Rozdily, вона сама збере повну версію.` };
  };
  const chPaintFull = (el, ch, builds, onRetry) => {
    const s = chFullState(ch, builds);
    el.textContent = '';
    el.hidden = !s;
    if (!s) return;
    el.className = 'ch-full ' + s.cls;
    el.dataset.final = s.final ? '1' : '';
    el.append(h('b', { class: 'ch-full-t', text: s.text }));
    if (s.note) el.append(h('small', { class: 'ch-full-n', text: s.note }));
    if (s.retry && onRetry) el.append(h('button', { class: 'link ch-full-retry', type: 'button', text: 'Спробувати ще раз', onclick: onRetry }));
  };

  const MAX_EMBED_SINGLE = 20 * 1024 * 1024;
  const MAX_EMBED_TOTAL  = 45 * 1024 * 1024;

  const blobToDataUrl = blob => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result || ''));
    r.onerror = () => rej(r.error || new Error('read-failed'));
    r.readAsDataURL(blob);
  });
  const fmtMb = bytes => (bytes / (1024 * 1024)).toFixed(1) + ' МБ';

  function createExportProgress() {
    const barFill = h('div', { class: 'ch-export-fill' });
    const lbl = h('p', { class: 'ch-export-lbl', text: 'Підготовка експорту…' });
    const sub = h('small', { class: 'ch-export-sub', text: 'Будь ласка, не закривай сторінку' });
    const el = h('div', { class: 'ch-export-overlay' },
      h('div', { class: 'ch-export-card' },
        h('b', { text: 'Експорт розділу' }),
        lbl,
        h('div', { class: 'ch-export-bar' }, barFill),
        sub
      )
    );
    document.body.append(el);
    return {
      update(done, total, bytes, note) {
        barFill.style.width = (total ? Math.round((done / total) * 100) : 100) + '%';
        lbl.textContent = note || `Вбудовую медіа: ${done} з ${total} · ${fmtMb(bytes)}`;
      },
      close() { el.remove(); }
    };
  }

  /* Глава (2.7.0) — одна й та сама сторінка всюди: у застосунку, у файлі «Поділитися» і в програмі на комп’ютері.
     Оформлення (chapter-page.css) і скрипт (chapter-page.js) ті самі, що й у chapters.py на ПК (текст до символу),
     розмітка теж та сама, тож глава виглядає однаково в кожному стилі. chapterBodyHtml збирає вміст сторінки,
     а R вирішує, звідки беруться фото, відео й голосові: chFileMedia вкладає їх у сам файл,
     chViewMedia (перегляд у застосунку) лише позначає їх, а вантажить, коли до них догортали */
  const CH_V = '87';  // те саме число, що й ?v= в index.html і chapter-view.html
  let chAssets = null;
  const chPageAssets = () => chAssets || (chAssets = Promise.all(['chapter-page.css', 'chapter-page.js'].map(f =>
    fetch(`${f}?v=${CH_V}`).then(r => { if (!r.ok) throw new Error('assets'); return r.text(); })))
    .catch(err => { chAssets = null; throw err; }));
  /* Голосове (2.8.0): хвиля, як у стрічці застосунку, у кольорах теми, і довжина запису. Риски малює скрипт сторінки
     від data-s — номера файлу, як у стрічці (тож хвиля та сама). data-d — довжина в секундах, якщо вже відома.
     Де скрипти вимкнено (файл глави в Telegram чи «Файлах» на iPhone), лишається звичайний плеєр <audio controls> — він грає */
  const chSeed = m => String(m.id || m.name || 'voice');
  const chPlayer = (a, seed, dur) => `<div class="ap" data-s="${escHtml(seed)}"${dur > 0 ? ` data-d="${dur}"` : ''}><button class="ap-p" type="button" aria-label="Слухати"><svg viewBox="0 0 24 24"><path d="M8 5.14v14l11-7-11-7z"/></svg></button>`
    + `<span class="ap-m"><span class="ap-w"></span><span class="ap-t">0:00</span></span><button class="ap-s" type="button" aria-label="Швидкість">1×</button><audio controls preload="metadata"${a}></audio></div>`;
  // --r — ширина кадру, поділена на висоту (із запису): рамка відео одразу потрібного розміру й без чорних смуг, навіть де скрипти вимкнено
  const chVR = m => m && m.w > 0 && m.h > 0 ? ` style="--r:${(m.w / m.h).toFixed(4)}"` : '';
  const chVideo = (a, m) => `<video controls playsinline webkit-playsinline preload="metadata"${chVR(m)}${a}></video>`;
  // фото: прихована позначка поруч відкриває його на весь екран навіть без скриптів (натиснули — фото на весь екран, ще раз — назад)
  const chImg = a => `<label class="zx"><input type="checkbox" hidden><img class="z" loading="lazy" alt=""${a}></label>`;
  // поки фото вантажиться, місце під ним — за розміром із запису; --ar — ширина, поділена на висоту: високе фото стає вужчим за екран (2.22.0)
  const chFix = m => m && m.w > 0 && m.h > 0 ? ` style="--ar:${(m.w / m.h).toFixed(4)};aspect-ratio:${Math.round(m.w)}/${Math.round(m.h)}"` : '';
  /* документ у розділі (2.23.0). PDF — картка з обкладинкою: це його перша сторінка. r каже, що з нею можна: { tag — button, a чи div (не відкривається),
     a — її атрибути, pic — звідки обкладинка (немає — bare: маленький значок замість аркуша), w, h, pages — якщо в самому записі їх немає,
     note — чому не відкривається }. Інший файл — рядок із назвою */
  const DOC_D = 'M13.500 3H7.500A1.500 1.500 0 0 0 6 4.500v15A1.500 1.500 0 0 0 7.500 21h9a1.500 1.500 0 0 0 1.500-1.500V7.500zM13.500 3v4.500H18', DOC_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${DOC_D}"/></svg>`;
  const chShape = (w, x) => (Math.min(1.6, Math.max(0.4, x / w))).toFixed(4);  // висота обкладинки, поділена на ширину
  const chDoc = (m, r) => {
    const D = window.CSDocs, name = D.nameOf(m); r = r || { tag: 'div', a: '', pic: '' };
    if (!isPdf(m)) return `<div class="lk"><em>${DOC_ICON}</em><span><b>${escHtml(name)}</b><small>${escHtml(D.label(m))}</small></span></div>`;
    const w = m.w || r.w, x = m.h || r.h, ok = !!r.pic && w > 0 && x > 0, open = r.tag !== 'div';
    return `<${r.tag}${r.tag === 'button' ? ' type="button"' : ''} class="pdf ${!r.pic ? 'bare' : ok && w > x ? 'flat' : 'tall'}"${r.a}${open ? ` aria-label="Відкрити PDF: ${escHtml(name)}"` : ''}>`
      + `<span class="sheet"${ok ? ` style="aspect-ratio:1/${chShape(w, x)}"` : ''}>${DOC_ICON}${r.pic ? `<img alt=""${r.pic}>` : ''}</span>`
      + `<span class="pt"><b>${escHtml(name)}</b><small>${escHtml(D.label(m, r.pages) + (r.note ? ' · ' + r.note : ''))}</small></span>${open ? `${LK}m9 5 7 7-7 7"/></svg>` : ''}</${r.tag}>`;
  };
  // довжина голосового з самого файлу: на iPhone плеєр не дізнається її, поки голосове не ввімкнули
  const chAudioDur = async blob => {
    const C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!blob || !C || blob.size > 12 * 1024 * 1024) return 0;
    try {
      const buf = await blob.arrayBuffer();
      let ctx; try { ctx = new C(1, 1, 8000); } catch (_) { ctx = new C(1, 1, 44100); }
      const ab = await new Promise((res, rej) => { const p = ctx.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); });
      return ab && isFinite(ab.duration) && ab.duration > 0 ? Math.round(ab.duration * 10) / 10 : 0;
    } catch (_) { return 0; }
  };

  // кінець розділу (2.22.0): нагору — і посилання на Rozdily, щоб читач міг одразу почати свій розділ
  const CH_HOME = 'https://pavlenkodesigns.github.io/chapters-mobile/';
  const CH_END = `<footer><a class="gl up" href="#top">${LK}M12 20V4.500M5 11.500l7-7 7 7"/></svg>На початок</a><p>Створено в <a class="home" href="${CH_HOME}" target="_blank" rel="noopener">Rozdily</a></p></footer>`;

  async function chapterBodyHtml(ch, R) {
    await window.CSLinks.ready(chUrls(ch), R.wait);  // картинки посилань: для файлу й сторінки за посиланням на нові трохи чекаємо (2.24.0)
    const st = chNormStyle(ch);
    const [fx, fy, fz] = chFocus(ch.coverFocus);
    const dayTitles = ch.dayTitles || {};
    const dayTexts = ch.dayTexts || {};
    const tubes = chTubes(ch);
    const title = ch.title || 'Розділ';
    const cov = st.cover !== 'minimal' ? coverOf(ch) : null;
    const cover = cov ? await R.cover(cov) : null;

    const days = (ch.days || []).filter(d => d.entries && d.entries.length);
    const multiMonth = new Set(days.map(d => d.date.slice(0, 7))).size > 1;
    let lastMonth = '', carN = 0;
    const parts = [];
    const toc = [];

    for (const d of days) {
      const ds = d.date;
      const dt = new Date(ds + 'T12:00');
      const ym = ds.slice(0, 7);
      if (multiMonth && ym !== lastMonth) {
        parts.push(`<div class="month"><small>${dt.getFullYear()}</small>${CH_MONTHS_N[dt.getMonth()]}</div>`);
        lastMonth = ym;
      }
      const dtitle = String(dayTitles[ds] || '').trim();
      const dtext = chLinks(String(dayTexts[ds] || '').trim(), null, tubes);
      parts.push(
        `<section class="day" id="d-${escHtml(ds)}"><header class="dh">`
        + `<div class="dnum">${dt.getDate()}</div>`
        + `<div class="dmeta"><b>${CH_MONTHS[dt.getMonth()]}</b>${CH_WEEKDAYS[dt.getDay()]}</div>`
        + (dtitle ? `<h2 class="dtt">${escHtml(dtitle)}</h2>` : '')
        + `</header>`
        + (dtext.txt ? `<div class="dtx">${chLinkifyHtml(escHtml(dtext.txt))}</div>` : '') + dtext.rows
      );

      let gal = [];
      const flushGal = () => {
        if (!gal.length) return;
        const fig = (g, extra = '') => `<figure${extra}>${chImg(g.a)}${g.cap ? `<figcaption>${escHtml(g.cap)}</figcaption>` : ''}</figure>`;
        // розкладка фото з телефона — «Ритмічні ряди» (2.8.0); одне фото в ряду — на всю ширину, як фото з підписом і в публікації
        let i = 0;
        for (const n of chPlanRows(gal.map(g => g.ar))) {
          const row = gal.slice(i, i + n); i += n;
          if (n === 1) {
            const g = row[0], ar = Number(g.ar.toFixed(3));
            parts.push(`<div class="gr ${ar < 1.0 ? 'solo' : 'hero1'}">${fig(g, ` style="--ar:${ar}"`)}</div>`);
          } else {
            parts.push(`<div class="gr">${row.map(g => fig(g, ` style="--ar:${Number(g.ar.toFixed(3))}"`)).join('')}</div>`);
          }
        }
        gal = [];
      };

      const pcVideoNote = () => (hasPc() && !pcDrive() ? 'Відео (оригінал на ПК)' : 'Відео (завелике для цього файлу)');
      // типи записів (2.6.0): просто фото — у галерею глави (як обрано в оформленні); замітка — файл на всю ширину,
      // під ним короткий підпис; публікація — одним цілим: фото й відео (кілька гортаються вбік), під ними текст, під ним голосове.
      // Окремий текст — абзац (два тексти поспіль розділяє коротка риска), окреме голосове — у власній картці
      for (const e of d.entries) {
        const ms = e.media || [], look = lookOf(e), { txt, rows } = chLinks(textOf(e).trim(), e.links, tubes);
        if (look === 'text' || (!ms.length && look !== 'pub')) {
          flushGal();
          parts.push(txt ? `<div class="note">${chLinkifyHtml(escHtml(txt))}${rows}</div>` : rows);  // слова й посилання одного запису — на одній плашці (2.26.0)
          continue;
        }
        if (look === 'pub') {
          flushGal();
          const vis = [], auds = [], files = [];
          let thumbNote = '';
          for (const m of ms) {
            const lbl = m.name || m.title || m.kind || 'файл';
            if (isVisual(m, e)) {
              if (m.kind === 'image') {
                const r = await R.image(m, e, lbl);
                if (r) vis.push({ html: chImg(r.a + (r.fix || '')), m });
              } else {
                const r = await R.video(m, e, lbl);
                if (r) { vis.push({ html: r.thumb ? chImg(r.a + (r.fix || '')) : chVideo(r.a, m), m }); if (r.thumb) thumbNote = r.note || pcVideoNote(); }
              }
            } else if (m.kind === 'audio') {
              const r = await R.audio(m, e, lbl);
              if (r) auds.push(`<div class="aud">${m.title ? `<span>${escHtml(m.title)}</span>` : ''}${chPlayer(r.a, chSeed(m), r.d)}</div>`);
            } else if (m.kind === 'video') {
              const r = await R.video(m, e, lbl);  // кружечок у публікації
              if (r) auds.push(r.thumb ? `<div class="aud">${chImg(r.a + (r.fix || ''))}</div>` : `<figure class="vid-c">${chVideo(r.a)}</figure>`);
            } else {
              files.push(chDoc(m, await R.file(m, e, lbl)));
            }
            await R.tick();
          }
          const f0 = vis.length > 1 ? vis[0].m : null;
          const car = f0 && f0.w > 0 && f0.h > 0 ? ` style="--car:${Number(Math.max(0.75, Math.min(1.91, f0.w / f0.h)).toFixed(3))}"` : '';
          // --n і --tl: скільки фото в стрічці та її назва — за ними крапки під фото перемикаються й без скриптів
          const media = vis.length > 1
            ? `<div class="car" style="--n:${vis.length};--tl:--c${++carN}"><div class="ctr"${car}>${vis.map(x => `<div class="cs">${x.html}</div>`).join('')}</div>`
              + (vis.length <= 10 ? `<div class="cdots">${vis.map((_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div>` : `<span class="cnum">1/${vis.length}</span>`)
              + `<button class="cb pv" type="button" aria-label="Попереднє">‹</button><button class="cb nx" type="button" aria-label="Наступне">›</button></div>`
            : vis.length ? `<div class="pone">${vis[0].html}</div>` : '';
          const inside = media
            + (thumbNote ? `<p class="pnote">${escHtml(thumbNote)}</p>` : '')
            + (txt ? `<div class="ptx">${chLinkifyHtml(escHtml(txt))}</div>` : '')
            + auds.join('');
          // документи й посилання — рядками під текстом, на тій самій плашці (2.26.0); самі, без слів, — кожен на своїй
          const papers = files.join('');
          parts.push(inside || !(rows || papers) ? `<article class="post">${inside}${papers ? `<div class="docs in">${papers}</div>` : ''}${rows}</article>`
            : papers ? `<div class="docs${rows ? ' pl' : ''}">${papers}${rows}</div>` : rows);
          continue;
        }
        // замітка: один файл і підпис під ним
        const m = ms[0], lbl = m.name || m.title || m.kind || 'файл';
        if (m.kind === 'image') {
          const r = await R.image(m, e, lbl);
          if (r && !txt && !rows) {
            const ar = (m.w && m.h) ? Math.max(0.35, Math.min(3.2, m.w / m.h)) : 1.5;
            gal.push({ a: r.a, ar, cap: '' });
          } else if (r) {
            flushGal();
            parts.push(`<figure class="zam">${chImg(r.a + (r.fix || ''))}${txt ? `<figcaption>${chLinkifyHtml(escHtml(txt))}</figcaption>` : ''}${rows}</figure>`);
          } else parts.push(rows);
        } else {
          flushGal();
          const cap = txt || m.title || '';
          if (m.kind === 'video') {
            const r = await R.video(m, e, lbl);
            if (r && !r.thumb) parts.push(`<figure class="${isCircleMedia(m, e) ? 'vid-c' : 'vid'}">${chVideo(r.a, isCircleMedia(m, e) ? null : m)}${cap ? `<figcaption>${chLinkifyHtml(escHtml(cap))}</figcaption>` : ''}${rows}</figure>`);
            else parts.push(r ? `<figure class="vid">${chImg(r.a + (r.fix || ''))}<figcaption>${chLinkifyHtml(escHtml((cap ? cap + ' · ' : '') + (r.note || pcVideoNote())))}</figcaption>${rows}</figure>` : rows);
          } else if (m.kind === 'audio') {
            const r = await R.audio(m, e, lbl);
            // окреме голосове — у своїй картці: плеєр, під ним підпис (як підпис під фото)
            if (r) parts.push(`<div class="audio">${m.title && m.title !== txt ? `<span>${escHtml(m.title)}</span>` : ''}${chPlayer(r.a, chSeed(m), r.d)}${txt ? `<p class="acap">${chLinkifyHtml(escHtml(txt))}</p>` : ''}${rows}</div>`);
            else parts.push(rows);
          } else {
            const doc = chDoc(m, await R.file(m, e, lbl));
            parts.push(txt || rows ? `<figure class="docs pl">${doc}${txt ? `<figcaption>${chLinkifyHtml(escHtml(txt))}</figcaption>` : ''}${rows}</figure>` : `<div class="docs">${doc}</div>`);
          }
        }
        await R.tick();
        // у записі з кількома файлами сюди не потрапляємо: це завжди публікація (lookOf)
      }
      flushGal();
      parts.push('</section>');
      toc.push({ id: `d-${ds}`, dt, title: dtitle, count: d.entries.length });
    }

    const rng = chRange(ch);
    // обкладинка одного формату (2.22.0): фото на всю ширину екрана або, коли фото немає, простий фон. Слова ті самі: назва, підзаголовок, дати
    const bg = ` style="--h:${chTitleSize(title)}${cover ? `;--fx:${fx}%;--fy:${fy}%;--z:${fz};${cover.bg}background-position:${fx}% ${fy}%` : ''}"${cover ? cover.a : ''}`;
    const hero = `<header class="hero${cover ? ' img' : ''}"${bg}>${cover ? '<div class="cpic"><i class="cveil"></i></div><i class="cfrost"></i>' : ''}<div class="in"><h1>${escHtml(title)}</h1>${ch.subtitle ? `<p class="sub">${escHtml(ch.subtitle)}</p>` : ''}<p class="meta">${escHtml(rng)}</p></div></header>`;
    const intro = st.intro.trim() ? `<section class="intro">${chLinkifyHtml(escHtml(st.intro.trim()))}</section>` : '';
    let tocHtml = '', tocBtn = '';
    if (toc.length >= 4) {
      let cur = ''; const rows = [];
      for (const t of toc) {
        const ym = `${t.dt.getFullYear()}-${t.dt.getMonth()}`;
        if (multiMonth && ym !== cur) { cur = ym; rows.push(`<h4>${CH_MONTHS_N[t.dt.getMonth()]} ${t.dt.getFullYear()}</h4>`); }
        const lab = t.title ? escHtml(t.title) : CH_WEEKDAYS[t.dt.getDay()];
        rows.push(`<a href="#${t.id}"><em>${t.dt.getDate()}</em><span>${lab}</span><i>${t.count}</i></a>`);
      }
      // зміст відкриває сам браузер (невидимий popover #tocp; панель і затемнення показує оформлення), тож він працює й у файлі глави,
      // де скрипти вимкнено; натискання на день або на затемнення — «поза» popover, і браузер сам його закриває
      tocHtml = `<div id="tocp" popover></div><div id="scrim"></div><aside id="toc"><button class="x" type="button" popovertarget="tocp" popovertargetaction="hide" aria-label="Закрити">✕</button><h4 style="margin-top:6px">Зміст</h4>${rows.join('')}</aside>`;
      tocBtn = '<button id="tocb" type="button" popovertarget="tocp">Зміст</button>';
    }
    const body = `${hero}<nav id="bar"><b>${escHtml(title)}</b><span class="sp"></span>${tocBtn}<div id="prog"></div></nav>${intro}`
      + `<main class="one">${parts.join('')}</main>${CH_END}${tocHtml}`;  // one — один запис уже лежить на одній плашці (chapter-page.js)
    return { body, title, theme: st.theme };
  }

  /* Файли для файлу глави: усе вкладаємо в сам файл (data:…), у межах лімітів MAX_EMBED_* */
  function chFileMedia(ch, onProgress) {
    const st = chNormStyle(ch);
    let totalBytes = 0, doneTasks = 0;
    const skipped = [];
    let totalTasks = ch.coverPath && st.cover !== 'minimal' ? 1 : 0;
    (ch.days || []).forEach(d => (d.entries || []).forEach(e => { totalTasks += (e.media || []).length; }));
    const tick = async (note) => {
      if (onProgress) onProgress(doneTasks, totalTasks, totalBytes, note);
      await new Promise(r => setTimeout(r, 0));
    };

    // e — запис, з якого файл: потрібен для файлів із transit/ (їх уже міг обробити ПК, тоді беремо його копію)
    const loadAndEmbed = async (m, label, allowThumbFallback, e) => {
      let blob = null, usedThumbOnly = false, big = false;  // big: відео є, але не вміщується у файл
      try {
        if (m && m.blob) blob = m.blob;
        else if (m && typeof m === 'string') blob = await cloud.getMedia(m);
        else if (m) {
          if (m.kind === 'image') {
            const p = m.view || m.thumb, own = m.full && bestPic(m) === m.full;  // own — чіткої копії ще немає: у файл іде оригінал, зменшений до 1280 точок (2.18.1)
            if (p && !own) blob = await cloud.getMedia(p);
            else if (own || (m.transit && e)) {
              // фото з телефона, якого ПК ще не обробив, на іншому пристрої (2.5.0): оригінал із Google Drive, у файл — копія до 1280 точок
              const orig = await (own ? cloud.getMedia(m.full, { noCache: true }) : transitMedia(m, e, bestPic, { noCache: true })).catch(() => null);
              blob = orig && orig.size > 400 * 1024 && cloud.shrinkPhoto ? await cloud.shrinkPhoto(orig).catch(() => orig) : orig;
              if (!blob && p) blob = await cloud.getMedia(p).catch(() => null);
              if (!blob && isPoster(m.poster)) {
                totalBytes += Math.round(m.poster.length * 0.75);  // не вдалося завантажити: хоча б маленька копія з запису
                return { dataUrl: m.poster, usedThumbOnly: true, size: 0 };
              }
            }
          } else if (m.kind === 'video') {
            // (2.10.3) розмір дізнаємося ще до завантаження: що однаково не вміститься у файл, не качаємо (раніше довге відео
            // качалося цілим і випадало з файлу навіть без обкладинки). Коли оригінали в Google Drive, повних версій глав
            // комп’ютер не збирає — тоді замість завеликого оригіналу кладемо легку версію, якщо вона вміщується. Те саме там, де програми на ПК немає (2.19.0)
            // Обкладинка замість відео підписана так само, як і раніше (pcVideoNote): «оригінал на ПК» або «завелике для цього файлу»
            const room = Math.max(0, Math.min(MAX_EMBED_SINGLE, MAX_EMBED_TOTAL - totalBytes));
            const vidOf = async p => {
              // більшого за room getMedia не качає; відео не кладемо в пам’ять телефона, щоб воно не витіснило обкладинки
              const b = await cloud.getMedia(p, { maxSize: room, noCache: true }).catch(err => { if (err && err.code === 'toobig') big = true; return null; });
              if (b && b.size > room) { big = true; return null; }  // Google не назвав розміру заздалегідь
              if (!b) return null;
              if (!/^video\//i.test(b.type || '') && !/\.(mp4|mov|webm|m4v|ogv)$/i.test(p)) return null;
              return videoTyped(b, p);  // без типу відео у файлі глави на iPhone не грає
            };
            const vp = m.full || (m.view && /\.(mp4|mov|webm|m4v|ogv)(\?|$)/i.test(m.view) ? m.view : '');
            if (vp) blob = await vidOf(vp);
            if (!blob && m.lite && (pcDrive() || !hasPc())) blob = await vidOf(m.lite);
            else if (!blob && !vp && m.transit && e && !(m.size > MAX_EMBED_SINGLE) && !(totalBytes + (m.size || 0) > MAX_EMBED_TOTAL)) {
              // відео з телефона, яке ПК ще не обробив: оригінал лежить у Google Drive. Завеликі не качаємо — однаково не вмістяться
              blob = videoTyped(await transitMedia(m, e, vidPick, { noCache: true }).catch(() => null), m.name);
            }
            if (blob && blob.size > room) { big = true; blob = null; }  // не вмістилося: у файлі буде обкладинка з підписом
            if (!blob && allowThumbFallback && vidCover(m)) {
              blob = await filmPic(m).catch(() => null);
              if (blob) usedThumbOnly = true;
            }
            if (!blob && allowThumbFallback && isPoster(m.poster)) {
              totalBytes += Math.round(m.poster.length * 0.75);  // обкладинка, яку зробив телефон, уже готова до вкладення
              return { dataUrl: m.poster, usedThumbOnly: true, size: 0 };
            }
          } else if (m.kind === 'audio') {
            blob = await audioBlob(m, e, { noCache: true });  // копія, що грає скрізь (і на iPhone), або сам файл; голосове з телефона — з Google Drive
          }
        }
      } catch (err) {
        skipped.push(`${label} (помилка завантаження)`);
        return null;
      }
      if (!blob) { skipped.push(`${label} (${big ? 'завелике для цього файлу' : 'недоступно на пристрої'})`); return null; }
      if (blob.size > MAX_EMBED_SINGLE) { skipped.push(`${label} (${fmtMb(blob.size)} — більше ліміту ${fmtMb(MAX_EMBED_SINGLE)})`); return null; }
      if (totalBytes + blob.size > MAX_EMBED_TOTAL) { skipped.push(`${label} (перевищено загальний ліміт ${fmtMb(MAX_EMBED_TOTAL)})`); return null; }
      try {
        // файл розділу піде до інших людей: службових даних (місце зйомки, модель телефона) у ньому не має бути, звідки б фото чи відео не взялося (2.13.0)
        if (window.CleanMedia) blob = (await window.CleanMedia.clean(blob)).blob;
        const dataUrl = await blobToDataUrl(blob);
        totalBytes += blob.size;
        return { dataUrl, usedThumbOnly, size: blob.size, blob };
      } catch (err) {
        skipped.push(`${label} (не вдалося закодувати)`);
        return null;
      }
    };

    return {
      skipped, wait: 8000,
      bytes: () => totalBytes,
      tick: async () => { doneTasks++; await tick(); },
      async cover(c) {
        // фото, чіткої копії якого ще немає (з телефона, або архів щойно склав застосунок — lq), береться так само, як фото в розділі
        const raw = c.m && ((!c.m.view && !c.m.thumb) || bestPic(c.m) === c.m.full);
        const r = await loadAndEmbed(raw ? c.m : c.path, 'Обкладинка', false, c.e);
        doneTasks++; await tick();
        return r && r.dataUrl ? { bg: `background-image:url('${r.dataUrl}');`, a: '' } : null;
      },
      async image(m, e, lbl) {
        const r = await loadAndEmbed(m, lbl, false, e);
        return r ? { a: ` src="${r.dataUrl}"`, fix: chFix(m) } : null;
      },
      // відео: обкладинка — з Google Drive або та, що зробив телефон. Якщо саме відео не вмістилося — лише обкладинка (thumb: true)
      async video(m, e, lbl) {
        let posterAttr = '';
        if (vidCover(m)) {
          try {
            const pb = await filmPic(m);
            if (pb && pb.size <= 3 * 1024 * 1024 && totalBytes + pb.size <= MAX_EMBED_TOTAL) {
              const pUrl = await blobToDataUrl(pb); totalBytes += pb.size; posterAttr = ` poster="${pUrl}"`;
            }
          } catch (_) {}
        }
        const r = await loadAndEmbed(m, lbl, true, e);
        if (!r) return null;
        if (r.usedThumbOnly) return { a: ` src="${r.dataUrl}"`, fix: chFix(m), thumb: true };
        // обкладинка від телефона (перевірена isPoster: без лапок, тож в атрибут кладемо як є)
        if (!posterAttr && isPoster(m.poster)) { posterAttr = ` poster="${m.poster}"`; totalBytes += Math.round(m.poster.length * 0.75); }
        return { a: `${posterAttr} src="${r.dataUrl}"`, thumb: false };
      },
      async audio(m, e, lbl) {
        const r = await loadAndEmbed(m, lbl, false, e);
        return r ? { a: ` src="${r.dataUrl}"`, d: await chAudioDur(r.blob) } : null;
      },
      // документ PDF (2.23.0): обкладинка й сам документ — його чиста копія, без імен, дат і приміток (pdf-clean.js). Не вміщується у файл
      // чи захищений паролем — лишаються обкладинка й назва
      async file(m, e, lbl) {
        if (!isPdf(m)) return null;
        const c = await docs.cover(m, e).catch(() => ({})), out = { tag: 'div', a: '', pic: '', w: c.w, h: c.h, pages: c.pages, note: '' }, no = (why, note) => { skipped.push(`${lbl} (${why})`); out.note = note || why; return out; };
        if (c.blob) { const u = c.w > c.h ? await blobToDataUrl(c.blob) : await window.CSDocs.small(c.blob).catch(() => ''); if (isPoster(u)) { out.pic = ` src="${u}"`; totalBytes += Math.round(u.length * 0.75); } }
        const room = () => Math.max(0, Math.min(MAX_EMBED_SINGLE, MAX_EMBED_TOTAL - totalBytes));
        let r = null;
        try { const src = await docs.file(m, e); if (src.size > room()) return no('завеликий для цього файлу'); r = await window.PdfClean.make(await src.all()); }
        catch (x) { return x && x.code === 'password' ? no('захищений паролем') : no('недоступно на пристрої', 'файл недоступний'); }
        if (r.blob.size > room()) return no('завеликий для цього файлу');
        totalBytes += r.blob.size; out.tag = 'a'; out.a = ` href="${(await blobToDataUrl(r.blob)).replace(/^data:[^;,]*/, 'data:application/pdf')}" download="${escHtml(window.CSDocs.nameOf(m).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'document')}.pdf"`;
        return out;
      }
    };
  }

  // уся сторінка глави: той самий каркас, що й у chapters.py на ПК
  // перший скрипт лише позначає, що скрипти працюють (клас js): де вони вимкнено, сторінка показує те, що працює без них
  const chPageHtml = (css, js, theme, title, body) => `<!doctype html><html lang="uk" data-theme="${escHtml(theme)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n`
    + `<title>${escHtml(title)}</title><script>document.documentElement.classList.add('js')<\/script><style>\n${css}</style></head><body>${body}<script>\n${js}chapterInit()<\/script></body></html>`;

  async function buildStandaloneHtml(ch, onProgress) {
    const [css, js] = await chPageAssets();
    ch = await chWhole(ch);
    const R = chFileMedia(ch, onProgress);
    const { body, title, theme } = await chapterBodyHtml(ch, R);
    return { html: chPageHtml(css, js, theme, title, body), skipped: R.skipped, totalBytes: R.bytes() };
  }

  async function shareChapter(ch) {
    const prog = createExportProgress();
    try {
      const { html, skipped, totalBytes } = await buildStandaloneHtml(ch, (done, total, bytes, note) => prog.update(done, total, bytes, note));
      prog.update(1, 1, totalBytes, 'Формую файл…');
      const filename = (ch.title || 'chapter').replace(/[^a-zA-Zа-яА-ЯіїєґІЇЄҐ0-9_-]+/g, '_') + '.html';
      const file = new File([html], filename, { type: 'text/html' });
      prog.close();

      if (skipped.length) {
        alert(`Розділ експортовано (${fmtMb(file.size)}), але деякі файли пропущено:\n• ` + skipped.slice(0, 8).join('\n• ') + (skipped.length > 8 ? `\n…та ще ${skipped.length - 8}` : ''));
      }
      if (!big() && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ title: ch.title, files: [file] }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      const u = URL.createObjectURL(file);
      const link = h('a', { href: u, download: filename });
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(u), 2000);
    } catch (e) {
      prog.close();
      alert('Не вдалося експортувати розділ: ' + (e && e.message ? e.message : 'невідома помилка'));
    }
  }

  const CH_THEMES = {
    auto:  { label: 'Авто',   desc: 'Системна',  cls: 'ch-theme-dark' },
    dark:  { label: 'Темна',  desc: 'Обсидіан',  cls: 'ch-theme-dark' },
    light: { label: 'Світла', desc: 'Чиста',     cls: 'ch-theme-light' }
  };
  const chThemeClass = t => {
    if (t === 'light') return 'ch-theme-light';
    if (t === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) return 'ch-theme-light';
    return 'ch-theme-dark';
  };
  const fmtChPeriod = (s, e) => {
    if (!s && !e) return '';
    return s === e ? chFDate(s) : `${chFDate(s)} — ${chFDate(e)}`;
  };
  const entryKey = (dayDate, e, idx) => e.id ? `${dayDate}:${e.id}` : `${dayDate}:#${idx}`;
  const mediaKey = (ek, m, mi) => `${ek}:m${m.id || `${mi}:${m.view || m.thumb || m.path || mi}`}`;  // за номером файлу: його копії в Google Drive ще можуть з’явитися

  /* Перегляд глави в застосунку (2.7.0): та сама сторінка, що й файл глави, у вікні chapter-view.html.
     Фото, відео й голосові лише позначаємо (data-mk), а вантажимо з Google Drive, коли до них догортали.
     Відео — коли його вмикають: легка версія важить десятки МБ, а в главі їх може бути багато */
  // opt.lazy (2.17.0) — маленькі копії від телефона теж лише позначаємо: на комп’ютері сторінку розділу складаємо знову після кожної зміни
  function chViewMedia(opt) {
    const items = [], lazy = !!(opt && opt.lazy);
    const reg = (k, m, e) => ` data-mk="${items.push({ k, m, e }) - 1}"`;
    const fix = chFix;  // у галереї розмір задає сама галерея
    return {
      items,
      tick() {},
      cover: c => ({ bg: '', a: reg('cover', c, null) }),
      image(m, e) {
        if (m.blob || bestPic(m)) return { a: reg('img', m, e), fix: fix(m) };
        if (isPoster(m.poster)) return { a: lazy ? reg('pos', m, e) : ` src="${m.poster}"`, fix: fix(m) };  // фото, якого ПК ще не обробив: маленька копія від телефона
        if (m.transit) return { a: reg('img', m, e), fix: fix(m) };
        return null;
      },
      video(m, e) {
        const pv = vidCover(m);
        // розмір кадру (--r) додає сама розмітка відео (chVideo) — із запису, тож місце під відео одразу як у файлі глави
        if (m.blob || m.full || m.lite || isVidPath(m.view) || m.transit || nearOf(m)) return { a: reg('vid', m, e) + (!pv && !lazy && isPoster(m.poster) ? ` poster="${m.poster}"` : '') };
        // самого відео в Google Drive немає (оригінал довгого відео — лише на ПК) або легка копія ще робиться: показуємо обкладинку
        const note = beingMade(e) ? 'Відео ще готується' : 'Відео (оригінал на ПК)';
        if (pv) return { a: reg('vthumb', m, e), fix: fix(m), thumb: true, note };
        if (isPoster(m.poster)) return { a: lazy ? reg('pos', m, e) : ` src="${m.poster}"`, fix: fix(m), thumb: true, note };
        return null;
      },
      audio: (m, e) => (m.blob || m.voice || m.full || m.view || m.transit) ? { a: reg('aud', m, e) } : null,
      // документ PDF (2.23.0): дотик відкриває його над розділом (docs.chapter); обкладинка — k 'dcov'
      async file(m, e) {
        if (!isPdf(m)) return null; const ok = docs.can(m), bare = await docs.bare(m);
        return { tag: ok ? 'button' : 'div', a: ok ? ` data-doc="${items.push({ k: 'doc', m, e }) - 1}"` : '', pic: bare ? '' : reg('dcov', m, e), note: ok ? '' : docs.away() };
      }
    };
  }

  // вантажить файли для сторінки глави: що видно (і трохи нижче) — одразу, відео — коли його вмикають.
  // urls (2.17.0) — адреси вже завантаженого: у майстрі на комп’ютері та сама сторінка складається багато разів, і фото не мають блимати
  function chViewLoader(win, doc, items, urls) {
    const jobs = new Map(), queue = [];
    let active = 0;
    const pump = () => {
      while (active < 4 && queue.length) {
        const [fn, res, rej] = queue.shift(); active++;
        fn().then(res, rej).finally(() => { active--; pump(); });
      }
    };
    const later = (fn, urgent) => new Promise((res, rej) => { queue[urgent ? 'unshift' : 'push']([fn, res, rej]); pump(); });
    // poster — обкладинка відео, src — сам файл, bg — обкладинка глави
    const roleOf = (it, want) => it.k === 'cover' ? 'bg' : it.k === 'vid' && want !== 'full' && (!it.m.blob || ownCover(it.m)) ? 'poster' : 'src';
    async function blobOf(it, role) {
      const { k, m, e } = it;
      if (role === 'bg') return coverBlob(m);
      if (role === 'poster' || k === 'vthumb') return filmPic(m);
      if (k === 'pos') return posterBlob(m.poster);
      if (k === 'dcov') { const c = await docs.cover(m, e); if (!c.blob) throw Object.assign(new Error('none'), { bare: true }); it.c = c; return c.blob; }
      if (m.blob) return m.blob;
      if (k === 'img') {
        const p = m.view || m.thumb;
        // чіткої копії ще немає: показуємо оригінал, а застосунок тим часом робить із нього копію (sharpen у googleDriveProvider.js)
        if (m.full && bestPic(m) === m.full) { try { return await cloud.getMedia(m.full, { noCache: true }); } catch (err) { if (!p) throw err; } }
        if (p) return cloud.getMedia(p);
        if (m.transit) return transitMedia(m, e, bestPic, { noCache: true });
      } else if (k === 'vid') {
        if (isCircleMedia(m, e) && m.name && window.CSCircleCache) {
          const c = await window.CSCircleCache.get(m.name).catch(() => null);
          if (c) return c;
        }
        const here = nearOf(m); if (here) return videoTyped(here, m.name);
        const p = m.lite || m.full || (isVidPath(m.view) ? m.view : '');  // довге відео — легкою версією (2.10.3), як і за посиланням
        let b = p ? await cloud.getMedia(p, { noCache: true }) : m.transit ? await transitMedia(m, e, vidPick, { noCache: true }) : null;
        if (b && !/^video\//i.test(b.type || '')) b = new Blob([b], { type: /\.mov(\?|$)/i.test(p || m.name || '') ? 'video/quicktime' : 'video/mp4' });
        if (b) return b;
      } else if (k === 'aud') {
        const b = await audioBlob(m, e, { noCache: true });
        if (b) return b;
      }
      throw new Error('none');
    }
    // обкладинка: маленька копія з картки вже стоїть (el._first, 2.20.0), велика лягає поверх неї й не блимає
    const put = (el, role, u) => { if (role === 'bg') el.style.backgroundImage = `url('${u}')` + (el._first ? `,url('${el._first}')` : ''); else el.setAttribute(role === 'poster' ? 'poster' : 'src', u); };
    // обкладинка документа стала на місце: тепер відомо, яка вона й скільки в ньому сторінок
    const fitDoc = (el, c) => {
      const p = c && el.closest('.pdf'), t = p && p.querySelector('small'); if (!p) return;
      if (c.w > 0 && c.h > 0) { p.classList.toggle('flat', c.w > c.h); p.classList.toggle('tall', c.w <= c.h); el.parentNode.style.aspectRatio = '1/' + chShape(c.w, c.h); }
      if (c.pages && !/\d/.test(t.textContent)) t.textContent = t.textContent.replace('PDF', 'PDF · ' + window.CSDocs.pagesOf(c.pages));
    };
    const nameOf = (it, role) => { const n = it.k === 'cover' ? it.m.path : it.m.id; return urls && n ? role + ':' + n + (role === 'poster' || it.k === 'vthumb' ? ownCover(it.m) : '') : ''; };
    const old = (el, it, role) => { const x = urls && urls.get(nameOf(it, role)); if (!x) return false; const ap = x.d && el.closest('.ap'); if (ap && !ap.dataset.d) ap.dataset.d = x.d; put(el, role, x.u); fitDoc(el, x.c); return true; };
    function load(el, want) {
      const i = Number(el.dataset.mk), it = items[i];
      if (!it) return Promise.reject(new Error('none'));
      const role = roleOf(it, want);
      if (role === 'src' && el.getAttribute('src')) return Promise.resolve();
      if (old(el, it, role)) return Promise.resolve();
      const key = i + ':' + role;
      if (!jobs.has(key)) {
        const get = () => later(() => blobOf(it, role), want === 'full');
        // (2.13.2) відео щойно забрав комп’ютер, легкої копії ще немає: коло на кадрі крутиться, доки вона не з’явиться. Між спробами черга вільна для фото
        const hid = hides; let waited = false;
        const p = (role === 'src' && it.k === 'vid' ? untilReady(get, beingMade(it.e || {}), () => el.isConnected && !!doc.defaultView, () => { waited = true; }) : get()).then(b => {
          if (!el.isConnected) return;
          const u = win.URL.createObjectURL(b), x = { u }, n = nameOf(it, role);  // адреса живе, поки відкрита сторінка глави
          put(el, role, u); if (it.c) fitDoc(el, x.c = it.c); if (n) urls.set(n, x);
          // голосове: довжину беремо з самого файлу, щоб її було видно ще до того, як його ввімкнули
          const ap = it.k === 'aud' && el.closest('.ap');
          if (ap && !ap.dataset.d) chAudioDur(b).then(d => { if (d && !ap.dataset.d) { x.d = ap.dataset.d = String(d); el.dispatchEvent(new win.Event('durationchange')); } });
          if (waited && (hides !== hid || unseen(el))) throw new Error('later');  // поки чекали, сторінку прогорнули: саме не вмикається, ▶ запустить його одразу
        });
        p.catch(x => {
          jobs.delete(key);
          if (x && x.bare) { const c = el.closest('.pdf'); if (c) { c.classList.remove('tall', 'flat'); c.classList.add('bare'); el.parentNode.removeAttribute('style'); el.remove(); } return; }  // обкладинки в документа не буде
          if (role === 'bg' && !el._first) { const h_ = el.style.getPropertyValue('--h'); el.className = 'hero'; el.removeAttribute('style'); if (h_) el.style.setProperty('--h', h_); }  // обкладинка не завантажилась: як розділ без фото
        });
        jobs.set(key, p);
      }
      return jobs.get(key);
    }
    win.chapterNeed = el => load(el, el.tagName === 'VIDEO' ? 'full' : 'show');
    // стрічка з кількох фото вантажиться вся разом; у голосового <audio> прихований, тож стежимо за самим плеєром
    const show = el => {
      if (el.matches('.car, .ap')) el.querySelectorAll('[data-mk]').forEach(x => load(x, 'show').catch(() => {}));
      else load(el, 'show').catch(() => {});
    };
    const targets = [...new Set([...doc.querySelectorAll('[data-mk]')].map(el => el.closest('.car, .ap') || el))];
    if (urls) doc.querySelectorAll('[data-mk]').forEach(el => { const it = items[Number(el.dataset.mk)]; if (it) old(el, it, roleOf(it, 'show')); });
    const cov = doc.querySelector('header.hero[data-mk]');
    if (cov) load(cov, 'show').catch(() => {});
    let io = null;
    const cb = es => es.forEach(en => { if (en.isIntersecting) { io.unobserve(en.target); show(en.target); } });
    try { io = new win.IntersectionObserver(cb, { root: doc, rootMargin: '1200px 0px' }); }
    catch (_) { try { io = new win.IntersectionObserver(cb, { rootMargin: '1200px 0px' }); } catch (x) { io = null; } }
    targets.forEach(el => { if (el === cov) return; if (io) io.observe(el); else show(el); });
  }

  /* ---------- Посилання на розділ (2.10.0) ----------
     Головний спосіб поділитися розділом. Посилання відкриває в браузері ту саму сторінку розділу, що й тут (c.html),
     без входу в Google і без застосунку. Сторінку телефон складає так само, як для перегляду тут, лише файли позначає номерами (data-g);
     знаходить у Google Drive їхні копії й відкриває до них і до самої сторінки доступ «усім, у кого є посилання».
     Копії ті самі, що для перегляду тут: фото — превʼю, відео — легка версія (якщо є), голосове — копія, що грає скрізь.
     Коли розділ змінили чи комп’ютер обробив файли з телефона, посилання оновлюється само (адреса та сама).
     «Закрити доступ» видаляє сторінку розділу й закриває доступ до її файлів (крім тих, що потрібні іншим відкритим розділам) */
  // linkBase (config.js) — адреса помічника посилань (functions/ на Cloudflare Pages): сторінку розділу віддає лише він. Порожня —
  // посилань немає, «Поділитися» дає файл розділу
  const linkBase = () => String((window.CHAPTERS_CONFIG || {}).linkBase || '').trim();
  // Адреса розділу — /r/<код> (2.14.0). Номера файлу Google Drive в ній немає навмисно: за номером Google називає кожному власника
  // файлу. l — запис посилання; поки коду в нього немає (створене до 2.14.0), адреси не даємо: код додасть publishLink.
  // l.card.n — котра це картинка превʼю: месенджери довго пам’ятають превʼю кожної адреси, тому після зміни назви чи обкладинки
  // даємо адресу з «?2» — розділ за нею той самий, а посилання, надіслані раніше, працюють далі
  const linkUrl = l => l && l.code ? linkBase() + 'r/' + l.code + (l.card && l.card.n > 1 ? '?' + l.card.n : '') : '';
  // код розділу за номером його сторінки в Google Drive. Робить його помічник (functions/seal), і розкрити код може лише він
  async function linkCode(id) {
    let c = '';
    for (let n = 0; n < 3 && !c; n++) {
      if (n) await new Promise(r => setTimeout(r, 1200 * n));
      try { const r = await fetch(linkBase() + 'seal/' + encodeURIComponent(id), { cache: 'no-store', credentials: 'omit' }); if (r.ok) c = String((await r.json()).code || ''); } catch (_) {}
    }
    if (/^[cC][A-Za-z0-9_-]{24,280}$/.test(c)) return c;
    throw new Error(navigator.onLine === false ? 'Немає зв’язку з інтернетом. Спробуй, коли з’явиться зв’язок.' : 'Сторінка для посилань зараз не відповідає. Спробуй трохи пізніше.');
  }
  const LINK_NO_VIDEO = 'Відео поки недоступне за посиланням';
  const toastMsg = t => { if (typeof window.toast === 'function') window.toast(t); };
  async function chPool(items, n, fn) {
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
  }
  // як chViewMedia, лише замість завантаження — номер файлу на сторінці (data-g); самі файли сторінка за посиланням бере з Google Drive
  // got — чисті копії документів для цього посилання (linkDocs)
  function chLinkMedia(got) {
    const items = [];
    const reg = (k, m) => ` data-g="${items.push({ k, m }) - 1}"`, fix = chFix;
    return {
      items, wait: 8000,
      tick() {},
      cover: c => ({ bg: '', a: reg('bg', c) }),
      image(m) {
        if (bestPic(m) || m.transit) return { a: reg('img', m), fix: fix(m) };
        if (isPoster(m.poster)) return { a: ` src="${m.poster}"`, fix: fix(m) };
        return null;
      },
      video(m) {
        const pv = vidCover(m);
        if (m.full || m.lite || isVidPath(m.view) || m.transit) return { a: reg('vid', m) + (!pv && isPoster(m.poster) ? ` poster="${m.poster}"` : '') };
        if (pv) return { a: reg('vthumb', m), fix: fix(m), thumb: true, note: LINK_NO_VIDEO };
        if (isPoster(m.poster)) return { a: ` src="${m.poster}"`, fix: fix(m), thumb: true, note: LINK_NO_VIDEO };
        return null;
      },
      audio: m => (m.voice || m.full || m.view || m.transit) ? { a: reg('aud', m) } : null,
      file(m) {
        if (!isPdf(m)) return null; const d = got.ids.get(m.id), c = got.pics.get(m.id) || {}, u = isPoster(m.poster) ? m.poster : c.u;
        return { tag: d ? 'button' : 'div', a: d ? ` data-doc="${items.push({ k: 'doc', d }) - 1}"` : '', pic: vidCover(m) ? reg('vthumb', m) : isPoster(u) ? ` src="${u}"` : '', w: c.w, h: c.h, pages: c.pages, note: d ? '' : got.no[m.id] === 'password' ? 'захищений паролем' : got.no[m.id] ? 'недоступний за посиланням' : 'з’явиться згодом' };
      }
    };
  }
  /* Документи PDF за посиланням (2.23.0). Читач отримує не сам файл, а його чисту копію: без імен, дат, приміток і прихованих шарів (pdf-clean.js).
     Копію робимо один раз; вона лежить поруч зі сторінками розділів, і всі посилання з цим документом мають ту саму. Не вийшло — читач бачить картку
     з назвою, а чому саме, пам’ятає nodoc у записі посилання: файл із паролем, пошкоджений чи завеликий удруге не пробуємо, хіба що навчилися робити
     копії краще (DOC_V). Файл, якого в Google Drive поки немає (його туди кладе комп’ютер або надсилає телефон), — у дорозі (way, 2.23.2):
     посилання доповниться саме (lookLate). Завеликого для Google Drive (DOC_CLOUD, як PDF_MAX у cloudsync.py) комп’ютер туди не покладе */
  const DOC_V = 2, DOC_CLOUD = 5e7, docsBusy = new Set();  // docsBusy — розділи, для посилань яких саме готуємо копії: про це каже вікно «Поділитися»
  /* Копія дуже важкого файлу може не вміститися в пам’ять телефона: тоді сторінка перезапускається посеред роботи. Щоб це не повторювалося щоразу,
     рахуємо спроби, які так урвалися: після двох тиждень не беремося за цей документ на цьому пристрої. Застосунок закрила людина — не рахуємо */
  const DOC_TRY = 'cs_doc_try';
  function tired(id, add) {
    let v = {}; try { v = JSON.parse(localStorage.getItem(DOC_TRY) || '{}') || {}; } catch (_) {}
    const n = v[id] && Date.now() - v[id][1] < 6048e5 ? v[id][0] : 0; if (add === undefined) return n > 1;
    if (add && n + add > 0) v[id] = [n + add, Date.now()]; else delete v[id];
    try { localStorage.setItem(DOC_TRY, JSON.stringify(v)); } catch (_) {}
  }
  async function cleanDoc(id, get) {
    let on = !document.hidden; const away = () => { if (on && document.hidden) { on = false; tired(id, -1); } };
    if (on) tired(id, 1); document.addEventListener('visibilitychange', away);
    try { return await window.PdfClean.make(await get()); } finally { document.removeEventListener('visibilitychange', away); if (on) tired(id, 0); }
  }
  async function linkDocs(ch, cur, say) {
    const got = { ids: new Map(), pics: new Map(), no: {}, way: new Set() }, list = new Map(), was = {}, old = (cur && cur.docv === DOC_V && cur.nodoc) || {};
    (ch.days || []).forEach(d => (d.entries || []).forEach(e => (e.media || []).forEach(m => { if (m.id && isPdf(m)) list.set(m.id, { m, e: { id: e.id, date: e.date || d.date } }); })));
    if (!list.size) return got;
    for (const [id, { m }] of list) if (/^(password|bad|many)$/.test(old[id]) || (old[id] === 'big' && m.size > window.PdfClean.MAX)) was[id] = old[id];  // завеликий для телефона комп’ютер подужає
    const found = await cloud.linkFiles([...list.keys()].map(cloud.docPath)), todo = [...list.keys()].filter(id => !found.get(cloud.docPath(id)) && !was[id] && docs.can(list.get(id).m));
    for (const [id, { m, e }] of list) {
      // обкладинки в Google Drive немає (архів веде комп’ютер): маленька картинка йде в саму сторінку
      if (!vidCover(m) && !isPoster(m.poster)) { const c = await docs.cover(m, e).catch(() => null); if (c && c.blob) got.pics.set(id, { u: await window.CSDocs.small(c.blob).catch(() => ''), w: c.w, h: c.h, pages: c.pages }); }
      const f = found.get(cloud.docPath(id)); if (f) { got.ids.set(id, { id: f.id, n: Number(f.size) || 0 }); continue; }
      if (!docs.can(m)) { if (!hasPc()) got.no[id] = 'gone'; else if (m.size > DOC_CLOUD) got.no[id] = 'big'; else got.way.add(id); continue; }
      if (was[id] || tired(id)) { got.no[id] = was[id] || 'big'; continue; }
      const n = todo.indexOf(id); say(`Готую документи: ${n} з ${todo.length}`, n, todo.length);
      if (!docsBusy.has(ch.id)) { docsBusy.add(ch.id); linkFans.forEach(f => f(ch.id)); }
      try { const r = await cleanDoc(id, async () => (await docs.file(m, e)).all()); got.ids.set(id, { id: await cloud.putLinkDoc(id, r.blob), n: r.blob.size }); }
      catch (x) {
        if (x && /^(offline|auth|full|rate)$/.test(x.code)) throw x;
        if (x && /^(password|bad|big|many|slow|gone)$/.test(x.code)) got.no[id] = x.code; else got.way.add(id);
      }
    }
    return got;
  }
  // які файли з Google Drive потрібні сторінці: src — сам файл, poster — обкладинка відео. Відео — спершу легка версія
  const linkPaths = ({ k, m }) => {
    if (k === 'doc') return {};  // його копія вже відома (linkDocs)
    if (k === 'bg') return { src: m.m ? bestPic(m.m) || m.m.transit || m.m.sent || m.path : m.path };
    if (k === 'img') return { src: bestPic(m) || m.transit };
    if (k === 'vthumb') return { src: vidCover(m), src2: vidFrame(m) };
    if (k === 'vid') return { src: m.lite || m.full || (isVidPath(m.view) ? m.view : '') || m.transit, poster: vidCover(m), poster2: vidFrame(m) };  // своєї обкладинки ще немає в Google Drive — поки кадр
    return { src: m.voice || m.full || m.view || m.transit };
  };
  const vidType = name => extOf(name) === 'mov' ? 'video/quicktime' : extOf(name) === 'webm' ? 'video/webm' : 'video/mp4';
  // свіжі шляхи копій із записів дня: файли з телефона, які вже обробив комп’ютер, копії голосових, легкі версії відео
  // (2.10.4) transit, sent — файл уже в Google Drive, хоч розділ створили, поки телефон його ще надсилав; копії в телефоні й обкладинки відео:
  // у розділі, який прийшов з іншого телефона, їх немає — у списку розділів картинок не зберігаємо, вони є в самих записах
  const CLOUD_KEYS = ['thumb', 'view', 'full', 'lite', 'voice', 'transit', 'sent', 'w', 'h', 'pages'];
  const freshen = (m, from) => { CLOUD_KEYS.forEach(k => { if (from[k]) m[k] = from[k]; }); if (from.lq) m.lq = 1; else delete m.lq; };  // з’явилася чітка копія — позначка lq зникає (2.18.1)
  // onlyBare — перечитуємо лише дні, де чогось бракує, і дні з файлами, які могли вже переїхати на своє місце (chSent). Де архів збирає
  // застосунок, день спершу беремо з пам’яті телефона, а з Google Drive — лише коли там цього немає (2.18.1): розділ відкривається одразу
  async function chFresh(ch, onlyBare) {
    const days = (ch.days || []).map(d => ({ date: d.date, entries: (d.entries || []).map(e => Object.assign({}, e, { media: (e.media || []).map(m => Object.assign({}, m)) })) }));
    await chPool(days, 4, async d => {
      if (!d.entries.some(e => e.id && (onlyBare ? e.media.some(m => chBare(m) || chSent(m)) : e.media.length))) return;
      for (const how of !onlyBare ? [{}] : hasPc() ? [{ force: true }] : [{ ttl: 86400000 }, { force: true }]) {
        let fresh = null, more = false; try { fresh = await cloud.getDay(d.date, how); } catch (_) { return; }
        const byId = new Map(((fresh && fresh.entries) || []).map(e => [e.id, e]));
        for (const e of d.entries) {
          const fe = e.id && byId.get(e.id);
          if (!fe) {  // (2.18.0) запис перенесли чи видалили, коли розділ уже був: його файли лишилися в Drive, шукаємо, де саме
            if (e.id && fresh) for (const m of e.media) if (m.id && (chBare(m) || (m.transit && !m.full))) {
              if (how.ttl) { more = true; continue; } if (fresh.error) continue;
              const pm = await cloud.processedMedia(d.date, e.id, m.id).catch(() => null); if (pm) freshen(m, pm);
            }
            continue;
          }
          for (const m of e.media) {
            const fm = (fe.media || []).find(x => x && x.id && x.id === m.id);
            if (!fm) continue;
            freshen(m, fm);
            if (!m.transit && m.sent) m.transit = m.sent;
            if (!m.blob && fm.blob) m.blob = fm.blob;
            if ((m.kind === 'video' || isPdf(m)) && !isPoster(m.poster) && isPoster(fm.poster)) m.poster = fm.poster;
          }
          if (e.media.some(chBare)) more = true;
        }
        if (!more) break;
      }
    });
    // (2.23.0) запису цієї миті ніде не видно: новий телефон ще не прочитав чергу. Файл шукатимемо там, куди його надіслали,
    // інакше посилання тихо лишилося б без цих фото
    for (const d of days) for (const e of d.entries) for (const m of e.media) if (m.sent && !m.transit && !m.full) m.transit = m.sent;
    return Object.assign({}, ch, { days });
  }
  // розділ для перегляду й для файлу (2.10.4): якщо в ньому бракує файлів чи обкладинок відео, беремо їх із записів; усе на місці — записів не перечитуємо
  // (2.13.2) бракує й тоді, коли розділ створили, поки телефон ще надсилав файл або комп’ютер ще робив легку копію відео
  const chBare = m => {
    if (!m.id || m.blob) return false;
    if (m.kind === 'video') return !(vidPick(m) || m.transit) || !(m.view || m.thumb || isPoster(m.poster));
    if (isDoc(m)) return isPdf(m) && !m.full && !m.transit;
    return !m.view && !m.thumb && !m.transit && (m.kind !== 'audio' || (!m.voice && !m.full));
  };
  // архів збирає застосунок (2.18.1): розділ пам’ятає файл у transit/, а запис тим часом міг стати на свій день — читаємо один день замість
  // окремого пошуку кожного файлу. Або чіткої копії ще не було, а тепер вона могла з’явитися
  const chSent = m => !!(m.id && !m.blob && !hasPc() && ((m.transit && !m.full) || m.lq));
  const chWhole = async ch => (ch.days || []).some(d => (d.entries || []).some(e => (e.media || []).some(m => chBare(m) || chSent(m)))) ? chFresh(ch, true) : ch;
  const linkSig = s => { let x = 0x811c9dc5; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; } return x.toString(36) + '.' + s.length.toString(36); };
  // файли, потрібні іншим посиланням — іншим розділам телефона й посиланням із програми на ПК (2.10.1): їх не закриваємо
  const linkOthers = async (links, chId) => {
    const keep = new Set(Object.keys(links).filter(k => k !== chId).flatMap(k => (links[k] && links[k].files) || []));
    (await cloud.pcLinkFiles()).forEach(id => keep.add(id));
    return keep;
  };
  /* Картинка превʼю розділу (2.11.0): її разом із назвою й датами месенджери показують під посиланням. Малює її телефон
     (preview-card.js) з того самого, що видно на обкладинці розділу, і кладе в Google Drive поруч зі сторінкою */
  const withCard = () => !!(window.ChapterCard && linkBase());
  const chCard = ch => {
    const st = chNormStyle(ch), [fx, fy, fz] = chFocus(ch.coverFocus), cov = st.cover !== 'minimal' ? coverOf(ch) : null;
    const c = { title: ch.title || 'Розділ', dates: ChapterCard.dates(chRange(ch)), theme: st.theme, fx, fy, fz, cover: cov ? cov.path : '' };
    c.v = ChapterCard.mark(c); c.cov = cov;
    return c;
  };
  // фото обкладинки зараз не дістати (немає зв’язку, інший телефон його ще не надіслав) — малюємо з маленької копії чи без фото.
  // У такої картинки мітка з «x» у кінці: коли посилання оновлюватиметься, спробуємо ще раз
  async function drawCard(c) {
    const how = {}; let src = null, low = false, blob;
    if (c.cov) { try { src = await coverBlob(c.cov, false, how); low = !!how.small; } catch (_) { low = true; } }
    try { blob = await ChapterCard.draw(c, src); }
    catch (e) { if (!src) throw e; low = true; blob = await ChapterCard.draw(c, null); }
    return { blob, v: c.v + (low ? 'x' : '') };
  }
  // останню картинку пам’ятаємо: у вікні «Поділитися» її видно ще до створення посилання, і вдруге малювати не треба
  let cardLast = { key: '', p: null };
  function cardOf(chId, c) {
    const key = chId + ':' + c.v;
    if (cardLast.key !== key) {
      const p = drawCard(c), drop = () => { if (cardLast.p === p) cardLast = { key: '', p: null }; };
      cardLast = { key, p };
      p.then(r => { if (r.v !== c.v) drop(); }, drop);
    }
    return cardLast.p;
  }
  // покласти нову картинку превʼю. was — картинка, що вже є: { id, v, n }. Не вийшло — посилання працює й без нової картинки:
  // лишаємо попередню, а якщо її не було — запис без картинки (тоді месенджери покажуть назву й дати словами).
  // had — посилання вже є. Якщо картинки в нього не було (створене до 2.11.0 чи Google тоді її не прийняв), його могли надіслати
  // без неї, а Telegram довго пам’ятає побачене за адресою вперше: тож уже перша картинка міняє кінець адреси на «?2» (2.11.1)
  async function putCard(ch, c, was, had) {
    const n = was ? was.n || 1 : had ? 1 : 0;
    try {
      const r = await cardOf(ch.id, c);
      if (was && was.id && was.v === r.v) return was;
      const id = await cloud.putCard(ch.id, r.v, r.blob);
      if (!(await cloud.linkAccess([id], true)).length) return { id, v: r.v, n: n + 1 };
      await cloud.dropLink(id);
    } catch (e) { if (e && (e.code === 'offline' || e.code === 'auth')) throw e; }
    return was || { id: '', v: c.v + '0', n: n || 1 };
  }
  // закрити файли, які посиланню вже не потрібні. Чисті копії документів (own) зроблено лише для посилань, тож їх видаляємо зовсім. Повертає ті, з якими не вийшло
  async function letGo(ids, own) {
    const mine = new Set(own || []), bad = [];
    for (const id of ids.filter(x => mine.has(x))) { try { await cloud.dropLink(id); } catch (e) { if (e && (e.code === 'offline' || e.code === 'auth')) throw e; bad.push(id); } }
    return bad.concat(await cloud.linkAccess(ids.filter(x => !mine.has(x)), false));
  }
  // документи, які за посиланням не відкриються: скільки їх і чому. why — по одному слову на документ (nodoc)
  function noDocs(why) {
    const one = why.length === 1, k = why.every(x => x === why[0]) ? why[0] : '', T = { password: ['він захищений паролем', 'вони захищені паролем'], big: ['він завеликий', 'вони завеликі'], many: ['у ньому забагато сторінок', 'у них забагато сторінок'], bad: ['файл пошкоджений', 'файли пошкоджені'] };
    const t = T[k] ? T[k][one ? 0 : 1] : one ? 'файл не вдалося прочитати' : 'вони захищені паролем, пошкоджені або завеликі';
    return `${one ? 'Один документ PDF' : window.CSDocs.count(why.length) + ' PDF'} за посиланням не ${one ? 'відкриється' : 'відкриються'}: ${t}. Читач побачить лише картку з назвою.`;
  }
  // файли, яких у Google Drive ще немає: посилання вже працює, а вони з’являться в ньому самі
  const lateText = n => `${n} ${chPlural(n, ['файл', 'файли', 'файлів'])} ще не в Google Drive: ${n === 1 ? 'його' : 'їх'} надсилає телефон або обробляє комп’ютер. Посилання доповниться саме, коли ${n === 1 ? 'він' : 'вони'} там ${n === 1 ? 'буде' : 'будуть'}: не закривай застосунок або відкрий його трохи згодом. Адреса не зміниться.`;
  // посилання змінюються по одному: так список відкритих файлів не плутається
  let linkQ = Promise.resolve();
  const linkSerial = fn => { const r = linkQ.then(fn); linkQ = r.catch(() => {}); return r; };
  // створити або оновити посилання. opt.onlyIfOpen — лише якщо посилання вже є (тихе оновлення); opt.onProgress(текст, зроблено, усього)
  function publishLink(ch, opt) { return linkSerial(() => publishLinkNow(ch, opt || {}).finally(() => { if (docsBusy.delete(ch.id)) linkFans.forEach(f => f(ch.id)); })); }
  async function publishLinkNow(ch, opt) {
    const say = opt.onProgress || (() => {});
    say('Готую розділ…', 0, 0);
    const links = await cloud.getLinks(true), cur = links[ch.id] || null;
    if (opt.onlyIfOpen && !(cur && cur.id)) return null;
    const fresh = await chFresh(ch), got = await linkDocs(fresh, cur, say), R = chLinkMedia(got), pg = await chapterBodyHtml(fresh, R);
    const want = R.items.map(linkPaths);
    say('Шукаю файли розділу…', 0, 0);
    const found = await cloud.linkFiles(want.flatMap(w => [w.src, w.src2, w.poster, w.poster2])), file = (...p) => p.reduce((f, x) => f || (x && found.get(x)) || null, null);
    const media = R.items.map((it, i) => {
      if (it.k === 'doc') return { k: 'doc', id: it.d.id, n: it.d.n };  // n — розмір: сторінка одразу знає, брати документ цілим чи частинами
      const w = want[i], s = file(w.src, w.src2), q = file(w.poster, w.poster2), o = { k: it.k };
      if (s) o.id = s.id;
      if (q) o.p = q.id;
      if (s && it.k === 'aud' && AUD_T[extOf(s.name)]) o.t = AUD_T[extOf(s.name)];  // тип звуку за назвою: старі голосові Drive віддає як «невідомий файл»
      if (s && it.k === 'vid') o.t = vidType(s.name);
      return o;
    });
    const files = [...new Set(media.flatMap(x => [x.id, x.p]).filter(Boolean))];
    // way — чого в Google Drive ще немає: [день, номер файлу]. Щойно з’явиться, посилання доповниться саме (lookLate)
    const lost = new Set(R.items.filter((it, i) => !media[i].id && it.m && it.m.id).map(it => it.m.id).concat([...got.way])), way = [];
    fresh.days.forEach(d => d.entries.forEach(e => e.media.forEach(m => { if (lost.delete(m.id)) way.push([e.date || d.date, m.id]); })));
    const missing = media.filter(x => !x.id).length + got.way.size, copies = [...got.ids.values()].map(x => x.id), copied = (cur && cur.docs) || [];
    const doc = { chapters_link: 1, title: pg.title, theme: pg.theme, body: pg.body, media };
    const sig = linkSig(JSON.stringify({ ...doc, body: chNoPics(doc.body) }));
    const same = () => ({ id: cur.id, code: cur.code, url: linkUrl(cur), card: cur.card, missing: cur.missing || 0, failed: 0, same: true });
    const sameDoc = !!(cur && cur.id && cur.sig === sig && (!cur.stale || (cur.redo === false && cur.missing === missing)) && !(cur.nodoc && cur.docv !== DOC_V) && !opt.force);  // файли ще в дорозі, а нового нічого немає: сторінку не переписуємо
    // картинка превʼю (2.11.0): нова потрібна, коли змінилося те, що на ній видно, або минулого разу вона не вдалася
    const wasPic = (cur && cur.card) || null, card = withCard() ? chCard(fresh) : null, redraw = !!card && !(wasPic && wasPic.id && wasPic.v === card.v);
    let pic = wasPic;
    if (sameDoc) {
      if (redraw) pic = await putCard(ch, card, wasPic, true);
      if (pic === wasPic) {  // розділ не змінився. Посилання створене до 2.14.0 — лише дописуємо йому код
        if (!cur.code) { try { cur.code = await linkCode(cur.id); await cloud.setLink(ch.id, cur); } catch (_) {} }
        return same();
      }
    }
    const had = new Set(cur && !opt.force ? cur.files || [] : []), toOpen = files.filter(id => !had.has(id)), now = Date.now();
    // спершу записуємо, до чого відкриватимемо доступ: якщо зв’язок обірветься посередині, «Закрити доступ» однаково закриє все
    if (toOpen.length || (redraw && !cur)) await cloud.setLink(ch.id, Object.assign({}, cur || {}, { id: (cur && cur.id) || null, title: pg.title, files: [...new Set([...((cur && cur.files) || []), ...toOpen])], ...(copies.length ? { docs: [...new Set([...copied, ...copies])] } : {}), stale: true, made: (cur && cur.made) || now }));
    say(`Відкриваю доступ до файлів: 0 з ${toOpen.length}`, 0, toOpen.length);
    const failed = await cloud.linkAccess(toOpen, true, (d, n) => say(`Відкриваю доступ до файлів: ${d} з ${n}`, d, n));
    if (redraw && !sameDoc) { say('Готую картинку для повідомлення…', 1, 1); pic = await putCard(ch, card, wasPic, !!(cur && cur.id)); }
    say('Зберігаю розділ…', 1, 1);
    doc.made = (cur && cur.made) || now; doc.updated = now;
    const fid = await cloud.putLink(ch.id, doc, card && Object.assign({ t: card.title, d: card.dates }, pic && pic.id ? { p: pic.id, v: pic.v } : null));
    const isNew = !cur || cur.id !== fid;
    if (isNew) {
      const f2 = await cloud.linkAccess([fid], true);
      if (f2.length) throw new Error('Google не відкрив доступ до сторінки розділу. Спробуй ще раз.');
    }
    // код для адреси (2.14.0). Помічник не відповів: нового посилання немає (сторінку прибираємо), а наявне оновлюємо й без коду —
    // надіслана раніше адреса працює, код допишеться наступного разу
    let code = (!isNew && cur.code) || '';
    if (!code) { try { code = await linkCode(fid); } catch (e) { if (isNew) { await cloud.dropLink(fid).catch(() => {}); throw e; } } }
    if (pic !== wasPic) await cloud.dropCards(ch.id, pic.id).catch(() => {});  // попередня картинка превʼю вже не потрібна
    const bad = new Set(failed), open = files.filter(id => !bad.has(id));
    // файли, які розділу вже не потрібні (і не потрібні іншим посиланням), знову закриваємо. Не вдалося дізнатися, що потрібне
    // іншим, — зараз нічого не закриваємо: файли лишаються в записі, і їх закриє наступне оновлення
    let keep = null; try { keep = await linkOthers(links, ch.id); } catch (_) {}
    const unneeded = ((cur && cur.files) || []).filter(id => !open.includes(id));
    const gone = keep ? unneeded.filter(id => !keep.has(id)) : [];
    const left = !keep ? unneeded : gone.length ? await letGo(gone, copied).catch(() => gone) : [], docsNow = [...new Set([...copies, ...left.filter(id => copied.includes(id))])];
    const redo = !!(failed.length || left.length), rec = { id: fid, title: pg.title, files: [...open, ...left], sig, missing, redo, stale: !!(missing || redo), made: doc.made, updated: now, docv: DOC_V };
    if (way.length) { rec.way = way.slice(0, 40); watchLinks(); }
    if (pic) rec.card = pic;
    if (code) rec.code = code;
    if (docsNow.length) rec.docs = docsNow;
    if (Object.keys(got.no).length) rec.nodoc = got.no;
    await cloud.setLink(ch.id, rec);
    return { id: fid, code, url: linkUrl(rec), card: pic, missing, failed: failed.length };
  }
  // закрити доступ: спершу видаляємо сторінку розділу (посилання одразу перестає відкриватися), потім закриваємо її файли.
  // cond(запис) — закривати лише за цієї умови (перевіряємо вже в черзі: посилання могли щойно створити)
  function closeLink(chId, cond) {
    return linkSerial(async () => {
      const links = await cloud.getLinks(true), cur = links[chId];
      if (!cur || (cond && !cond(cur))) return false;
      const keep = await linkOthers(links, chId);  // спершу — що потрібне іншим посиланням: не вдалося дізнатися — нічого не змінюємо
      if (cur.id) await cloud.dropLink(cur.id);
      await cloud.dropCards(chId);  // і картинки превʼю
      const failed = await letGo((cur.files || []).filter(id => !keep.has(id)), cur.docs);
      if (failed.length) {
        await cloud.setLink(chId, Object.assign({}, cur, { id: null, card: null, files: failed, closing: true }));
        throw new Error('Не вдалося закрити доступ до всіх файлів розділу. Спробуй ще раз, коли буде зв’язок.');
      }
      await cloud.setLink(chId, null);
      return true;
    });
  }
  const LINK_SEEN = 'cs_link_seen', LINK_EVERY = 6 * 3600e3;
  const linkSeen = () => { try { const v = JSON.parse(localStorage.getItem(LINK_SEEN)); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } };
  const markLinkSeen = id => { const v = linkSeen(); v[id] = Date.now(); try { localStorage.setItem(LINK_SEEN, JSON.stringify(v)); } catch (_) {} };
  // після змін у розділі: якщо до нього відкрито посилання — тихо оновити його
  function relinkQuiet(ch) {
    if (!linkBase() || !ch || !cloud.isSignedIn()) return Promise.resolve(null);
    return publishLink(ch, { onlyIfOpen: true }).then(r => { if (r) markLinkSeen(ch.id); return r; }).catch(() => null);
  }
  // (2.27.0) відео отримало іншу обкладинку: її одразу видно на екрані. А щойно вона в Google Drive — оновлюємо посилання на розділи з цим відео,
  // не чекаючи звичайної перевірки; попередню обкладинку, яку вони показували, після цього прибираємо. Обкладинку могли змінити й на іншому
  // пристрої: посилання, яке той уже оновив, не чіпаємо
  if (cloud.onCover) {
    const ids = new Set(); let t = 0;
    const late = (link, mid) => { const c = cloud.coverFiles(mid), f = link.files || []; return !!c.now && !f.includes(c.now) || c.old.some(id => f.includes(id)); };
    const again = async () => {
      const now = [...ids]; ids.clear();
      if (linkBase() && cloud.isSignedIn()) try {
        const links = await cloud.getLinks(), all = Object.values(links).some(l => l && l.id) ? (await cloud.listChapters()).concat(await cloud.listLocalChapters()) : [];
        for (const ch of new Map(all.map(c => [c.id, c])).values()) if (links[ch.id] && links[ch.id].id && (ch.days || []).some(d => (d.entries || []).some(e => (e.media || []).some(m => now.includes(m.id) && late(links[ch.id], m.id))))) await relinkQuiet(ch);
      } catch (_) {}
      await cloud.tidyCovers();
    };
    cloud.onCover(({ mids, sent }) => {
      if (mids) { document.querySelectorAll('.cm').forEach(n => { if (n._film && mids.includes(n._film.m.id)) repaintFilm(n); }); folders.redo(mids); if (W && W.refilm) W.refilm(mids); }
      if (sent) { ids.add(sent); clearTimeout(t); t = setTimeout(() => again().catch(() => {}), 1500); }
    });
  }
  // коли відкрили «Розділи»: закрити доступ до видалених розділів (і недозакритих), оновити ті, де бракувало файлів
  // (ще йшли з телефона чи їх обробляв комп’ютер), додати картинку превʼю до посилань, створених до 2.11.0, і код до створених
  // до 2.14.0, і раз на 6 годин — решту
  let linkCheckP = null;
  function checkLinks(all) {
    if (!linkBase() || !cloud.isSignedIn() || linkCheckP) return linkCheckP;
    linkCheckP = (async () => {
      let links, gone;
      try { [links, gone] = await Promise.all([cloud.getLinks(), cloud.deletedChapters()]); } catch (_) { return; }
      const byId = new Map((all || []).map(c => [c.id, c])), seen = linkSeen();
      for (const id of Object.keys(links)) {
        const cur = links[id], ch = byId.get(id);
        try {
          if (cur.closing || !cur.id || gone.has(id)) await closeLink(id, c => c.closing || !c.id || gone.has(id));
          else if (ch && (cur.stale || !cur.code || (withCard() && !cur.card) || !(Date.now() - (seen[id] || 0) < LINK_EVERY))) { await publishLink(ch, { onlyIfOpen: true }); markLinkSeen(id); }
        } catch (_) {}
      }
    })().finally(() => { linkCheckP = null; });
    return linkCheckP;
  }
  /* (2.23.2) Посилання, яке чекає на свої файли: документ комп’ютер саме кладе в Google Drive, фото ще їде з телефона. Поки застосунок відкрито,
     дивимося, чи вони вже там, і доповнюємо посилання самі: відкривати його вдруге чи надсилати ще раз не треба. Дивимося за 15 секунд, далі
     дедалі рідше, до 5 хвилин; згорнули застосунок — чекаємо, поки повернуться. Посилання без way, створене раніше, перечитуємо один раз (docv) */
  const linkFans = new Set(), lateTries = new Map(); let lateT = 0, lateMs = 0, lateOn = false;
  const lateIn = ms => { clearTimeout(lateT); lateT = setTimeout(lookLate, ms); };
  function watchLinks(now) { lateMs = 15000; if (!lateOn) lateIn(now ? 2500 : lateMs); }
  // чи з’явилося в Google Drive хоч щось із того, на що чекає посилання
  async function arrived(way) {
    for (const [date, id] of way.slice(0, 12)) {
      const day = await cloud.getDay(date, { ttl: 10000 }).catch(() => null), m = ((day && day.entries) || []).flatMap(e => e.media || []).find(x => x.id === id); if (!m) continue;
      const p = isPdf(m) ? m.full || m.transit : linkPaths({ k: { image: 'img', video: 'vid' }[m.kind] || 'aud', m }).src; if (p && (await cloud.linkFiles([p])).get(p)) return true;
    }
    return false;
  }
  async function lookLate() {
    if (lateOn || document.hidden || !linkBase() || !cloud.isSignedIn()) return; lateOn = true; let more = false;
    try {
      const links = await cloud.getLinks(), old = l => l.nodoc && l.docv !== DOC_V, ids = Object.keys(links).filter(id => links[id].id && !links[id].closing && ((links[id].way || []).length || old(links[id])));
      if (ids.length) for (const ch of new Map((await cloud.listChapters()).concat(await cloud.listLocalChapters()).map(c => [c.id, c])).values()) {
        const l = links[ch.id]; if (!ids.includes(ch.id)) continue; if (!old(l) && !await arrived(l.way)) { more = true; continue; }
        const k = ch.id + JSON.stringify(l.way || 0), n = lateTries.get(k) || 0; if (n > 2) continue; lateTries.set(k, n + 1);  // файл є, а додати його не вдається: тричі — і досить, до наступного запуску
        const r = await publishLink(ch, { onlyIfOpen: true }); markLinkSeen(ch.id); if (r && r.missing) more = true; linkFans.forEach(f => f(ch.id));
      }
    } catch (_) { more = true; } finally { lateOn = false; }
    if (more) { lateIn(lateMs = Math.min(3e5, (lateMs || 1e4) * 1.5)); }
  }
  setTimeout(() => watchLinks(true), 8000); document.addEventListener('visibilitychange', () => { if (!document.hidden) watchLinks(true); });
  if (cloud.onChange) { let was = cloud.isSignedIn(); cloud.onChange(() => { const on = cloud.isSignedIn(); if (on && !was) watchLinks(true); was = on; }); }  // вхід закінчувався, і людина ввійшла знову (2.23.3)
  const linkErr = e => e && e.code === 'offline' ? 'Немає зв’язку з інтернетом. Спробуй, коли з’явиться зв’язок.'
    : e && e.code === 'auth' ? 'Google просить увійти ще раз. Увійди у вкладці «Архів» і спробуй знову.'
    : e && e.code === 'full' ? 'У Google Drive закінчилося місце.'
    : e && e.code === 'rate' ? 'Google тимчасово обмежив запити. Спробуй за хвилину.'
    : (e && e.message) || 'Щось пішло не так. Спробуй ще раз.';

  // «Поділитися»: головне — посилання; файл — додатково («Завантажити файл»). Без адреси помічника (linkBase) — одразу файл
  const CARD_WAIT = 20000;  // довше картинку превʼю не чекаємо: посилання працює й без неї
  const shareFocus = n => { n.tabIndex = -1; n.focus({ preventScroll: true }); };
  function shareSheet(ch) {
    if (!linkBase()) { shareChapter(ch); return; }
    const old = document.querySelector('#ch-share');
    if (old) old.remove();
    const w = big(), SEND = w ? 'Скопіювати посилання' : 'Надіслати посилання';  // на комп’ютері адресу копіюють, а не «надсилають» (2.17.0)
    let cur = null, busy = false, loaded = false, wait = false;
    // картинка, яку побачить людина під посиланням (2.11.0)
    const pic = withCard() ? h('img', { class: 'ch-share-card', alt: 'Картинка, яку видно під посиланням у повідомленні' }) : null;
    if (pic) cardOf(ch.id, chCard(ch)).then(r => {
      const u = URL.createObjectURL(r.blob);
      pic.onload = () => { pic.classList.add('on'); URL.revokeObjectURL(u); };
      pic.src = u;
    }).catch(() => pic.remove());
    // посилання вже є, а картинка в нього не та, що тут (створене до 2.11.0, щойно змінили назву чи обкладинку): спершу оновлюємо
    // його й аж тоді даємо надіслати — інакше Telegram надовго запам’ятає посилання без картинки чи зі старою (2.11.1)
    const picOld = () => !!(pic && cur && cur.id && !(cur.card && cur.card.id && cur.card.v === chCard(ch).v));
    // посилання, створене до 2.14.0, ще без коду: спершу дописуємо код, а старої адреси з номером файлу більше не даємо
    const noCode = () => !!(cur && cur.id && !cur.code);
    const st = h('p', { class: 'ch-share-st' });
    const fill = h('i');
    const bar = h('div', { class: 'ch-share-bar', hidden: true }, fill);
    const urlEl = h('p', { class: 'ch-share-url', hidden: true });
    const mainBtn = h('button', { class: 'primary ch-share-main', type: 'button' });
    const copyBtn = h('button', { class: 'ch-share-2', type: 'button', text: 'Скопіювати посилання', hidden: true });
    const note = h('p', { class: 'ch-share-note' });
    const fileBtn = h('button', { class: 'ch-share-2', type: 'button', text: 'Завантажити файл' });
    const shutBtn = h('button', { class: 'link danger ch-share-x', type: 'button', text: 'Закрити доступ за посиланням', hidden: true });
    const news = id => { if (!wrap.isConnected) return linkFans.delete(news); if (id === ch.id && !busy) refresh().then(() => { if (!busy && wrap.isConnected) paint(); }); }; linkFans.add(news);
    const shut = () => { linkFans.delete(news); wrap.remove(); if (w) { w.lock(); drawChapters(); } };
    const close = () => { if (!busy) shut(); };
    const wrap = h('div', { id: 'ch-share', class: 'sheet ch-share', role: 'dialog', 'aria-label': 'Поділитися розділом' },
      h('div', { class: 'panel' },
        h('div', { class: 'sheet-handle' }),
        h('div', { class: 'ph' }, h('b', { text: 'Поділитися розділом' }), h('button', { class: 'link', type: 'button', text: 'Готово', onclick: close })),
        ...(pic ? [pic] : []), st, bar, urlEl, mainBtn, copyBtn, note,
        h('div', { class: 'ch-share-sep' }),
        fileBtn,
        h('p', { class: 'ch-share-note', text: 'Файл .html можна зберегти собі: він відкривається і без інтернету.' }),
        shutBtn));
    wrap.onclick = ev => { if (ev.target === wrap) close(); };
    wrap._shut = close;
    const paint = (msg, err) => {
      const on = !!(cur && cur.id), url = on ? linkUrl(cur) : '', lost = on && !url && !wait;  // lost — код так і не дали
      st.textContent = msg || (wait ? (noCode() ? 'Готую адресу посилання…' : 'Готую картинку для повідомлення…') : lost ? 'Не вдалося отримати адресу посилання. Перевір інтернет і відкрий це вікно ще раз.'
        : on ? 'Посилання відкрите' : loaded ? 'Посилання ще не створено' : 'Перевіряю…');
      st.className = 'ch-share-st' + (err || lost ? ' bad' : on && !wait ? ' on' : '');
      urlEl.hidden = !url || wait; urlEl.textContent = url;
      mainBtn.textContent = on ? SEND : 'Створити посилання';
      mainBtn.disabled = busy || wait || lost || !loaded || !cloud.isSignedIn();
      copyBtn.hidden = !url || !!w; copyBtn.disabled = busy || wait;
      fileBtn.disabled = busy;
      shutBtn.hidden = !on; shutBtn.disabled = busy;
      // посилання вже є, і до нього саме готується копія документа, хоч би хто її почав: це вікно чи сам застосунок (2.23.3)
      const doing = on && docsBusy.has(ch.id) ? 'Готую PDF для посилання: це до хвилини, не закривай застосунок. Надіслати посилання можна вже зараз, адреса не зміниться.' : '';
      const why = on && cur.nodoc && cur.docv === DOC_V ? Object.values(cur.nodoc) : [];  // позначки попередніх версій зараз перевіримо заново
      note.textContent = !cloud.isSignedIn() ? 'Щоб створити посилання, увійди в Google у вкладці «Архів».'
        : lost ? 'Посилання, які вже надіслано, працюють.'
        : doing || (on && (cur.missing || why.length)) ? doing || [cur.missing ? lateText(cur.missing) : '', why.length ? noDocs(why) : ''].filter(Boolean).join(' ')
        : on ? 'Розділ відкривається в браузері так само, як тут. Його бачить кожен, у кого є посилання.'
        : 'Розділ відкриється в браузері так само, як тут: без входу і без застосунку. Його побачить кожен, у кого є посилання.';
    };
    const progress = (text, done, total) => {
      st.textContent = text; st.className = 'ch-share-st';
      bar.hidden = false; fill.style.width = (total ? Math.round(done / total * 100) : 8) + '%';
    };
    const copyLink = async url => {
      try { await navigator.clipboard.writeText(url); toastMsg('Посилання скопійовано'); return; } catch (_) {}
      try { const r = document.createRange(); r.selectNodeContents(urlEl); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } catch (_) {}
      toastMsg('Виділи посилання й скопіюй його');
    };
    const sendLink = async url => {
      if (navigator.share) {
        try { await navigator.share({ title: ch.title || 'Розділ', url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      copyLink(url);
    };
    const refresh = async () => { try { const l = await cloud.getLinks(); cur = l[ch.id] && l[ch.id].id ? l[ch.id] : null; } catch (_) {} };
    mainBtn.onclick = async () => {
      if (cur && cur.id) {  // посилання вже є: надсилаємо одразу (поки триває натискання — інакше iPhone не відкриє вікно «Поділитися»)
        (w ? copyLink : sendLink)(linkUrl(cur));
        return;
      }
      busy = true; paint(); bar.hidden = false;
      try {
        const r = await publishLink(ch, { onProgress: progress });
        await refresh();
        if (!cur && r && r.id) cur = { id: r.id, code: r.code, missing: r.missing, card: r.card };
        busy = false; bar.hidden = true;
        paint(r && r.failed ? `Посилання готове, але до ${r.failed} ${chPlural(r.failed, ['файлу', 'файлів', 'файлів'])} не вдалося відкрити доступ — спробую ще раз пізніше.` : `Посилання готове. Натисни «${SEND}».`);
        markLinkSeen(ch.id);
      } catch (e) {
        busy = false; bar.hidden = true;
        paint('Не вдалося створити посилання. ' + linkErr(e), true);
      }
    };
    copyBtn.onclick = () => { if (cur && cur.id) copyLink(linkUrl(cur)); };
    fileBtn.onclick = () => { shut(); shareChapter(ch); };
    shutBtn.onclick = async () => {
      if (!await sure('Закрити доступ за посиланням? Розділ перестане відкриватися в усіх, у кого є посилання. Сам розділ і записи залишаться.', 'Закрити доступ')) return;
      busy = true; paint('Закриваю доступ…');
      try {
        await closeLink(ch.id);
        cur = null; busy = false;
        paint('Доступ закрито: посилання більше не відкривається.');
        toastMsg('Доступ за посиланням закрито');
      } catch (e) {
        busy = false; await refresh();
        paint(linkErr(e), true);
      }
    };
    document.body.append(wrap);
    if (w) { w.lock(); shareFocus(wrap); }
    paint();
    refresh().then(() => {
      loaded = true; wait = picOld() || noCode(); paint();
      if (!(cur && cur.id)) return;
      // посилання вже є: перевіряємо, чи воно свіже (зміниться хіба що число в кінці адреси). Запис перечитуємо завжди:
      // посилання могло щойно оновитися й без цього вікна
      const ready = () => { wait = false; if (!busy && wrap.isConnected) paint(); }, late = setTimeout(ready, CARD_WAIT);
      publishLink(ch, { onlyIfOpen: true }).then(() => { markLinkSeen(ch.id); return busy ? null : refresh(); }).catch(() => {})
        .finally(() => { clearTimeout(late); ready(); });
    });
  }

  // обкладинка, яку вже видно на картці, одразу стає верхом сторінки розділу; велику завантажить chViewLoader (2.20.0)
  async function heroFirst(win, doc, blob) {
    const el = blob && doc.querySelector('header.hero.img'); if (!el) return;
    el._first = win.URL.createObjectURL(blob); el.style.backgroundImage = `url('${el._first}')`;
    const im = new win.Image(); im.src = el._first; await Promise.race([im.decode().catch(() => {}), new Promise(r => setTimeout(r, 400))]);
  }
  /* Що вміє вікно навколо сторінки розділу (chapter-page.js, window.chapterHost): закрити, поділитися, меню «⋯», а ще — дати більше фото,
     коли його наближують пальцями. На сторінці — копія до 1280 точок, а при наближенні беремо сам оригінал (2.22.0) */
  const chBig = (win, items) => async el => {
    const it = items[Number(el.dataset && el.dataset.mk)], c = it && it.k === 'cover' ? it.m : it, m = c && c.m, e = c && c.e;
    if (!m || m.kind !== 'image' || !(m.full || m.transit) || bestPic(m) === m.full) return '';
    return win.URL.createObjectURL(m.full ? await cloud.getMedia(m.full, { noCache: true }) : await transitMedia(m, e, x => x.full, { noCache: true }));
  };
  // смуга годинника й смужка внизу: у вікні-сторінці телефон їх не показує, тож передаємо самі
  let edgeProbe = null;
  const edges = () => { if (!edgeProbe) document.body.append(edgeProbe = h('i', { class: 'edge-probe' })); const c = getComputedStyle(edgeProbe); return [c.paddingTop, c.paddingBottom]; };
  // o: { first — ця обкладинка (Blob), after — коли картка вже виросла: важку сторінку вставляємо лише тоді, щоб ріст не смикався,
  //      host — { close, share, more } для значків угорі (без нього — попередній перегляд у майстрі: значків немає) }
  function buildChapterReader(ch, o = {}) {
    const box = h('div', { class: 'ch-frame' });
    const fr = h('iframe', { title: ch.title || 'Розділ', src: `chapter-view.html?v=${CH_V}` });
    fr.style.visibility = 'hidden';
    box.append(fr);
    const R = chViewMedia();
    const built = chWhole(ch).then(c => chapterBodyHtml(c, R));
    const loaded = new Promise(res => fr.addEventListener('load', res, { once: true }));
    box._ready = Promise.all([built, loaded, o.after]).then(async ([pg]) => {
      const win = fr.contentWindow, doc = fr.contentDocument;
      if (!win || !doc || !doc.body || typeof win.chapterInit !== 'function') throw new Error('view');
      doc.title = pg.title;
      doc.documentElement.dataset.theme = pg.theme;
      doc.body.innerHTML = pg.body;
      if (o.host) { const [a, b] = edges(); doc.documentElement.style.setProperty('--sat', a); doc.documentElement.style.setProperty('--sab', b); }
      const first = heroFirst(win, doc, o.first);
      chViewLoader(win, doc, R.items);
      win.chapterHost = Object.assign({ big: chBig(win, R.items) }, o.host || {}); win.chapterDoc = docs.chapter(fr, R.items);
      win.chapterInit();
      window.CSLinks.dress(doc, new Set(chUrls(ch, true)));
      fr.style.visibility = '';
      await first;
    }).catch(() => {
      fr.remove(); box._bad = true;
      box.append(h('p', { class: 'ch-frame-err', text: 'Не вдалося відкрити розділ. Перевір інтернет і спробуй ще раз.' }));
    });
    box._top = () => { try { return fr.contentWindow.scrollY || 0; } catch (_) { return 0; } };
    box._win = () => { try { return fr.contentWindow; } catch (_) { return null; } };
    // телефон повернули боком: смуга годинника інша
    const turned = () => { if (!fr.isConnected) { window.removeEventListener('resize', turned); return; } if (!o.host) return; try { const [a, b] = edges(), st = fr.contentDocument.documentElement.style; st.setProperty('--sat', a); st.setProperty('--sab', b); } catch (_) {} };
    window.addEventListener('resize', turned);
    return box;
  }

  /* Картка розділу для списку — на телефоні (tall) і на комп’ютері (wide). Фото — маленька копія обкладинки */
  const chWords = (ch, kind) => { const rng = chRange(ch); return { title: ch.title || 'Розділ', sub: kind === 'tall' ? ch.subtitle : '', when: kind === 'wide' ? window.ChapterCard.dates(rng).replace(/ (?!\d+ \S+ \d{4}$)/g, '\u00a0') : rng }; };
  function chFace(ch, kind, open) {
    const st = chNormStyle(ch), cov = st.cover !== 'minimal' ? coverOf(ch) : null, [fx, fy, fz] = chFocus(ch.coverFocus), t = chWords(ch, kind), title = t.title, m = cov && cov.m;
    return window.CSCards.face({ kind, title, sub: t.sub, when: t.when, fx, fy, fz, open,
      key: [kind, ch.id, ...(cov ? [cov.path, fx, fy, fz, m && (m.view || m.thumb) ? 'v' : 'p'] : ['light', title])].join('|'), get: cov ? () => coverBlob(cov, true) : null, again: !!m && !m.view && !m.thumb });
  }
  // картка цього розділу, яка зараз у списку (список могли намалювати знову, поки розділ був відкритий). show — її не видно: гортаємо список до неї
  const chBox = (id, show) => {
    const root = big() ? document.querySelector('#w-shelf') : a.chaptersRoot, n = root && root.querySelector(`[data-c="${CSS.escape(String(id))}"] .gc`); if (!n || n.offsetParent === null) return null;
    if (show) { const r = n.getBoundingClientRect(); if (r.bottom < 60 || r.top > window.innerHeight - 100) n.scrollIntoView({ block: 'center', behavior: 'instant' }); }
    return n;
  };
  /* Плавне відкриття розділу з картки й повернення в неї (cards.js). host — вікно розділу, view — місце під сторінку, start — картка, з якої росте
     (без нього — тихо проявляється). Кольори — фон сторінки, обкладинки без фото й слів (--bg, --plain, --t у chapter-page.css) */
  function chOpen(ch, o) {
    const st = chNormStyle(ch), [fx, fy, fz] = chFocus(ch.coverFocus), light = chThemeClass(st.theme) === 'ch-theme-light';
    return window.CSCards.open(Object.assign({ title: ch.title || 'Розділ', sub: ch.subtitle, when: chRange(ch), photo: st.cover !== 'minimal' && !!coverOf(ch), fx, fy, fz, page: light ? '#f6f6f4' : '#1c1c1e', plain: light ? '#ffffff' : '#2a2a2d', ink: light ? '#1d1d1f' : '#f5f5f7' }, o));
  }

  const icon = (label, d, onclick, cls) => { const b = h('button', { type: 'button', 'aria-label': label, onclick, class: cls || '' }); b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`; return b; };
  /* Вибір обкладинки (crop.js, 2.22.0): фото розділу й частина, яку на ній видно. photosIn — фото, які є в самому розділі */
  const photosIn = days => {
    const out = [], seen = new Set();
    (days || []).forEach(d => (d.entries || []).forEach(e => (e.media || []).forEach(m => { const date = e.date || d.date, path = m.kind === 'image' ? coverKey(m, date) : ''; if (path && !seen.has(path)) { seen.add(path); out.push({ path, m, e: { id: e.id, date } }); } })));
    return out;
  };
  const canCover = ch => !!window.CSCrop && photosIn(ch.days).length > 0;
  const pickCover = (o, photos, done) => window.CSCrop.open({ title: o.title, sub: o.subtitle, when: o.when, photos, path: o.coverPath, focus: chFocus(o.coverFocus), done,
    blob: p => coverBlob(p, true), small: p => p.m.thumb ? cloud.getMedia(p.m.thumb).catch(() => coverBlob(p, true)) : coverBlob(p, true) });
  // «Змінити обкладинку» в меню відкритого розділу: зберігаємо одразу, сторінка й картка показують нову обкладинку
  function recover(ch, wrap, close) {
    const list = photosIn(ch.days), now = coverOf(ch), at = now && list.find(p => p.m === now.m);
    pickCover({ title: ch.title, subtitle: ch.subtitle, when: chRange(ch), coverPath: at ? at.path : ch.coverPath, coverFocus: ch.coverFocus }, list, async (path, focus) => {
      Object.assign(ch, { coverPath: path, coverFocus: focus, style: Object.assign({}, ch.style, { cover: 'big' }) });
      const page = wrap._page, win = page && page._win(), el = win && win.document.querySelector('header.hero');
      if (el) coverBlob(coverOf(ch)).then(b => { const [x, y, z] = chFocus(focus), u = win.URL.createObjectURL(b); el.classList.add('img'); el.style.setProperty('--fx', x + '%'); el.style.setProperty('--fy', y + '%'); el.style.setProperty('--z', z); el.style.backgroundPosition = `${x}% ${y}%`; el.style.backgroundImage = `url('${u}')`; win.chapterPage.glide(0); }).catch(() => {});
      try { await cloud.saveLocalChapter(Object.assign({}, ch)); relinkQuiet(ch); drawChapters().catch(() => {}); } catch (_) { toastMsg('Не вдалося зберегти обкладинку. Спробуй ще раз.'); }
    });
  }

  // from — картка у списку, з якої відкривають; start — картка, яку щойно зібрали на очах (making.js)
  function viewChapter(ch, from, start) {
    const w = big(); if (w) return w.read(ch, from, start);
    const old = document.querySelector('#ch-wizard');
    if (old) old.remove();
    const st = chNormStyle(ch), go = start || window.CSCards.fromCard(from);
    const wrap = h('div', { id: 'ch-wizard', class: 'ch-wiz ch-read ' + chThemeClass(st.theme) });
    // список під розділом не гортається. Замок ставимо, лише коли його вже не видно: із замком верхня смуга списку від’їжджає разом із ним
    const hold = on => { if (on || !document.querySelector('.sheet:not([hidden])')) [document.documentElement, document.body].forEach(n => n.classList.toggle('sheet-open', on)); };
    let film = null, gone = false;
    const close = async () => {
      if (gone) return; gone = true; hold(false); bar.hidden = false;
      const box = chBox(ch.id, true); if (box) window.CSCards.fit(a.chaptersRoot);
      await film.close(box);
      wrap.remove();
    };
    // верхні значки малює сама сторінка; ці, такі самі, — поки її ще (або вже) не видно: з них можна закрити розділ, не чекаючи, доки він завантажиться
    const own = ch.source !== 'cloud', menu = own ? [...(canCover(ch) ? [['Змінити обкладинку', () => recover(ch, wrap, close)]] : []), ['Змінити', () => { close().then(() => editOrCreateChapter(ch)); }], ['Видалити', () => askDeleteChapter(ch, close), true]] : [];
    const bar = h('div', { class: 'ch-ic' + (st.cover !== 'minimal' && coverOf(ch) ? ' pic' : '') }, icon('Закрити', 'M6 6l12 12M18 6 6 18', close), icon('Поділитися', 'M12 15V3.5M7.5 7.5 12 3l4.5 4.5M6 11.500H5A1.500 1.500 0 0 0 3.500 13v6.500A1.500 1.500 0 0 0 5 21h14a1.500 1.500 0 0 0 1.500-1.500V13a1.500 1.500 0 0 0-1.500-1.500h-1', () => shareSheet(ch)),
      // меню «⋯» відкриває вже сама сторінка: натиснули раніше — воно з’явиться, щойно її стане видно
      menu.length ? icon('Ще', 'M3.1 12a1.900 1.900 0 1 0 3.800 0a1.900 1.900 0 1 0-3.800 0M10.100 12a1.900 1.900 0 1 0 3.800 0a1.900 1.900 0 1 0-3.800 0M17.100 12a1.900 1.900 0 1 0 3.800 0a1.900 1.900 0 1 0-3.800 0', () => film.open.then(() => { if (!gone && !page._bad) page._win().document.querySelector('.b-m').click(); }), 'dot3') : null);
    const place = h('div', { class: 'ch-wiz-preview-wrap' });
    wrap.append(bar, h('div', { class: 'ch-wiz-body ch-view-body ch-wiz-body-frame' }, place));
    document.body.append(wrap);
    let page = null;
    film = chOpen(ch, { host: wrap, bar, view: place, start: go, ready: () => page._ready, top: () => page._top() });
    page = buildChapterReader(ch, { first: go && go.shot && go.shot.blob, after: film.grown, host: { close, share: () => shareSheet(ch), more: menu, home: close } });
    place.append(page); wrap._page = page;
    film.open.then(() => { if (!gone && !page._bad) bar.hidden = true; });
    film.grown.then(() => { if (!gone) hold(true); });
    return film.grown;
  }

  /* Новий розділ збирається на очах (making.js, 2.20.0): із днів календаря в скляну картку злітаються його записи, і готова картка виростає в розділ.
     makingOf — заготовка (маленькі картинки наперед); null — сцени не буде, розділ просто плавно відкриється */
  async function smallPic(m, e) {
    if (isPdf(m)) return docs.cover(m, e).then(c => c.blob || null);
    for (const p of [ownCover(m, 't'), m.thumb, isImgPath(m.view) ? m.view : '']) if (p) { try { return await cloud.getMedia(p); } catch (_) {} }
    if (isPoster(m.poster)) return posterBlob(m.poster);
    return m.kind === 'image' ? coverBlob({ path: '', m, e: { id: e.id, date: e.date } }, true) : null;
  }
  function makingOf(ch) {
    if (!window.CSMake) return null;
    const w = big(), kind = w ? 'wide' : 'tall', cov = chNormStyle(ch).cover !== 'minimal' ? coverOf(ch) : null, [fx, fy, fz] = chFocus(ch.coverFocus);
    return window.CSMake.prepare(ch, { kind, words: c => chWords(c, kind), zoom: w ? w.zoom : null, cover: cov && cov.m ? cov : null, coverBlob: () => coverBlob(cov, true), small: smallPic, circle: isCircleMedia, textOf, sec: fmtSec, months: CH_MONTHS_N, fx, fy, fz });
  }
  // leave() — прибрати майстра: розділ уже збережено. Не зберігся — помилка йде далі, і майстер лишається на місці
  async function birth(dr, made, leave) {
    const ch = dr.build(); let yes, no; const stored = new Promise((res, rej) => { yes = res; no = rej; }), job = dr.save(ch, yes); stored.catch(() => {}); job.then(() => yes(), no);
    const film = made ? await window.CSMake.play(made, stored).catch(() => null) : null, end = () => { if (film) film.end(); if (made) made.end(); };
    try { await stored; } catch (e) { end(); throw e; }
    leave();
    const list = () => drawChapters().then(() => { chBox(ch.id, true); }).catch(() => {}), grown = () => { end(); list(); };
    viewChapter(ch, null, film && film.start).then(grown, grown);
    job.then(() => drawChapters().catch(() => {}), () => {});  // розділ уже в Google Drive: примітка на картці зникає
  }

  /* Чернетка розділу — спільна для майстра на телефоні й на комп’ютері (2.17.0): що обрано, записи періоду, готовий розділ */
  const focusOf = f => { const [x, y, z] = chFocus(f); return { x, y, z }; };  // яку частину фото видно на обкладинці (2.22.0)
  function draftOf(existing) {
    const st = chNormStyle(existing), now = isoDay(new Date());
    const state = {
      start: existing ? existing.start : addDays(now, -30),
      end: existing ? existing.end : now,
      title: existing ? (existing.title || '') : '',
      subtitle: existing ? (existing.subtitle || '') : '',
      style: { theme: st.theme, cover: st.cover, layout: st.layout, intro: st.intro },
      dayTitles: existing && existing.dayTitles ? Object.assign({}, existing.dayTitles) : {},
      dayTexts: existing && existing.dayTexts ? Object.assign({}, existing.dayTexts) : {},
      tubes: chTubes(existing),
      coverPath: existing ? (existing.coverPath || null) : null,
      coverFocus: focusOf(existing && existing.coverFocus),
      allDates: [],
      loadedRange: '',
      daysData: [],
      excludedEntries: new Set(),
      excludedMedia: new Set(),
      excludedText: new Set()
    };
    const dates = cloud.listDates().then(ld => {
      state.allDates = (ld && ld.dates ? ld.dates : []).slice().sort((x, y) => x.date.localeCompare(y.date));
    }).catch(() => {});

    // фото, які можна поставити на обкладинку: { path, m, e } — і оброблені комп’ютером, і ті, що є лише в телефоні (2.10.4)
    const photos = () => {
      const out = [], seen = new Set();
      state.daysData.forEach(d => d.entries.forEach((e, idx) => {
        const ek = entryKey(d.date, e, idx);
        if (state.excludedEntries.has(ek)) return;
        (e.media || []).forEach((m, mi) => {
          if (m.kind !== 'image') return;
          const path = coverKey(m, e.date || d.date);
          if (!path || seen.has(path) || state.excludedMedia.has(mediaKey(ek, m, mi))) return;
          seen.add(path); out.push({ path, m, e: { id: e.id, date: e.date || d.date } });
        });
      }));
      return out;
    };
    /* Обкладинка, яку вибрала людина, лишається її вибором (2.23.2). Її фото може на час зникнути зі списку: змінили дати, прибрали день, день ще
       не завантажився. Тоді стоїть перше фото, а повернулося те — повертається й воно, з тією самою частиною. Програма на комп’ютері могла
       перекласти фото на інший шлях, тож упізнаємо його й за номером (як coverOf) */
    let mine = state.coverPath && { path: state.coverPath, focus: state.coverFocus }, stand = false;  // stand — зараз замість неї стоїть перше фото
    const keepCover = () => {
      const p = photos(), own = mine && p.find(x => x.path === mine.path || (x.m.id && mine.path.includes(`/${x.m.id}.view.`)));
      if (own) { if (stand) state.coverFocus = mine.focus; stand = false; state.coverPath = own.path; return; }
      if (p.some(x => x.path === state.coverPath)) return;
      if (mine && !stand) mine.focus = state.coverFocus; stand = !!mine; state.coverPath = p.length ? p[0].path : null; state.coverFocus = focusOf(null);
    };
    // вибрали фото чи іншу його частину: обкладинка з фото, навіть якщо раніше була без нього
    const setCover = (path, focus) => { state.coverPath = path; state.coverFocus = focusOf(focus); state.style.cover = 'big'; mine = { path, focus: state.coverFocus }; stand = false; };
    /* (2.26.0) Запис входить у розділ цілком: фото, відео й голосове — разом зі своїм підписом. Частинами (excludedMedia, excludedText) прибирав лише
       попередній майстер: що він колись прибрав із готового розділу, те й далі прибране, доки людина сама не поверне (whole).
       kept — запис таким, яким він буде в розділі; null — його там немає */
    const kept = (d, e, idx) => {
      const ek = entryKey(d.date, e, idx), mute = state.excludedText.has(ek), media = (e.media || []).filter((m, mi) => !state.excludedMedia.has(mediaKey(ek, m, mi)));
      if (state.excludedEntries.has(ek) || (!media.length && (mute || !textOf(e)))) return null;
      return Object.assign({}, e, { media }, mute ? { [e.kind === 'note' || e.kind === 'post' ? 'text' : 'caption']: '' } : null);
    };
    const filtered = () => {
      const days = state.daysData.map(d => ({ date: d.date, entries: d.entries.map((e, i) => kept(d, e, i)).filter(Boolean) })).filter(d => d.entries.length);
      return { days, count: days.reduce((n, d) => n + d.entries.length, 0) };
    };
    // від запису колись прибрали частину (підпис чи один із файлів), і її можна повернути
    const partial = (d, e, idx) => { const k = kept(d, e, idx); return !!k && (k.media.length < (e.media || []).length || (!textOf(k).trim() && !!textOf(e).trim())); };
    const whole = (d, e, idx) => { const ek = entryKey(d.date, e, idx); (e.media || []).forEach((m, mi) => state.excludedMedia.delete(mediaKey(ek, m, mi))); state.excludedText.delete(ek); };
    const take = (d, e, idx, on) => {
      const ek = entryKey(d.date, e, idx); if (!on) { state.excludedEntries.add(ek); return; }
      state.excludedEntries.delete(ek); if (!kept(d, e, idx)) whole(d, e, idx);
    };
    // весь день. Повернули його — повертається те, що в ньому було, а як не було нічого, то все, крім приватного
    const before = new Map();
    const takeDay = (d, on) => {
      const out = d.entries.map((e, i) => !kept(d, e, i));
      if (!on) { before.set(d.date, out.includes(false) ? out : null); d.entries.forEach((e, i) => take(d, e, i, false)); return; }
      const was = before.get(d.date); before.delete(d.date);
      d.entries.forEach((e, i) => { if (was && was.length === out.length ? !was[i] : !e.private || d.entries.every(x => x.private)) take(d, e, i, true); });
    };
    // приватний запис («Не потрапляє до розділів») сам сюди не йде: його додають свідомо. У готовому розділі він лишається, якщо вже є
    const met = new Set();
    const hush = d => d.entries.forEach((e, i) => {
      const ek = entryKey(d.date, e, i); if (met.has(ek)) return; met.add(ek);
      if (e.private && !d.kept && !(was.get(d.date) || []).some(o => o.id === e.id)) state.excludedEntries.add(ek);
    });
    // текст запису змінили просто в майстрі: беремо день таким, яким він став
    async function renew(d) {
      const r = await cloud.getDay(d.date).catch(() => null); if (!r || (r.error && !r.stale)) return;
      read.set(d.date, r); d.entries = (r.entries || []).filter(e => !isDeletedLocal(e.id)); hush(d); keepCover();
    }

    /* Правимо готовий розділ: що з нього колись прибрали, те й лишається прибраним (до 2.17.0 воно поверталося після збереження).
       Записи й тексти, новіші за сам розділ, беремо. Поза його старим періодом порівнювати нема з чим: там беремо все */
    const savedAt = existing ? existing.updated || existing.created || 0 : 0, was = new Map(((existing && existing.days) || []).map(d => [d.date, d.entries || []])), checked = new Set();
    function restore(d) {
      if (!existing || d.kept || checked.has(d.date) || !(d.date >= existing.start && d.date <= existing.end)) return;
      checked.add(d.date);
      const old = new Map((was.get(d.date) || []).filter(e => e.id).map(e => [e.id, e]));
      if (was.has(d.date) && !d.entries.some(e => old.has(e.id))) return;  // номери записів інші: порівнювати не можна
      d.entries.forEach((e, idx) => {
        const ek = entryKey(d.date, e, idx), o = old.get(e.id), fresh = (Date.parse(e.updated_at || '') || 0) > savedAt;
        if (!o) { if (!fresh) state.excludedEntries.add(ek); return; }
        const ids = new Set((o.media || []).map(m => m.id));
        (e.media || []).forEach((m, mi) => { if (m.id && !ids.has(m.id)) state.excludedMedia.add(mediaKey(ek, m, mi)); });
        if (!fresh && textOf(e).trim() && !textOf(o).trim()) state.excludedText.add(ek);
      });
    }

    // записи обраного періоду. Дні читаємо по вісім, кожен — один раз; step(зроблено, усього)
    let run = 0; const read = new Map();
    const fixRange = () => { if (state.start > state.end) { const x = state.start; state.start = state.end; state.end = x; } return `${state.start}|${state.end}`; };
    const loaded = () => state.loadedRange === fixRange() && state.daysData.length > 0;
    async function load(step) {
      const key = fixRange(), { start, end } = state, my = ++run;
      if (loaded()) return;
      await dates;
      const list = state.allDates.filter(x => x.date >= start && x.date <= end), out = new Array(list.length); let n = 0, lost = 0;
      await chPool(list, 8, async (d, i) => {
        if (my !== run) return;
        let r = read.get(d.date);
        // (2.23.2) день не прочитався — пробуємо ще раз. Не вийшло й тоді: у готовому розділі лишаємо цей день таким, яким він там уже є, і кажемо
        // про це. Раніше такий день мовчки випадав із розділу разом зі своєю обкладинкою
        for (let k = 0; !(r && !r.error) && k < 2 && my === run; k++) { if (k) await new Promise(f => setTimeout(f, 900)); r = await cloud.getDay(d.date).catch(() => null) || r; if (r && !r.error) read.set(d.date, r); }
        const kept = !(r && (!r.error || r.stale)), old = kept ? was.get(d.date) || [] : [], ids = new Set(old.map(e => e.id)); if (kept) lost++;
        out[i] = { date: d.date, kept, entries: old.concat(((r && r.entries) || []).filter(e => !ids.has(e.id))).filter(e => !isDeletedLocal(e.id)) };
        if (step) step(++n, list.length);
      });
      if (my !== run) return;  // тим часом обрали інший період
      if (lost) toastMsg(`Не завантажилися записи за ${lost} ${chPlural(lost, ['день', 'дні', 'днів'])}. Перевір інтернет і спробуй ще раз.`);
      state.daysData = out.filter(d => d && d.entries.length);
      state.loadedRange = lost ? '' : key;  // не все прочиталося: «Далі» чи той самий період спробує знову
      state.daysData.forEach(restore); state.daysData.forEach(hush);
      keepCover();
    }

    const look = (title, days, count) => Object.assign({
      title,
      subtitle: state.subtitle.trim(),
      start: state.start,
      end: state.end,
      period: fmtChPeriod(state.start, state.end),
      theme: state.style.theme,
      style: Object.assign({}, state.style),
      dayTitles: Object.assign({}, state.dayTitles),
      dayTexts: Object.assign({}, state.dayTexts),
      coverPath: state.style.cover === 'minimal' ? null : state.coverPath,
      coverFocus: Object.assign({}, state.coverFocus),
      count,
      days
    }, state.tubes.size ? { tubes: [...state.tubes] } : null);
    const preview = () => { const f = filtered(); return look(state.title.trim() || 'Без назви', f.days, f.count); };
    const build = () => {
      const f = filtered(), nv = hasPc() && !pcDrive() ? chPcOnlyVideos(f.days) : 0;  // без програми на ПК (чи з оригіналами в Drive) повну версію ніхто не збирає
      return Object.assign({ id: existing ? existing.id : ('ch-' + Date.now()) }, look(state.title.trim(), f.days, f.count), {
        full: nv ? { rev: Date.now(), videos: nv } : null, // запит до ПК: зібрати главу з оригіналами відео
        created: existing ? existing.created : Date.now(),
        source: 'local'
      });
    };
    // stored() — розділ уже в пам’яті цього пристрою; далі він ще йде в Google Drive (2.20.0)
    async function save(ch = build(), stored) {
      await cloud.saveLocalChapter(ch, stored);
      if (existing) relinkQuiet(ch);  // до розділу відкрито посилання — воно оновиться саме (адреса та сама)
      return ch;
    }
    return { state, dates, photos, keepCover, setCover, filtered, kept, partial, whole, take, takeDay, renew, loaded, load, preview, build, save };
  }

  /* Хронологія розділу (2.26.0): усе за обрані дні такими самими картками, як у «Хронології», від першого дня до останнього. Тут дають дню
     заголовок і кілька слів, правлять тексти, а зайвий запис чи день прибирають цілком: підпис від свого фото чи відео не відділяється.
     На місці прибраного лишається тонкий рядок, з якого його можна повернути. Дні малюємо потроху, поки до них гортають: розділ може бути й за рік.
     view — де все це гортається; changed() — змінився склад розділу */
  const KIND = { pub: 'публікація', circle: 'кружечок', image: 'фото', video: 'відео', audio: 'голосове' };
  const kindOf = e => { const m = (e.media || [])[0], look = lookOf(e); return look === 'text' || !m ? 'текст' : look === 'pub' ? KIND.pub : isCircleMedia(m, e) ? KIND.circle : KIND[m.kind] || (isPdf(m) ? 'PDF' : 'файл'); };
  // поле без рамки, яке росте разом із текстом
  const growing = (t, on) => { const fit = () => { t.style.height = 'auto'; if (t.scrollHeight) t.style.height = t.scrollHeight + 'px'; }; t.oninput = () => { fit(); on(t.value); }; t._fit = fit; return t; };
  /* (2.27.0) Посилання на відео YouTube: під ним вибір, як показати його в розділі, — рядком чи великою обкладинкою, на місці якої відео й грає.
     tubeLooks — для картки запису (root), dayFilms — для слів про день: там посилання стоїть у самому тексті, тож показуємо його під полем */
  const tubeLooks = (root, dr, changed, grown) => window.CSLinks.looks(root, { on: id => dr.state.tubes.has(id), set(id, yes) { if (yes) dr.state.tubes.add(id); else dr.state.tubes.delete(id); changed(); }, tap: () => toastMsg('Відео заграє вже в розділі'), grown });
  function dayFilms(box, text, dr, changed, grown) {
    const list = chLinks(String(text || '')).urls.filter(u => window.CSLinks.tube(u)), key = list.join(' '); if (box._key === key) return; const was = box._key; box._key = key;
    box.replaceChildren(...(list.length ? [tubeLooks(window.CSLinks.box(chLinks(list.join('\n')).rows), dr, changed, grown)] : [])); if (was !== undefined && grown) grown(box);
  }
  function chapterDays(dr, view, changed) {
    const S = dr.state, box = h('div', { class: 'ch-tl' }), end = h('i', { class: 'ch-tl-end' }), calm = matchMedia('(prefers-reduced-motion: reduce)'); let at = 0, year = '', month = '';
    // картка й тонкий рядок на її місці змінюють одне одного плавно
    const swap = (was, now) => {
      const a = was.offsetHeight; was.querySelectorAll('video').forEach(v => v.pause()); was.replaceWith(now); if (now._fits) now._fits(); const b = now.offsetHeight;
      if (!a || !b || calm.matches || !now.animate) return;
      now.style.overflow = 'hidden'; const m = now.animate([{ height: a + 'px', opacity: 0 }, { height: b + 'px', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.3, .7, .2, 1)' }); m.onfinish = m.oncancel = () => { now.style.overflow = ''; };
    };
    const gone = (text, back, word) => h('div', { class: 'ch-gone' }, h('span', { text }), h('button', { type: 'button', text: word || 'Повернути', onclick: back }));
    const left = d => d.entries.filter((e, i) => dr.kept(d, e, i)).length;
    function row(d, i, day) {
      const e = d.entries[i], k = dr.kept(d, e, i), time = e.time ? e.time.slice(0, 5) : '', put = () => { const now = row(d, i, day); swap(el, now); el = now; }; let el;
      if (!k) { el = gone(e.private ? `Приватний запис${time ? ', ' + time : ''}` : `Прибрано: ${kindOf(e)}${time ? ', ' + time : ''}`, () => { dr.take(d, e, i, true); put(); changed(); }, e.private ? 'Додати' : ''); return el; }
      const c = entryCard(k), act = h('div', { class: 'cact', hidden: true }), fresh = async () => { tlDirty = true; await dr.renew(d); if (left(d)) day.paint(); else day.turn(); changed(); }; el = c.el;
      const items = [['Прибрати з розділу', () => { if (left(d) < 2) { dr.takeDay(d, false); day.turn(); } else { dr.take(d, e, i, false); put(); } changed(); }]];
      if (dr.partial(d, e, i)) items.unshift(['Повернути прибране', () => { dr.whole(d, e, i); put(); changed(); }]);
      if (filmsOf(k).length) items.unshift([COVER_TXT, () => filmSheet(k)]);
      if (!d.kept) items.unshift(['Змінити', () => editEntryInline(e, c.body, act, fresh)]);  // день не завантажився, і видно лише те, що вже було в розділі: правити тут нічого
      el.append(h('div', { class: 'cen-top' }, h('div', { class: 'cmeta', text: [time, e.private ? '🔒' : ''].filter(Boolean).join(' · ') }), moreMenu('Дії із записом', items)), c.body, act);
      tubeLooks(c.body, dr, changed);
      return el;
    }
    function dayOf(d) {
      const date = new Date(d.date + 'T12:00').toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', weekday: 'short' }).replace(/^./, c => c.toUpperCase());
      const ti = growing(h('textarea', { class: 'ch-d-t', rows: '1', placeholder: 'Заголовок дня', 'aria-label': 'Заголовок дня, ' + date, enterkeyhint: 'done' }), v => { S.dayTitles[d.date] = v.replace(/\s*\n\s*/g, ' '); });
      const films = h('div', { class: 'ch-d-yt' }); let late = 0;
      const tx = growing(h('textarea', { class: 'ch-d-x', rows: '1', placeholder: 'Кілька слів про день', 'aria-label': 'Підзаголовок дня, ' + date }), v => { S.dayTexts[d.date] = v; clearTimeout(late); late = setTimeout(() => dayFilms(films, v, dr, changed), 350); });
      ti.value = S.dayTitles[d.date] || ''; tx.value = S.dayTexts[d.date] || ''; ti.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); ti.blur(); } };  // заголовок — один рядок, хай і довгий
      dayFilms(films, tx.value, dr, changed);
      const list = h('div'), full = h('div', { class: 'ch-d-in' }, ti, tx, films, list), dots = moreMenu('Дії з днем', [['Прибрати день', () => { dr.takeDay(d, false); me.turn(); changed(); }]]);
      full._fits = () => { ti._fit(); tx._fit(); };
      const me = {
        paint() { list.replaceChildren(...d.entries.map((e, i) => row(d, i, me))); },
        // день цілком прибрали або повернули
        turn() {
          const on = left(d) > 0, was = el.lastChild; el.classList.toggle('out', !on);
          const own = d.entries.length > 0 && d.entries.every(e => e.private);
          if (on) me.paint(); swap(was, on ? full : gone(own ? 'Тут лише приватні записи' : 'Цього дня в розділі не буде', () => { dr.takeDay(d, true); me.turn(); changed(); }, own ? 'Додати' : ''));
        }
      };
      const el = h('section', { class: 'tl-day ch-d', 'data-day': d.date }, h('div', { class: 'tl-dh' }, h('b', { text: date }), dots), full);
      if (left(d)) me.paint(); else me.turn();
      return el;
    }
    const eye = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) more(); }, { root: view, rootMargin: '900px 0px' });
    function more() {
      const from = at, fresh = [];
      for (let n = 0; at < S.daysData.length && (n < 14 || at === from); at++) {
        const d = S.daysData[at], y = d.date.slice(0, 4), m = d.date.slice(0, 7); n += d.entries.length + 1;
        if (y !== year) end.before(h('div', { class: 'tl-year', text: y })); if (m !== month) end.before(h('div', { class: 'tl-month', text: MN[+m.slice(5) - 1] })); year = y; month = m;
        const el = dayOf(d); end.before(el); fresh.push(el);
      }
      fresh.forEach(el => el.querySelectorAll('textarea').forEach(t => t._fit && t._fit()));
      eye.unobserve(end); if (at < S.daysData.length) eye.observe(end);  // наступні дні — коли догортали до кінця; якщо кінець і досі поруч, покличе знову
    }
    box.append(end);
    return { box, more: () => { if (!at) more(); else box.querySelectorAll('textarea').forEach(t => t._fit && t._fit()); }, end: () => eye.disconnect() };
  }

  function editOrCreateChapter(existing) {
    const w = big(); if (w) { w.wizard(existing); return; }
    const prev = document.querySelector('#ch-wizard');
    if (prev) prev.remove();
    const dr = draftOf(existing), selectedPhotos = dr.photos, keepCover = dr.keepCover, buildFilteredDays = dr.filtered;
    const state = Object.assign(dr.state, { step: 1, loadingRange: false, saving: false });

    const wrap = h('div', { id: 'ch-wizard', class: 'ch-wiz' });
    const topLeft = h('button', { class: 'ch-wiz-btn', type: 'button' });
    const stepLbl = h('div', { class: 'ch-wiz-step-lbl' });
    const topRight = h('span', { class: 'ch-wiz-count' });
    const progBar = h('div', { class: 'ch-wiz-prog' },
      [1, 2, 3, 4].map(n => h('span', { 'data-step': String(n) }))
    );
    const body = h('div', { class: 'ch-wiz-body' });
    const footMeta = h('div', { class: 'ch-wiz-foot-meta' });
    const nextBtn = h('button', { class: 'ch-wiz-primary', type: 'button' });
    const foot = h('div', { class: 'ch-wiz-foot' }, footMeta, nextBtn);

    wrap.append(h('div', { class: 'ch-wiz-head' }, h('div', { class: 'ch-wiz-top' }, topLeft, stepLbl, topRight), progBar), body, foot);
    document.documentElement.classList.add('sheet-open');
    document.body.classList.add('sheet-open');
    document.body.append(wrap);
    requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('is-open')));

    let made = null; const unmake = () => { if (made) made.end(); made = null; };  // заготовка сцени, у якій розділ збирається на очах
    const close = () => {
      unmake(); if (line) line.end(); wrap.classList.remove('is-open');
      setTimeout(() => {
        wrap.remove();
        if (!document.querySelector('.sheet:not([hidden])')) {
          document.documentElement.classList.remove('sheet-open');
          document.body.classList.remove('sheet-open');
        }
      }, 300);
    };

    dr.dates.then(() => { if (state.step === 1) renderStep(); });

    const loadRangeData = async () => {
      if (dr.loaded()) return;
      state.loadingRange = true; renderStep();
      try { await dr.load(); } finally { state.loadingRange = false; }
    };

    const updateChrome = () => {
      stepLbl.textContent = `Крок ${state.step} з 4`;
      topLeft.textContent = state.step === 1 ? 'Скасувати' : '← Назад';
      topLeft.onclick = () => { if (state.step === 1) close(); else { state.step--; renderStep(); } };
      progBar.querySelectorAll('span').forEach(sp => sp.classList.toggle('on', Number(sp.dataset.step) <= state.step));
      topRight.textContent = ''; footMeta.textContent = ''; nextBtn.disabled = false;

      if (state.step === 1) {
        const inRange = state.allDates.filter(x => x.date >= state.start && x.date <= state.end);
        const entriesEst = inRange.reduce((s, d) => s + (d.count || 0), 0);
        if (state.allDates.length) {
          footMeta.textContent = inRange.length ? `Днів в архіві: ${inRange.length}${entriesEst ? ` · Записів: ${entriesEst}` : ''}` : 'У цьому періоді немає записів';
        }
        nextBtn.textContent = 'Далі';
        nextBtn.onclick = async () => { state.step = 2; await loadRangeData(); renderStep(); };
      } else if (state.step === 2) {
        const f = buildFilteredDays(), n = f.days.length;
        footMeta.textContent = state.loadingRange ? '' : f.count ? `У розділі ${n} ${chPlural(n, ['день', 'дні', 'днів'])}, ${f.count} ${chPlural(f.count, ['запис', 'записи', 'записів'])}` : state.daysData.length ? 'Поверни хоча б один запис' : '';
        nextBtn.textContent = 'Далі';
        nextBtn.disabled = state.loadingRange || !f.count;
        nextBtn.onclick = () => { keepCover(); state.step = 3; renderStep(); };
      } else if (state.step === 3) {
        footMeta.textContent = state.coverPath && state.style.cover !== 'minimal' ? 'Налаштуй обкладинку й тему' : 'Додай назву й обери тему';
        nextBtn.textContent = 'Попередній перегляд';
        nextBtn.disabled = !state.title.trim();
        nextBtn.onclick = () => { if (!state.title.trim()) return; state.step = 4; renderStep(); };
      } else {
        const filtered = buildFilteredDays();
        footMeta.textContent = chStatsText(filtered.days);
        nextBtn.textContent = state.saving ? 'Зберігаю…' : (existing ? 'Зберегти зміни' : 'Створити розділ');
        nextBtn.disabled = state.saving || !filtered.days.length;
        nextBtn.onclick = async () => {
          if (state.saving) return;
          state.saving = true; updateChrome();
          try {
            if (existing) { await dr.save(); close(); drawChapters(); } else { const m = made; made = null; await birth(dr, m, () => {}); }
          } catch (_) { toastMsg('Не вдалося зберегти розділ. Спробуй ще раз.'); } finally { state.saving = false; updateChrome(); }
        };
      }
    };

    const renderStep1 = () => {
      const box = h('div', { class: 'ch-wiz-pane' });
      box.append(h('h2', { class: 'ch-wiz-h', text: 'Обери період' }), h('p', { class: 'ch-wiz-sub', text: 'З яких днів зібрати розділ?' }));
      const presets = [
        { label: '7 днів', fn: () => [addDays(today, -6), today] },
        { label: '30 днів', fn: () => [addDays(today, -29), today] },
        { label: 'Цей місяць', fn: () => { const d = new Date(); return [`${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`, today]; } },
        { label: 'Минулий місяць', fn: () => {
          const d = new Date(), f = new Date(d.getFullYear(), d.getMonth() - 1, 1), l = new Date(d.getFullYear(), d.getMonth(), 0);
          return [`${f.getFullYear()}-${pad(f.getMonth() + 1)}-01`, `${l.getFullYear()}-${pad(l.getMonth() + 1)}-${pad(l.getDate())}`];
        }},
        { label: 'Цей рік', fn: () => [`${new Date().getFullYear()}-01-01`, today] }
      ];
      const pRow = h('div', { class: 'ch-wiz-presets' });
      presets.forEach(p => {
        const [ps, pe] = p.fn();
        pRow.append(h('button', { type: 'button', class: 'ch-wiz-pill' + (state.start === ps && state.end === pe ? ' on' : ''), text: p.label, onclick: () => { state.start = ps; state.end = pe; renderStep(); } }));
      });
      box.append(pRow);
      const dFrom = h('input', { type: 'date', value: state.start, max: today });
      const dTo = h('input', { type: 'date', value: state.end, max: today });
      dFrom.onchange = () => { state.start = dFrom.value || today; if (state.start > state.end) state.end = state.start; renderStep(); };
      dTo.onchange = () => { state.end = dTo.value || today; if (state.end < state.start) state.start = state.end; renderStep(); };
      box.append(h('div', { class: 'ch-wiz-dates' }, h('label', { class: 'ch-wiz-date-card' }, h('small', { text: 'З дати' }), dFrom), h('label', { class: 'ch-wiz-date-card' }, h('small', { text: 'По дату' }), dTo)));
      const inRange = state.allDates.filter(x => x.date >= state.start && x.date <= state.end);
      const entriesEst = inRange.reduce((s, d) => s + (d.count || 0), 0);
      box.append(h('div', { class: 'ch-wiz-summary' }, h('b', { text: fmtChPeriod(state.start, state.end) }), h('span', { text: state.allDates.length ? (inRange.length ? `Знайдено днів: ${inRange.length}${entriesEst ? ` · приблизно записів: ${entriesEst}` : ''}` : 'За цей період ще немає збережених записів.') : 'Завантаження статистики архіву…' })));
      body.append(box);
    };

    // хронологію розділу складаємо один раз для обраних дат: повернулися до цього кроку — вона така сама й на тому самому місці
    let line = null;
    const renderStep2 = () => {
      const note = (...kids) => body.append(h('div', { class: 'ch-wiz-pane' }, h('h2', { class: 'ch-wiz-h', text: 'Хронологія розділу' }), ...kids));
      if (state.loadingRange) { note(h('div', { class: 'ch-wiz-load' }, h('span', { class: 'spinner' }), h('span', { text: 'Завантажую записи періоду…' }))); return; }
      if (!state.daysData.length) { note(h('p', { class: 'empty', text: 'У вибраному періоді немає записів. Повернися назад і обери інші дати.' })); return; }
      const key = state.daysData;
      if (!line || line.key !== key) { if (line) line.end(); line = Object.assign(chapterDays(dr, body, updateChrome), { key, y: 0 }); }
      note(h('p', { class: 'ch-wiz-sub', text: 'Ось усе за ці дні. Дай дню заголовок, а зайве прибери через «⋯».' }), line.box);
      body.scrollTop = line.y; line.more();
    };

    const renderStep3 = () => {
      const box = h('div', { class: 'ch-wiz-pane' });
      const photos = selectedPhotos();
      const cov = state.style.cover !== 'minimal' ? photos.find(p => p.path === state.coverPath) : null;
      // про обкладинку пишемо, лише коли вона є на екрані (2.10.4)
      box.append(h('h2', { class: 'ch-wiz-h', text: 'Назва та оформлення' }), h('p', { class: 'ch-wiz-sub', text: cov ? 'Обери фото для обкладинки й дай розділу назву.'
        : photos.length ? 'Дай розділу назву, обери фото для обкладинки й тему.' : 'Дай розділу назву й обери тему. У ньому немає фото, тож він буде без обкладинки.' }));

      // обкладинка одного формату, така, якою буде на сторінці (2.22.0). Торкнулися — вибір фото й зони пальцем (crop.js)
      let face = null;
      const when = chRange(dr.preview()), wordsNow = () => ({ title: state.title.trim(), sub: state.subtitle.trim(), when });
      if (cov) {
        face = window.CSCrop.face(wordsNow());
        const go = h('span', { class: 'ch-wiz-cov-do' }), btn = h('button', { type: 'button', class: 'ch-wiz-cov', 'aria-label': 'Вибрати, що видно на обкладинці',
          onclick: () => { const w_ = wordsNow(); pickCover({ title: w_.title, subtitle: w_.sub, when: w_.when, coverPath: state.coverPath, coverFocus: state.coverFocus }, photos, (path, focus) => { dr.setCover(path, focus); renderStep(); }); } }, face.node, go);
        go.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v14h14M3 7h14v14"/></svg>'; go.append('Вибрати, що видно на обкладинці');
        coverBlob(cov, true).then(b => window.CSCrop.picture(b)).then(im => { keep(im._u); if (btn.isConnected) face.show(im, chFocus(state.coverFocus)); }).catch(() => { go.textContent = 'Фото не завантажилося. Перевір інтернет'; });
        box.append(btn);
      }

      if (photos.length > 1 || (photos.length && !cov)) {
        const strip = h('div', { class: 'ch-wiz-cov-strip' });
        photos.slice(0, 24).forEach(p => {
          const on = !!cov && state.coverPath === p.path;
          const b = h('button', { type: 'button', class: 'ch-wiz-cov-thumb' + (on ? ' on' : ''), 'aria-label': 'Це фото — на обкладинку', onclick: () => { if (on) return; dr.setCover(p.path); renderStep(); } });
          const im = h('img', { alt: '', loading: 'lazy' });
          coverBlob(p, true).then(bl => { im.src = keep(URL.createObjectURL(bl)); }).catch(() => {});
          b.append(im); strip.append(b);
        });
        box.append(strip);
      }

      const tInp = h('input', { type: 'text', class: 'ch-wiz-inp', placeholder: 'Наприклад, Літо 2026', value: state.title });
      const sInp = h('input', { type: 'text', class: 'ch-wiz-inp', placeholder: 'Підзаголовок (необов’язково)', value: state.subtitle });
      const iInp = h('textarea', { class: 'ch-wiz-inp ch-wiz-ta', rows: '3', placeholder: 'Кілька слів перед початком (необов’язково)' }); iInp.value = state.style.intro || '';
      tInp.oninput = () => { state.title = tInp.value; if (face) face.words(wordsNow()); updateChrome(); };
      sInp.oninput = () => { state.subtitle = sInp.value; if (face) face.words(wordsNow()); };
      iInp.oninput = () => { state.style.intro = iInp.value; };
      box.append(h('div', { class: 'ch-wiz-fields' },
        h('label', { class: 'ch-wiz-fl' }, h('small', { text: 'Назва' }), tInp),
        h('label', { class: 'ch-wiz-fl' }, h('small', { text: 'Підзаголовок' }), sInp),
        h('label', { class: 'ch-wiz-fl' }, h('small', { text: 'Вступ від автора' }), iInp)
      ));

      const thGrid = h('div', { class: 'ch-wiz-themes' });
      Object.entries(CH_THEMES).forEach(([k, info]) => {
        thGrid.append(h('button', { type: 'button', class: 'ch-wiz-thcard ' + info.cls + (state.style.theme === k ? ' on' : ''), onclick: () => { state.style.theme = k; renderStep(); } }, h('b', { text: info.label }), h('small', { text: info.desc })));
      });
      box.append(h('div', { class: 'ch-wiz-fl ch-wiz-gap' }, h('small', { text: 'Тема' }), thGrid));

      // вибору розкладки фото поки немає: завжди «Ритмічні ряди» (2.8.0)

      body.append(box); if (face) face.fit();
    };

    const renderStep4 = () => {
      const filtered = buildFilteredDays();
      const nv = hasPc() && !pcDrive() ? chPcOnlyVideos(filtered.days) : 0;
      if (nv) body.append(h('div', { class: 'ch-full ch-full-wiz wait' },
        h('b', { class: 'ch-full-t', text: 'Повна версія збереться на комп’ютері' }),
        h('small', { class: 'ch-full-n', text: `${chOrigText(nv)} Коли на комп’ютері буде відкрита програма Rozdily, вона сама збере повну версію з оригіналами. Тут, у списку розділів, буде видно, коли вона готова.`
          + (cloud.state && Number(cloud.state().pending) > 0 ? ` Спершу цей телефон надішле свої нові файли (${Number(cloud.state().pending)}): не закривай Rozdily, доки вони не надішлються.` : '') })));
      body.classList.add('ch-wiz-body-frame');  // попередній перегляд — сторінка глави на всю висоту, гортається сама
      const ch = dr.preview(); body.append(h('div', { class: 'ch-wiz-preview-wrap' }, buildChapterReader(ch)));
      if (!existing) { const m = made = makingOf(ch); if (m) setTimeout(() => window.CSMake.warm(m), 1200); }
    };

    const renderStep = () => {
      if (line && line.box.isConnected) line.y = body.scrollTop;
      unmake(); pauseOtherVideos(null); body.textContent = ''; body.scrollTop = 0; body.classList.remove('ch-wiz-body-frame');
      if (state.step === 1) renderStep1();
      else if (state.step === 2) renderStep2();
      else if (state.step === 3) renderStep3();
      else renderStep4();
      updateChrome();
    };
    renderStep();
  }

  /* видалення глави — свідома дія: «⋯» → «Видалити» → питання. hide — прибрати її з екрана одразу, не чекаючи Drive */
  async function askDeleteChapter(ch, hide) {
    if (!await sure(`Видалити розділ «${ch.title}»? Записи в архіві залишаться.`)) return;
    const done = cloud.deleteLocalChapter(ch.id);  // телефон одразу запам’ятовує видалення, тож повернутися вона вже не може
    // посилання на видалений розділ теж закриваємо; якщо зараз не вийшло (немає зв’язку) — закриється, коли знову відкриють «Розділи»
    if (linkBase() && cloud.isSignedIn()) closeLink(ch.id).catch(() => {});
    if (hide) hide();
    await done.catch(() => {});
    drawChapters();
  }
  /* Поки немає жодного розділу: приклад і чотири кроки (2.15.0, макет «Понятный старт 25.12.2026»). Перший крок зроблено, щойно в
     архіві є записи; до того кнопка веде не в порожній майстер, а до першого запису. Те саме показує «Як зібрати розділ» у
     Налаштуваннях: done — що зробити перед дією (закрити вікно) */
  const GUIDE = [['Додавай записи', 'Фото, відео, голос, кілька слів'], ['Обери період', 'Тиждень, місяць або свої дати'],
    ['Обери вигляд', 'Обкладинка, назва й тема'], ['Поділися посиланням', 'Близькі відкриють розділ без входу']];
  const hasEntries = async () => tlDates.length > 0 || cloud.listDates().then(r => (r.dates || []).length > 0).catch(() => false);  // Хронологія вже намальована — питати Google не треба
  const newChapter = async done => { const any = await hasEntries(); if (done) done(); if (any) editOrCreateChapter(null); else a.openComposer(); };
  function guide(has, title, done) {
    return h('div', { class: 'guide' },
      h('div', { class: 'guide-pic' }, h('img', { src: 'start-sample.jpg', width: '1200', height: '630', alt: 'Приклад розділу: «Тиждень у Карпатах»' }), h('span', { text: 'Приклад' })),
      title ? h('h2', { text: title }) : null,
      h('ol', { class: 'guide-steps' }, GUIDE.map(([t, d], i) => h('li', { class: has && !i ? 'done' : '' }, h('i', { 'aria-hidden': 'true', text: has && !i ? '✓' : String(i + 1) }), h('div', {}, h('b', { text: t }), h('small', { text: d }))))),
      h('button', { class: 'primary', type: 'button', text: has ? 'Створити розділ' : 'Додати перший запис', onclick: () => newChapter(done) }));
  }
  let chFullTimer = 0, chGen = 0, bare = false;  // bare — на екрані підказка «Додати перший запис»
  if (window.ResizeObserver) new ResizeObserver(() => { if (!big()) window.CSCards.fit(a.chaptersRoot); }).observe(a.chaptersRoot);  // вкладку відкрили чи телефон повернули
  async function drawChapters() {
    clearTimeout(chFullTimer);
    const gen = ++chGen;
    const w = big(), root = w ? w.shelf() : a.chaptersRoot;
    const [cloudList, localList, builds, links] = await Promise.all([cloud.listChapters(), cloud.listLocalChapters(),
      cloud.getChapterBuilds ? cloud.getChapterBuilds() : Promise.resolve({}), w && linkBase() && cloud.isSignedIn() ? cloud.getLinks().catch(() => ({})) : {}]);
    const all = cloudList.concat(localList), has = all.length ? true : await hasEntries();
    if (gen !== chGen || w !== big()) return;  // список уже малюють заново
    bare = !has;
    if (!all.length) { root.replaceChildren(guide(has, 'Збери свій перший розділ')); return; }
    const top = w ? null : h('div', { class: 'ch-top' }, h('p', { text: `${all.length} ${chPlural(all.length, ['розділ', 'розділи', 'розділів'])}` }));  // новий розділ — кнопка «+» (2.26.0)
    const grid = w ? [] : h('div', { class: 'ch-grid' });
    const fulls = [];
    all.forEach(ch => {
      let fullEl = null;
      if (ch.source !== 'cloud' && ch.full && hasPc()) {
        fullEl = h('div', { class: 'ch-full' });
        const retry = async () => {
          fullEl.querySelectorAll('button').forEach(b => { b.disabled = true; });
          await cloud.saveLocalChapter(Object.assign({}, ch, { full: { rev: Date.now(), videos: ch.full.videos || chPcOnlyVideos(ch.days) } }));
          drawChapters();
        };
        chPaintFull(fullEl, ch, builds, retry);
        fulls.push([fullEl, ch, retry]);
      }
      if (w) { const l = links[ch.id]; grid.push(w.card(ch, { link: !!(l && l.id && !l.closing), full: fullEl })); return; }
      const n = ch.count || (ch.days || []).reduce((s, d) => s + d.entries.length, 0), own = ch.source !== 'cloud';
      // пишемо про Google Drive, лише коли щось не так
      const note = !own || ch.syncState === 'synced' ? '' : ch.syncState === 'quota_full' ? 'У Google Drive немає місця: розділ лише на цьому телефоні' : 'Ще не в Google Drive';
      const face = chFace(ch, 'tall', box => viewChapter(ch, box));
      const share = h('button', { type: 'button', 'aria-label': 'Поділитися', title: 'Поділитися', onclick: () => shareSheet(ch) });
      share.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4M8 7.5l4-4 4 4M6 11.5v7A1.5 1.5 0 0 0 7.5 20h9a1.5 1.5 0 0 0 1.500-1.500v-7"/></svg>';
      face.append(h('span', { class: 'gc-cnt', text: `${n} ${chPlural(n, ['запис', 'записи', 'записів'])}` }), h('div', { class: 'gc-bts' }, share,
        own ? moreMenu('Дії з розділом', [['Змінити', () => editOrCreateChapter(ch)], ['Видалити', () => askDeleteChapter(ch, () => card.remove()), 'danger']]) : null));
      const card = h('article', { class: 'ch-card', 'data-c': ch.id }, face, note ? h('p', { class: 'gc-note', text: note }) : null, fullEl);
      grid.append(card);
    });
    if (w) root.replaceChildren(...grid); else { root.replaceChildren(top, grid); window.CSCards.fit(root); }
    // поки якась повна версія ще в дорозі, раз на 30 секунд перевіряємо стан від ПК (лише коли список глав на екрані)
    const pending = () => fulls.some(([el]) => !el.hidden && el.dataset.final !== '1');
    const poll = () => {
      chFullTimer = setTimeout(async () => {
        if (!fulls.length || !fulls[0][0].isConnected) return;
        if (document.visibilityState === 'visible' && root.offsetParent !== null) {
          const nb = await cloud.getChapterBuilds({ force: true });
          if (!fulls[0][0].isConnected) return;
          fulls.forEach(([el, ch, retry]) => chPaintFull(el, ch, nb, retry));
        }
        if (pending()) poll();
      }, 30000);
    };
    if (pending()) poll();
    checkLinks(all);  // посилання на розділи: закрити видалені, оновити ті, де бракувало файлів
  }

  /* ---------- Pull-to-refresh на Хронології ---------- */
  let ptrStartY = 0, ptrDy = 0, ptrActive = false, ptrBusy = false;
  const ptrBar = h('div', { class: 'ptr-bar', hidden: true }, h('span', { class: 'spinner', 'aria-label': 'Оновлення' }));
  const tabArch = document.querySelector('#tab-arch');
  if (tabArch && a.timeline) {
    a.timeline.parentNode.insertBefore(ptrBar, a.timeline);
    const resetPtr = () => {
      ptrActive = false;
      ptrDy = 0;
      ptrBar.style.height = '';
      ptrBar.style.opacity = '';
      if (!ptrBusy) ptrBar.hidden = true;
    };
    const hasOpenOverlay = ev => {
      if (document.body.classList.contains('lb-open') || document.body.classList.contains('sheet-open')) return true;
      if (document.querySelector('.sheet:not([hidden])')) return true;
      if (ev && ev.target && ev.target.closest && ev.target.closest('.sheet, #lightbox')) return true;
      return false;
    };
    window.addEventListener('touchstart', ev => {
      if (ptrBusy || big() || mode !== 'timeline' || a.timeline.hidden || tabArch.hidden) return;
      if (hasOpenOverlay(ev)) { resetPtr(); return; }
      if (window.scrollY > 2 || ev.touches.length !== 1) return;
      ptrStartY = ev.touches[0].clientY;
      ptrDy = 0;
      ptrActive = true;
    }, { passive: true });
    window.addEventListener('touchmove', ev => {
      if (!ptrActive || ptrBusy || ev.touches.length !== 1) return;
      if (hasOpenOverlay(ev)) { resetPtr(); return; }
      const dy = ev.touches[0].clientY - ptrStartY;
      if (dy <= 0 || window.scrollY > 2) {
        if (dy < -10) resetPtr();
        return;
      }
      ptrDy = Math.min(82, dy * 0.48);
      if (ptrDy > 8) {
        ptrBar.hidden = false;
        ptrBar.style.height = ptrDy + 'px';
        ptrBar.style.opacity = String(Math.min(1, ptrDy / 48));
      }
    }, { passive: true });
    window.addEventListener('touchend', async () => {
      if (!ptrActive || ptrBusy) return;
      const shouldRefresh = ptrDy >= 52;
      ptrActive = false;
      if (!shouldRefresh) { resetPtr(); return; }
      ptrBusy = true;
      ptrBar.hidden = false;
      ptrBar.style.height = '52px';
      ptrBar.style.opacity = '1';
      try {
        await cloud.refresh();
        tlDirty = true;
        await drawTimeline(true);
      } catch (e) {} finally {
        ptrBusy = false;
        resetPtr();
      }
    }, { passive: true });
    window.addEventListener('touchcancel', resetPtr, { passive: true });
  }

  /* набір для wide.js (2.17.0): те, що на комп’ютері працює так само, як на телефоні */
  const signedOut = () => { const c = cloud.state ? cloud.state() : {}; return c.status === 'signed_out' || (c.status === 'signing_in' && !(cloud.hasSession && cloud.hasSession())); };
  if (window.CSWide) W = window.CSWide.mount({
    cloud, app: a.app, onTimeline: a.onTimeline, isoDay, pad, CH_MONTHS, CH_MONTHS_N, CH_WEEKDAYS, CH_THEMES, CH_V, chPlural, fmtSec, isDeletedLocal, markDeletedLocal, hasPc, pcDrive,
    docs, isPoster, posterBlob, ownCover, filmItem: e => filmsOf(e).length ? [COVER_TXT, () => filmSheet(e)] : null, isVidPath, isVisual, isCircleMedia, textOf, lookOf, sentText, mediaEl, voicePlayerEl, transitMedia, readTlSnap, saveTlSnap, startBlock,
    linksOf, tubeLooks, dayFilms, chLinkifyHtml, escHtml, chUrls, chapterBodyHtml, chViewMedia, chViewLoader, chWhole, coverOf, coverBlob, chBig, chRange, chNormStyle, chFocus, chPcOnlyVideos, chOrigText, entryKey, kindOf, draftOf, chFace, chBox, chOpen, heroFirst, makingOf, birth, shareSheet, askDeleteChapter, drawChapters, signedOut,
    newChapter: () => newChapter(),
    hush: () => pauseOtherVideos(null), playing: () => voices.size > 0 || [...document.querySelectorAll('video,audio')].some(v => !v.paused),
    live: () => live,
    // вікно стало вузьким: показуємо звичайний вигляд
    phone: () => { tlDirty = true; if (live) setMode(mode); drawChapters().catch(() => {}); }
  });

  return {
    show: () => { live = true; const w = big(); if (w) w.show(); else setMode(mode); drawChapters(); },
    // що зараз відкрито: «Хронологія» чи «День» і який день (кнопка «+» додає запис саме в нього, 2.6.0)
    current: () => { const w = big(); return w ? w.current() : { mode, day: sel }; },
    invalidate: () => { tlDirty = true; },
    // вийшли з Google: знімків календаря в пам’яті не лишаємо (2.24.0)
    forget: () => { window.CSLinks.forget(); folders.clear(); calSig = ''; calGen++; dayGen++; cal.textContent = ''; day.textContent = ''; },
    syncQuiet: () => { const w = big(); return w ? w.syncQuiet() : syncTimelineQuiet(false); },
    refresh: async () => {
      tlDirty = true;
      const w = big();
      if (w) await w.refresh();
      else if (mode === 'timeline') await drawTimeline(true);
      else { await drawCal(true); await drawDay(true); }
      await drawChapters();
    },
    openDay: (d, id) => { const w = big(); return w ? w.openDay(d, id) : openDayMode(d, id); },
    voice: m => voicePlayerEl(m, {}), hush: () => pauseOtherVideos(null),  // для нового запису (2.24.0)
    drawChapters, newChapter: () => newChapter(),  // кнопка «+» у вкладці «Розділи» (2.26.0)
    atChapters: () => { if (bare) drawChapters().catch(() => {}); },  // вкладку відкрили: записи могли з’явитися вже після того, як намалювали підказку
    // «Як зібрати розділ» у Налаштуваннях (2.15.0)
    guide: async done => guide(await hasEntries(), '', done)
  };
}
window.CSView = { mount };
})();
