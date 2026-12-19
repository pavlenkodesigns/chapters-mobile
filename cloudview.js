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

function mount(a) {
  const cloud = a.cloud, T = new Date(), today = isoDay(T);
  // чи підключалась уже програма на ПК до цього Drive. Хто поки працює тільки з телефона, тому написи про комп’ютер не показуємо
  const hasPc = () => !!(cloud.state && cloud.state().pc);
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
    return textOf(e).trim().length > LONG_CAP ? 'pub' : 'zam';
  }
  let mode = 'timeline'; // за замовчуванням: «Хронологія»
  let V = { y: T.getFullYear(), m: T.getMonth() + 1 }, sel = today, urls = [], focusId = null;

  const keep = u => { urls.push(u); return u; };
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
  const isVidPath = p => /\.(mp4|mov|webm|m4v|ogv)(\?|$)/i.test(p || '');
  const vidPick = pm => pm.full || pm.lite || (isVidPath(pm.view) ? pm.view : '');
  /* Файл запису, який ще не обробив ПК, беремо з transit/ у Google Drive. Коли ПК його обробить, звідти файл зникає:
     тоді беремо копію, яку зібрав ПК (pick обирає її шлях). Так працюють і розділи, зібрані з таких записів */
  async function transitMedia(m, e, pick, opt) {
    try { return await cloud.getMedia(m.transit, opt); }
    catch (err) {
      if (!err || err.code !== 'notfound' || !cloud.processedMedia) throw err;
      const pm = await cloud.processedMedia(e.date, e.id, m.id).catch(() => null);
      const p = pm && pick(pm);
      if (!p) throw err;
      return cloud.getMedia(p, opt);
    }
  }

  function voicePlayerEl(m, e) {
    const speeds = [1, 1.2, 1.5, 2];
    let spIdx = 0, audio = null, loading = false, dur = m.duration || 0;
    const box = h('div', { class: 'vp' });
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
    const timeEl = h('div', { class: 'vp-time', text: dur ? `0:00 / ${fmtSec(dur)}` : '0:00' });
    const spdBtn = h('button', { class: 'vp-spd', type: 'button', text: '1×' });
    const mid = h('div', { class: 'vp-mid' }, wave, timeEl);
    box.append(playBtn, mid, spdBtn);

    const paint = () => {
      const cur = audio ? audio.currentTime : 0;
      const total = (audio && isFinite(audio.duration) && audio.duration > 0) ? audio.duration : dur;
      const frac = total > 0 ? Math.min(1, Math.max(0, cur / total)) : 0;
      const activeCount = Math.round(frac * bars.length);
      bars.forEach((b, i) => b.classList.toggle('on', i < activeCount));
      timeEl.textContent = total > 0 ? `${fmtSec(cur)} / ${fmtSec(total)}` : fmtSec(cur);
    };

    const ensureAudio = async () => {
      if (audio) return audio;
      if (loading) return null;
      loading = true; playBtn.disabled = true;
      try {
        let src = '';
        if (m.blob) src = keep(URL.createObjectURL(m.blob));
        else if (m.full) src = keep(URL.createObjectURL(await cloud.getMedia(m.full)));
        else if (m.transit) src = keep(URL.createObjectURL(await transitMedia(m, e, pm => pm.full)));
        else throw new Error('no-src');
        audio = new Audio(src);
        audio.playbackRate = speeds[spIdx];
        audio.addEventListener('loadedmetadata', paint);
        audio.addEventListener('timeupdate', paint);
        audio.addEventListener('ended', () => {
          playBtn.textContent = ''; playBtn.append(svgIcon(PLAY_D, 16));
          paint();
        });
        return audio;
      } finally {
        loading = false; playBtn.disabled = false;
      }
    };

    playBtn.onclick = async () => {
      try {
        const a = await ensureAudio();
        if (!a) return;
        if (a.paused) {
          await a.play();
          playBtn.textContent = ''; playBtn.append(svgIcon(PAUSE_D, 16));
        } else {
          a.pause();
          playBtn.textContent = ''; playBtn.append(svgIcon(PLAY_D, 16));
        }
      } catch (err) {
        timeEl.textContent = m.transit ? 'Спробуйте ще раз' : e.pending ? 'Очікує відправки' : 'Аудіо недоступне';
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
    if (m.thumb) {
      cloud.getMedia(m.thumb).then(b => {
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
        const srcPath = m.full || m.lite || (/\.(mp4|mov|webm|m4v|ogv)(\?|$)/i.test(m.view || '') ? m.view : '');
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

    if (!m.thumb && !isPoster(m.poster)) {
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
  const pauseOtherVideos = cur => document.querySelectorAll('video.cv-video').forEach(o => { if (o !== cur && !o.paused) { o.dataset.held = '1'; o.pause(); } });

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
      wrap.append(h('img', { alt: '', src: u, onclick: () => openLightbox(u, capText, orig) }));
      return wrap;
    }
    if (m.kind === 'video') {
      const stopEv = ev => ev.stopPropagation();
      const isVid = p => /\.(mp4|mov|webm|m4v|ogv)(\?|$)/i.test(p || ''), isImg = p => /\.(jpe?g|png|webp|gif)(\?|$)/i.test(p || '');
      // що грати: оригінал короткого відео (full) або легку версію довгого (lite); оригінали довгих відео — на ПК.
      // Запис, який ПК ще не обробив, — з transit/ у Google Drive
      const vidSrcPath = m.full || m.lite || (isVid(m.view) ? m.view : '') || m.transit || '';
      if (m.blob) {
        // запис ще не відправлено: відео лежить у самому телефоні
        const v = h('video', { class: 'cv-video' });
        v.controls = true; v.preload = 'metadata';
        v.onclick = stopEv; v.ontouchstart = stopEv;
        v.setAttribute('webkit-playsinline', '');
        v.setAttribute('playsinline', '');
        v.addEventListener('play', () => pauseOtherVideos(v));
        v.src = keep(URL.createObjectURL(m.blob));
        wrap.append(v);
        return wrap;
      }
      const thumbPath = (!compactMulti && isImg(m.view) ? m.view : '') || m.thumb || (isImg(m.view) ? m.view : '');
      // обкладинка, яку зробив сам телефон, коли людина додала відео (data:…): поки ПК не зробив свою
      const posterUrl = !thumbPath && isPoster(m.poster) ? m.poster : '';
      if (thumbPath || vidSrcPath) {
        // обкладинки немає зовсім: просте сіре поле. Порожня картинка без адреси на iPhone може не показатися зовсім
        const ph = thumbPath ? h('img', { alt: m.title || '', class: 'ph', loading: 'lazy' }) : posterUrl ? h('img', { alt: m.title || '', src: posterUrl }) : h('div', { class: 'vph' });
        wrap.append(ph);
        const loadPoster = thumbPath
          ? cloud.getMedia(thumbPath).then(b => {
              const u = keep(URL.createObjectURL(b));
              ph.src = u; ph.classList.remove('ph');
              return u;
            }).catch(() => '')
          : Promise.resolve(posterUrl);
        if (vidSrcPath) {
          // Відео з хмари вантажимо лише після дотику: легка версія важить десятки МБ, а день може мати кілька відео.
          // Обкладинка — звичайна картинка поверх плеєра; прибираємо її самі, щойно відео справді заграло.
          // Вбудовану обкладинку плеєра (poster) не ставимо: на iPhone вона інколи лишається поверх відео, яке вже грає.
          const badge = h('span', { class: 'vplay', 'aria-label': 'Відтворити відео' }, svgIcon(PLAY_D, 26));
          wrap.classList.add('vpost'); wrap.append(badge);
          let v = null, state = 'idle'; // idle → loading → ready (iPhone чекає ще одного дотику) → shown
          const playIcon = () => { badge.classList.remove('loading'); badge.replaceChildren(svgIcon(PLAY_D, 26)); };
          const reveal = vv => {
            if (v !== vv || state === 'shown') return;
            state = 'shown';
            // плеєр не чіпаємо (не переставляємо), прибираємо лише обкладинку й кнопку
            [...wrap.children].forEach(c => { if (c !== vv) c.remove(); });
            wrap.classList.remove('vpost', 'vload');
            vv.controls = true;
          };
          const fail = text => {
            if (v) { v.remove(); v = null; }
            state = 'idle';
            wrap.classList.remove('vload');
            playIcon();
            if (text) wrap.append(h('div', { class: 'cnote', text }));
          };
          const start = vv => {
            let p = null;
            try { p = vv.play(); } catch (err) {}
            if (p && p.catch) p.catch(() => {
              // iPhone не дав запустити відео без нового дотику: знову показуємо ▶, наступний дотик запустить його одразу
              if (v === vv && vv.paused && state === 'loading') { state = 'ready'; playIcon(); }
            });
          };
          wrap.onclick = async ev => {
            ev.stopPropagation();
            if (state === 'ready') { start(v); return; }
            if (state === 'loading') {
              // повторний дотик, поки відео вантажиться: саме воно заграє після завантаження
              delete v.dataset.held;
              try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (err) {}
              return;
            }
            if (state !== 'idle') return;
            state = 'loading';
            const note = wrap.querySelector('.cnote'); if (note) note.remove();
            // Плеєр одразу ставимо на сторінку під обкладинку і запускаємо ще під час дотику:
            // тоді iPhone дозволить грати зі звуком, коли відео завантажиться
            const vv = v = h('video', { class: 'cv-video' });
            vv.setAttribute('playsinline', ''); vv.setAttribute('webkit-playsinline', '');
            vv.preload = 'auto';
            vv.style.aspectRatio = ph.naturalWidth && ph.naturalHeight ? `${ph.naturalWidth} / ${ph.naturalHeight}` : (m.w && m.h ? `${m.w} / ${m.h}` : '16 / 9');
            vv.onclick = stopEv; vv.ontouchstart = stopEv;
            vv.addEventListener('play', () => pauseOtherVideos(vv));
            vv.addEventListener('loadedmetadata', () => { if (vv.videoWidth && vv.videoHeight) vv.style.aspectRatio = `${vv.videoWidth} / ${vv.videoHeight}`; });
            vv.addEventListener('playing', () => {
              if (v !== vv || state === 'shown') return;
              // обкладинку прибираємо, коли на екрані вже є перший кадр відео
              if (vv.requestVideoFrameCallback) { vv.requestVideoFrameCallback(() => reveal(vv)); setTimeout(() => reveal(vv), 500); }
              else reveal(vv);
            });
            vv.addEventListener('timeupdate', () => { if (vv.currentTime > 0.3 && !vv.paused) reveal(vv); });
            vv.addEventListener('error', () => { if (v === vv && vv.getAttribute('src') && state !== 'shown') fail('Не вдалося відтворити відео на цьому пристрої.'); });
            wrap.classList.add('vload');
            wrap.prepend(vv);
            try { const p0 = vv.play(); if (p0 && p0.catch) p0.catch(() => {}); } catch (err) {}
            const lbl = h('b', { text: '0%' });
            badge.replaceChildren(lbl); badge.classList.add('loading');
            try {
              const vOpt = { noCache: true, onProgress: (got, total) => {
                lbl.textContent = total ? Math.min(99, Math.floor(got / total * 100)) + '%' : (got / 1048576).toFixed(0) + ' МБ';
              } };
              let b = vidSrcPath === m.transit ? await transitMedia(m, e, vidPick, vOpt) : await cloud.getMedia(vidSrcPath, vOpt);
              if (v !== vv) return;
              if (!wrap.isConnected) { fail(''); return; } // запис уже закрили: не вмикаємо відео, якого не видно
              if (!/^video\//i.test(b.type || '')) b = new Blob([b], { type: /\.mov(\?|$)/i.test(vidSrcPath) ? 'video/quicktime' : 'video/mp4' });
              vv.src = keep(URL.createObjectURL(b));
              if (vv.dataset.held) { state = 'ready'; playIcon(); return; } // поки вантажилось, увімкнули інше відео
              start(vv);
            } catch (err) {
              if (v === vv) fail('Не вдалося завантажити відео. Торкніться ще раз.');
            }
          };
        } else {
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
          img.onclick = () => openLightbox(u, capText, m.full);
        }).catch(() => img.replaceWith(h('div', { class: 'cnote', text: 'Превʼю недоступне' })));
      } else if (isPoster(m.poster)) {
        // фото, якого ПК ще не обробив, з іншого пристрою (2.5.0): маленька копія від телефона, оригінал на весь екран — із Google Drive
        const orig = m.transit ? () => transitMedia(m, e, pm => pm.full || pm.view, { noCache: true }) : null;
        wrap.append(h('img', { alt: m.title || '', src: m.poster, onclick: () => openLightbox(m.poster, capText, orig) }));
      } else if (m.transit) {
        // такий самий запис, але від старої версії, без маленької копії: оригінал качаємо лише на дотик, щоб не тягнути мегабайти
        const btn = h('button', { class: 'cnote cphoto', type: 'button', text: 'Фото · натисніть, щоб відкрити' });
        btn.onclick = () => {
          if (btn.disabled) return;
          btn.disabled = true; btn.textContent = 'Фото · завантажую…';
          transitMedia(m, e, pm => pm.view || pm.full, { noCache: true }).then(b => {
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
      if (m.blob || m.full || m.transit) {
        wrap.append(voicePlayerEl(m, e));
      } else {
        wrap.append(h('div', { class: 'cnote', text: 'Аудіо: ' + (m.title || m.name) + (e.pending ? '' : ' (на ПК)') }));
      }
    } else {
      wrap.append(h('div', { class: 'cnote', text: 'Файл: ' + (m.title || m.name) }));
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
  // повний текст (нотатка, публікація): довгий згортається, дотик розгортає
  function textBlock(txt) {
    const el = h('div', { class: 'ctx', text: txt });
    requestAnimationFrame(() => {
      if (el.scrollHeight > 142) {
        el.classList.add('ctx-clamp');
        el.onclick = ev => { ev.stopPropagation(); el.classList.toggle('ctx-expanded'); };
      }
    });
    return el;
  }
  // підпис замітки: дрібний і неяскравий, до трьох рядків; дотик показує весь
  function capBlock(txt) {
    const el = h('div', { class: 'ccap ccap-clamp', text: txt });
    el.onclick = ev => { ev.stopPropagation(); el.classList.toggle('ccap-expanded'); };
    return el;
  }

  function entryEl(e, onMutate) {
    const look = lookOf(e), ms = e.media || [];
    const vis = ms.filter(m => isVisual(m, e)), rest = ms.filter(m => !isVisual(m, e));
    const el = h('article', { class: 'cen look-' + look + (vis.length ? ' media-first' : '') + (e.id === focusId ? ' focus' : '') });
    const body = h('div', { class: 'cbody' });
    const txt = textOf(e);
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
    (e.links || []).forEach(l => {
      if (/^https?:\/\//.test(l.url)) body.append(h('a', { class: 'clnk', href: l.url, target: '_blank', rel: 'noopener noreferrer', text: l.title || l.url }));
    });

    // «чекає на ПК» — лише коли програма на ПК уже підключена. Хто поки працює тільки з телефона, у того запис просто лежить у Google Drive
    const sentLabel = cloud.state && cloud.state().pc ? 'надіслано, чекає на ПК' : '';
    const pLabel = e.pending === 'queued' ? 'очікує відправки' : e.pending === 'sending' ? 'надсилається' : e.pending === 'sent' ? sentLabel : e.pending === 'failed' ? 'помилка відправки' : '';
    const meta = [e.time ? e.time.slice(0, 5) : '', e.private ? '🔒' : '', pLabel].filter(Boolean).join(' · ');
    const act = h('div', { class: 'cact', hidden: true });
    const menu = h('div', { class: 'more-menu', hidden: true },
      h('button', { type: 'button', text: 'Змінити', onclick: () => { menu.hidden = true; editEntryInline(e, body, act, onMutate); } }),
      h('button', { class: 'danger', type: 'button', text: 'Видалити', onclick: async () => { menu.hidden = true; if (!confirm(hasPc() ? 'Видалити запис? На ПК він піде в кошик.' : 'Видалити запис?')) return; markDeletedLocal(e.id); await cloud.deleteEntry(e); onMutate(); } })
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
      h('div', { class: 'cmeta', text: meta }),
      h('div', { class: 'more-wrap' }, moreBtn, menu)
    );
    el.append(topRow, body, act);
    return el;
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
    const dayBox = h('section', { class: 'tl-day' },
      h('div', { class: 'tl-dh' },
        h('button', {
          class: 'tl-date-btn',
          type: 'button',
          text: dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', weekday: 'short' }),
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
    const ePart = (dayDocs || []).map(d => (d.entries || []).map(e => `${e.id}:${e.updated_at || ''}:${e.pending || ''}`).join(';')).join('|');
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

  async function drawTimeline(force) {
    const gen = ++tlGen; tlDrawing++;
    try { await drawTimelineNow(force, gen); } finally { tlDrawing--; }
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
      a.timeline.append(h('p', { class: 'empty', text: ld.error ? ld.error.msg : 'В архіві ще немає записів. Натисніть «+», щоб додати перший спогад.' }));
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
      }
    } finally {
      quietBusy = false;
      if (quietAgain) { quietAgain = false; syncTimelineQuiet(false); }
    }
  }

  /* ---------- 2. ДЕНЬ (календар + перехід між сусідніми днями) ---------- */
  const cal = h('div', { class: 'ccal' }), day = h('div', { class: 'cday' });
  a.archive.textContent = ''; a.archive.append(cal, day);

  async function drawCal(force) {
    const r = await cloud.listMonth(V.y, V.m, { force });
    const first = (new Date(V.y, V.m - 1, 1).getDay() + 6) % 7, n = new Date(V.y, V.m, 0).getDate(), cells = [];
    ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'].forEach(x => cells.push(h('span', { class: 'wd', text: x })));
    for (let i = 0; i < first; i++) cells.push(h('span'));
    for (let d = 1; d <= n; d++) {
      const k = `${V.y}-${pad(V.m)}-${pad(d)}`;
      cells.push(h('button', {
        type: 'button',
        class: 'cd' + (r.days[d] ? ' has' : '') + (k === sel ? ' sel' : '') + (k === today ? ' now' : ''),
        'aria-label': `${d} ${MN[V.m - 1]}${r.days[d] ? ', записів: ' + r.days[d] : ''}`,
        text: String(d),
        onclick: () => { sel = k; focusId = null; drawCal(); drawDay(); }
      }));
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
  }

  async function drawDay(force) {
    freeUrls();
    const d = await cloud.getDay(sel, { force }), dt = new Date(sel + 'T12:00');
    day.textContent = '';
    day.append(
      h('div', { class: 'dhead' },
        h('div', {}, h('b', { text: dt.toLocaleDateString('uk-UA', { weekday: 'long' }) }), h('div', { class: 'dsub', text: dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' }) })),
        // у майбутні дні записів не додаємо (2.6.0)
        sel <= isoDay(new Date()) ? h('button', { class: 'chip', type: 'button', text: 'Додати в цей день', onclick: () => a.openComposer(sel) }) : null
      )
    );
    const dayEntries = (d.entries || []).filter(e => !isDeletedLocal(e.id));
    if (d.stale) day.append(h('p', { class: 'cnote', text: 'Показано збережену копію, свіжих даних немає.' }));
    if (d.error && !dayEntries.length && !d.stale) day.append(h('p', { class: 'cnote', text: d.error.msg }));
    if (!dayEntries.length && !d.error) day.append(h('p', { class: 'empty', text: 'У цей день записів немає.' }));
    dayEntries.forEach(e => day.append(entryEl(e, () => { tlDirty = true; drawDay(); })));
    const f = day.querySelector('.focus'); if (f && f.scrollIntoView) f.scrollIntoView({ block: 'center' });
  }

  function setMode(m) {
    mode = m;
    a.modes.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    a.timeline.hidden = m !== 'timeline';
    a.archive.hidden = m !== 'day';
    if (m === 'timeline') {
      if (!tlLoaded || tlDirty) drawTimeline(false);
    } else {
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
  const q = h('input', { type: 'search', placeholder: 'Текст, назва, дата (напр. 2025-03 або березень)', enterkeyhint: 'search', 'aria-label': 'Пошук по архіву' });
  const res = h('div', { class: 'cres' });
  a.searchRoot.textContent = '';
  a.searchRoot.append(h('div', { class: 'csearch' }, q), res);

  let st = 0;
  async function doSearch() {
    const text = q.value.trim(), id = ++st; res.textContent = '';
    if (!text) { res.append(h('p', { class: 'empty', text: 'Введіть слово, фразу, рік або місяць для пошуку по вашому архіву.' })); return; }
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

  /* ---------- 4. CHAPTERS (бібліотека глав) ---------- */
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
  const chLinkifyHtml = escaped => escaped.replace(/(https?:\/\/[^\s<]+)/g, m => {
    let u = m, tail = '';
    while (u && '.,;:!?)»'.includes(u[u.length - 1])) { tail = u[u.length - 1] + tail; u = u.slice(0, -1); }
    return `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>${tail}`;
  });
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
    const theme = ['auto', 'dark', 'light', 'paper'].includes(st.theme || (ch && ch.theme)) ? (st.theme || ch.theme) : 'auto';
    const cover = ['big', 'compact', 'minimal'].includes(st.cover) ? st.cover : 'big';
    const layout = ['rhythm', 'grid', 'masonry'].includes(st.layout) ? st.layout : 'rhythm';
    const intro = String(st.intro || (ch && ch.intro) || '');
    return { theme, cover, layout, intro };
  };
  const chFocusPair = f => {
    if (!f) return [50, 50];
    const rx = typeof f.x === 'number' ? (f.x <= 1 && f.y <= 1 ? f.x * 100 : f.x) : 50;
    const ry = typeof f.y === 'number' ? (f.x <= 1 && f.y <= 1 ? f.y * 100 : f.y) : 50;
    return [Math.max(0, Math.min(100, Math.round(rx))), Math.max(0, Math.min(100, Math.round(ry)))];
  };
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
    if (b && b.rev === ch.full.rev) {
      if (b.state === 'done') return { cls: 'ok', final: true, text: `Повна версія готова · ${chFmtSize(b.size || 0)}`,
        note: 'Лежить на комп’ютері, у папці Chapters поруч із програмою.' + (b.missing ? ` Не знайдено на комп’ютері файлів: ${b.missing}.` : '') };
      if (b.state === 'building') return { cls: 'busy', text: 'Повна версія: комп’ютер збирає…', note: 'Не вимикайте комп’ютер, поки збирання не закінчиться.' };
      if (b.state === 'waiting') return { cls: 'wait', text: 'Повна версія: чекає файли з телефона', note: 'Комп’ютер збере її, щойно отримає нові файли з цього телефона.' };
      if (b.state === 'error') {
        const msg = String(b.msg || '').trim();
        return { cls: 'err', final: true, retry: true, text: 'Повну версію не вдалося зібрати', note: msg ? msg.charAt(0).toUpperCase() + msg.slice(1) : '' };
      }
    }
    if (ch.syncState && ch.syncState !== 'synced') return { cls: 'wait', text: 'Повна версія: чекає синхронізації з Google Drive', note: 'Розділ ще не потрапив у Google Drive. Перевірте інтернет.' };
    return { cls: 'wait', text: 'Повна версія: чекає, поки увімкнеться комп’ютер',
      note: `${chOrigText(ch.full.videos || 0)} Коли на комп’ютері буде відкрита програма Chapters, вона сама збере повну версію.` };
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
    const sub = h('small', { class: 'ch-export-sub', text: 'Будь ласка, не закривайте сторінку' });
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

  /* Matches desktop chapters.py PAGE template 1:1 (themes, hero, intro, month/day editorial headers,
     rhythm/grid/masonry photo layouts, sticky bar + progress + TOC drawer, swipe lightbox) */
  async function buildStandaloneHtml(ch, onProgress) {
    const st = chNormStyle(ch);
    const [fx, fy] = chFocusPair(ch.coverFocus);
    const dayTitles = ch.dayTitles || {};
    const dayTexts = ch.dayTexts || {};
    let totalBytes = 0;
    const skipped = [];

    let totalTasks = ch.coverPath && st.cover !== 'minimal' ? 1 : 0;
    (ch.days || []).forEach(d => (d.entries || []).forEach(e => { totalTasks += (e.media || []).length; }));
    let doneTasks = 0;
    const tick = async (note) => {
      if (onProgress) onProgress(doneTasks, totalTasks, totalBytes, note);
      await new Promise(r => setTimeout(r, 0));
    };

    // e — запис, з якого файл: потрібен для файлів із transit/ (їх уже міг обробити ПК, тоді беремо його копію)
    const loadAndEmbed = async (m, label, allowThumbFallback, e) => {
      let blob = null, usedThumbOnly = false;
      try {
        if (m && m.blob) blob = m.blob;
        else if (m && typeof m === 'string') blob = await cloud.getMedia(m);
        else if (m) {
          if (m.kind === 'image') {
            const p = m.view || m.thumb;
            if (p) blob = await cloud.getMedia(p);
            else if (m.transit && e) {
              // фото з телефона, якого ПК ще не обробив, на іншому пристрої (2.5.0): оригінал із Google Drive, у файл — копія до 1280 точок
              const orig = await transitMedia(m, e, pm => pm.view || pm.full, { noCache: true }).catch(() => null);
              blob = orig && orig.size > 400 * 1024 && cloud.shrinkPhoto ? await cloud.shrinkPhoto(orig).catch(() => orig) : orig;
              if (!blob && isPoster(m.poster)) {
                totalBytes += Math.round(m.poster.length * 0.75);  // не вдалося завантажити: хоча б маленька копія з запису
                return { dataUrl: m.poster, usedThumbOnly: true, size: 0 };
              }
            }
          } else if (m.kind === 'video') {
            const vp = m.full || (m.view && /\.(mp4|mov|webm|m4v|ogv)(\?|$)/i.test(m.view) ? m.view : '');
            if (vp) {
              blob = await cloud.getMedia(vp).catch(() => null);
              if (blob && !/^video\//i.test(blob.type || '') && !/\.(mp4|mov|webm|m4v|ogv)$/i.test(vp)) blob = null;
            } else if (m.transit && e && !(m.size > MAX_EMBED_SINGLE) && !(totalBytes + (m.size || 0) > MAX_EMBED_TOTAL)) {
              // відео з телефона, яке ПК ще не обробив: оригінал лежить у Google Drive. Завеликі не качаємо — однаково не вмістяться
              blob = await transitMedia(m, e, vidPick, { noCache: true }).catch(() => null);
            }
            if (!blob && allowThumbFallback && m.thumb) {
              blob = await cloud.getMedia(m.thumb).catch(() => null);
              if (blob) usedThumbOnly = true;
            }
            if (!blob && allowThumbFallback && isPoster(m.poster)) {
              totalBytes += Math.round(m.poster.length * 0.75);  // обкладинка, яку зробив телефон, уже готова до вкладення
              return { dataUrl: m.poster, usedThumbOnly: true, size: 0 };
            }
          } else if (m.kind === 'audio') {
            const ap = m.full || m.view;
            if (ap) blob = await cloud.getMedia(ap);
            else if (m.transit && e) blob = await transitMedia(m, e, pm => pm.full, { noCache: true });  // голосове з телефона з Google Drive
          }
        }
      } catch (err) {
        skipped.push(`${label} (помилка завантаження)`);
        return null;
      }
      if (!blob) { skipped.push(`${label} (недоступно на пристрої)`); return null; }
      if (blob.size > MAX_EMBED_SINGLE) { skipped.push(`${label} (${fmtMb(blob.size)} — більше ліміту ${fmtMb(MAX_EMBED_SINGLE)})`); return null; }
      if (totalBytes + blob.size > MAX_EMBED_TOTAL) { skipped.push(`${label} (перевищено загальний ліміт ${fmtMb(MAX_EMBED_TOTAL)})`); return null; }
      try {
        const dataUrl = await blobToDataUrl(blob);
        totalBytes += blob.size;
        return { dataUrl, usedThumbOnly, size: blob.size };
      } catch (err) {
        skipped.push(`${label} (не вдалося закодувати)`);
        return null;
      }
    };

    let coverUrl = '';
    if (ch.coverPath && st.cover !== 'minimal') {
      const cRes = await loadAndEmbed(ch.coverPath, 'Обкладинка', false);
      doneTasks++;
      await tick();
      if (cRes && cRes.dataUrl) coverUrl = cRes.dataUrl;
    }

    const days = (ch.days || []).filter(d => d.entries && d.entries.length);
    const multiMonth = new Set(days.map(d => d.date.slice(0, 7))).size > 1;
    let lastMonth = '';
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
      const dtext = String(dayTexts[ds] || '').trim();
      parts.push(
        `<section class="day" id="d-${escHtml(ds)}"><header class="dh">`
        + `<div class="dnum">${dt.getDate()}</div>`
        + `<div class="dmeta"><b>${CH_MONTHS[dt.getMonth()]}</b>${CH_WEEKDAYS[dt.getDay()]}</div>`
        + (dtitle ? `<h2 class="dtt">${escHtml(dtitle)}</h2>` : '')
        + `</header>`
        + (dtext ? `<div class="dtx">${chLinkifyHtml(escHtml(dtext))}</div>` : '')
      );

      let gal = [];
      const flushGal = () => {
        if (!gal.length) return;
        const fig = (g, extra = '') => `<figure${extra}><img class="z" loading="lazy" alt="" src="${g.src}">${g.cap ? `<figcaption>${escHtml(g.cap)}</figcaption>` : ''}</figure>`;
        if (st.layout === 'grid') parts.push(`<div class="g-grid">${gal.map(g => fig(g)).join('')}</div>`);
        else if (st.layout === 'masonry') parts.push(`<div class="g-mas">${gal.map(g => fig(g)).join('')}</div>`);
        else {
          let i = 0;
          for (const n of chPlanRows(gal.map(g => g.ar))) {
            const row = gal.slice(i, i + n); i += n;
            if (n === 1) {
              const g = row[0], ar = Number(g.ar.toFixed(3));
              if (ar < 1.0) parts.push(`<div class="gr solo">${fig(g, ` style="--ar:${ar}"`)}</div>`);
              else parts.push(`<div class="gr hero1">${fig(g, ` style="--ar:${ar};--har:${Math.max(ar, 1.78)}"`)}</div>`);
            } else {
              parts.push(`<div class="gr">${row.map(g => fig(g, ` style="--ar:${Number(g.ar.toFixed(3))}"`)).join('')}</div>`);
            }
          }
        }
        gal = [];
      };

      // відео у файл глави: { html, thumbOnly } або null. Обкладинка — від ПК (thumb) або та, що зробив телефон
      const embedVideo = async (m, lbl, e, cls) => {
        let posterAttr = '';
        if (m.thumb) {
          try {
            const pb = await cloud.getMedia(m.thumb);
            if (pb && pb.size <= 3 * 1024 * 1024 && totalBytes + pb.size <= MAX_EMBED_TOTAL) {
              const pUrl = await blobToDataUrl(pb); totalBytes += pb.size; posterAttr = ` poster="${pUrl}"`;
            }
          } catch (_) {}
        }
        const r = await loadAndEmbed(m, lbl, true, e);
        if (!r) return null;
        if (r.usedThumbOnly) return { html: `<img class="z" loading="lazy" alt="" src="${r.dataUrl}">`, thumbOnly: true };
        // обкладинка від телефона (перевірена isPoster: без лапок, тож в атрибут кладемо як є)
        if (!posterAttr && isPoster(m.poster)) { posterAttr = ` poster="${m.poster}"`; totalBytes += Math.round(m.poster.length * 0.75); }
        return { html: `<video controls playsinline webkit-playsinline preload="metadata"${posterAttr} src="${r.dataUrl}"></video>`, thumbOnly: false };
      };
      const pcVideoNote = () => (hasPc() ? 'Відео (оригінал на ПК)' : 'Відео (завелике для цього файлу)');
      // типи записів (2.6.0): просто фото — у галерею глави (як обрано в оформленні); замітка — файл на всю ширину,
      // під ним короткий підпис; публікація — одним цілим: фото й відео (кілька гортаються вбік), під ними текст, під ним голосове
      for (const e of d.entries) {
        const ms = e.media || [], look = lookOf(e), txt = textOf(e).trim();
        if (look === 'text' || (!ms.length && look !== 'pub')) {
          flushGal();
          if (txt) parts.push(`<div class="note">${chLinkifyHtml(escHtml(txt))}</div>`);
          continue;
        }
        if (look === 'pub') {
          flushGal();
          const vis = [], auds = [], others = [];
          let thumbNote = false;
          for (const m of ms) {
            const lbl = m.name || m.title || m.kind || 'файл';
            if (isVisual(m, e)) {
              if (m.kind === 'image') {
                const r = await loadAndEmbed(m, lbl, false, e);
                if (r) vis.push(`<img class="z" loading="lazy" alt="" src="${r.dataUrl}">`);
              } else {
                const v = await embedVideo(m, lbl, e);
                if (v) { vis.push(v.html); if (v.thumbOnly) thumbNote = true; }
              }
            } else if (m.kind === 'audio') {
              const r = await loadAndEmbed(m, lbl, false, e);
              if (r) auds.push(`<div class="aud">${m.title ? `<span>${escHtml(m.title)}</span>` : ''}<audio controls preload="none" src="${r.dataUrl}"></audio></div>`);
            } else if (m.kind === 'video') {
              const v = await embedVideo(m, lbl, e);  // кружечок у публікації
              if (v) auds.push(v.thumbOnly ? `<div class="aud">${v.html}</div>` : `<figure class="vid-c">${v.html}</figure>`);
            } else {
              others.push(`<div class="aud"><span>📎 ${escHtml(lbl)}</span></div>`);
            }
            doneTasks++; await tick();
          }
          const links = (e.links || []).filter(l => /^https?:\/\//i.test(l.url || '')).map(l => {
            let host = l.url; try { host = new URL(l.url).host; } catch (_) {}
            return `<a class="lnk" href="${escHtml(l.url)}" target="_blank" rel="noopener noreferrer"><b>${escHtml(l.title || host)}</b><span>${escHtml(host)}</span></a>`;
          }).join('');
          const media = vis.length > 1
            ? `<div class="car"><div class="ctr">${vis.map(x => `<div class="cs">${x}</div>`).join('')}</div>`
              + (vis.length <= 10 ? `<div class="cdots">${vis.map((_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div>` : `<span class="cnum">1/${vis.length}</span>`)
              + `<button class="cb pv" type="button" aria-label="Попереднє">‹</button><button class="cb nx" type="button" aria-label="Наступне">›</button></div>`
            : vis.length ? `<div class="pone">${vis[0]}</div>` : '';
          parts.push(
            `<article class="post">`
            + media
            + (thumbNote ? `<p class="pnote">${escHtml(pcVideoNote())}</p>` : '')
            + (txt ? `<div class="ptx">${chLinkifyHtml(escHtml(txt))}</div>` : '')
            + auds.join('') + others.join('')
            + (links ? `<div class="plinks">${links}</div>` : '')
            + `</article>`
          );
          continue;
        }
        // замітка: один файл і підпис під ним
        const m = ms[0], lbl = m.name || m.title || m.kind || 'файл';
        const isCircle = isCircleMedia(m, e);
        if (m.kind === 'image') {
          const r = await loadAndEmbed(m, lbl, false, e);
          if (r && !txt) {
            const ar = (m.w && m.h) ? Math.max(0.35, Math.min(3.2, m.w / m.h)) : 1.5;
            gal.push({ src: r.dataUrl, ar, cap: '' });
          } else if (r) {
            flushGal();
            parts.push(`<figure class="zam"><img class="z" loading="lazy" alt="" src="${r.dataUrl}"><figcaption>${escHtml(txt)}</figcaption></figure>`);
          }
        } else {
          flushGal();
          const cap = txt || m.title || '';
          if (m.kind === 'video') {
            const v = await embedVideo(m, lbl, e);
            if (v && !v.thumbOnly) parts.push(`<figure class="${isCircle ? 'vid-c' : 'vid'}">${v.html}${cap ? `<figcaption>${escHtml(cap)}</figcaption>` : ''}</figure>`);
            else if (v) parts.push(`<figure class="vid">${v.html}<figcaption>${escHtml((cap ? cap + ' · ' : '') + pcVideoNote())}</figcaption></figure>`);
          } else if (m.kind === 'audio') {
            const r = await loadAndEmbed(m, lbl, false, e);
            // голосове з текстом: плеєр, під ним підпис — як підпис під фото
            if (r) parts.push(`<div class="audio">${m.title && m.title !== txt ? `<span>${escHtml(m.title)}</span>` : ''}<audio controls preload="none" src="${r.dataUrl}"></audio>${txt ? `<p class="acap">${escHtml(txt)}</p>` : ''}</div>`);
          } else {
            parts.push(`<div class="fileitem">📎 ${escHtml(cap || lbl)}</div>`);
          }
        }
        doneTasks++; await tick();
        // у записі з кількома файлами сюди не потрапляємо: це завжди публікація (lookOf)
      }
      flushGal();
      parts.push('</section>');
      toc.push({ id: `d-${ds}`, dt, title: dtitle, count: d.entries.length });
    }

    const rng = days.length ? (days[0].date === days[days.length - 1].date ? chFDate(days[0].date) : `${chFDate(days[0].date)} — ${chFDate(days[days.length - 1].date)}`) : (ch.period || '');
    const stats = days.length ? chStatsText(days) : '';
    const kindCls = coverUrl || st.cover === 'minimal' ? st.cover : 'minimal';
    const bg = coverUrl ? ` style="background-image:url('${coverUrl}');background-position:${fx}% ${fy}%"` : '';
    const hero = `<header class="hero ${kindCls}${coverUrl ? ' img' : ''}"${bg}><div class="in"><h1>${escHtml(ch.title || 'Розділ')}</h1>${ch.subtitle ? `<p class="sub">${escHtml(ch.subtitle)}</p>` : ''}<p class="meta">${escHtml(rng)}${stats ? ' · ' + escHtml(stats) : ''}</p></div></header>`;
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
      tocHtml = `<div id="scrim"></div><aside id="toc"><button class="x" aria-label="Закрити">✕</button><h4 style="margin-top:6px">Зміст</h4>${rows.join('')}</aside>`;
      tocBtn = '<button id="tocb">Зміст</button>';
    }

    const html = `<!doctype html><html lang="uk" data-theme="${escHtml(st.theme)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(ch.title || 'Розділ')}</title><style>
:root{--bg:#1c1c1e;--card:#262628;--t:#f5f5f7;--t2:#98989f;--line:#38383b;--sans:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;--serif:Georgia,"Iowan Old Style","Times New Roman",serif;--head:var(--sans);--body:var(--sans);color-scheme:dark}
@media(prefers-color-scheme:light){html[data-theme=auto]{--bg:#f6f6f4;--card:#fff;--t:#1d1d1f;--t2:#6e6e73;--line:#dcdcd8;color-scheme:light}}
html[data-theme=light]{--bg:#f6f6f4;--card:#fff;--t:#1d1d1f;--t2:#6e6e73;--line:#dcdcd8;color-scheme:light}
html[data-theme=paper]{--bg:#f3eee4;--card:#faf6ee;--t:#2a2622;--t2:#8a7e70;--line:#ddd2c0;--head:var(--serif);--body:var(--serif);color-scheme:light}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--t);font:18px/1.6 var(--sans);-webkit-font-smoothing:antialiased}
.hero{position:relative;display:flex;align-items:flex-end;background:var(--card) center/cover no-repeat}
.hero.big{min-height:min(76vh,780px)}.hero.compact{min-height:min(36vh,340px)}
.hero.img::before{content:"";position:absolute;inset:0;background:linear-gradient(rgba(0,0,0,0) 35%,rgba(0,0,0,.72))}
.hero .in{position:relative;width:100%;max-width:1180px;margin:0 auto;padding:0 5vw 52px;color:var(--t)}.hero.img .in{color:#fff}
.hero.minimal{min-height:0;background:none;text-align:center}.hero.minimal .in{padding:16vh 5vw 8vh}
h1{font:700 clamp(40px,7.4vw,92px)/1.02 var(--head);letter-spacing:-.03em;margin:0 0 14px}
.sub{font-size:clamp(18px,2.4vw,26px);opacity:.88;margin:0 0 18px;font-family:var(--head)}
.meta{font-size:14px;opacity:.72;margin:0;letter-spacing:.02em}
.intro{max-width:720px;margin:clamp(56px,10vh,110px) auto 0;padding:0 5vw;font:400 clamp(20px,2.4vw,25px)/1.6 var(--body);text-align:center;white-space:pre-wrap}
.intro::after{content:"";display:block;width:44px;height:1px;background:var(--t2);margin:clamp(40px,7vh,70px) auto 0}
main{max-width:1180px;margin:0 auto;padding:0 5vw 100px}
.month{text-align:center;font:300 clamp(30px,5vw,54px)/1.1 var(--head);letter-spacing:-.02em;margin:clamp(70px,12vh,130px) 0 0}
.month small{display:block;font:500 12px var(--sans);letter-spacing:.2em;text-transform:uppercase;color:var(--t2);margin-bottom:12px}
.day{padding-top:clamp(56px,9vh,96px);margin-top:clamp(56px,9vh,96px);border-top:1px solid var(--line)}
.month+.day,main>.day:first-child{border-top:0;margin-top:0}
.dh{display:flex;align-items:baseline;gap:18px;flex-wrap:wrap;margin:0 0 clamp(26px,4vh,40px)}
.dnum{font:200 clamp(60px,9vw,104px)/.9 var(--head);letter-spacing:-.04em}
.dmeta{font-size:15px;line-height:1.35;color:var(--t2)}.dmeta b{display:block;font-weight:600;color:var(--t);font-size:17px}
.dtt{flex-basis:100%;font:600 clamp(24px,3.4vw,38px)/1.2 var(--head);letter-spacing:-.015em;margin:14px 0 0}
.dtx{max-width:720px;margin:0 0 34px;font:400 19px/1.65 var(--body);color:var(--t);opacity:.92;white-space:pre-wrap}
.note{max-width:700px;margin:34px 0;font:400 clamp(18px,2.1vw,21px)/1.7 var(--body);white-space:pre-wrap;word-break:break-word}
.gr{display:flex;gap:8px;align-items:flex-start;margin:0 0 8px}.gr figure{flex:var(--ar) 1 0;min-width:0;margin:0}
.gr img,.g-grid img,.g-mas img{width:100%;display:block;object-fit:cover;border-radius:10px;cursor:zoom-in;background:var(--card)}
.gr img{aspect-ratio:var(--ar)}.gr.hero1 img{aspect-ratio:var(--har)}.gr.solo{justify-content:center}.gr.solo figure{flex:0 1 min(100%,460px)}
.g-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px;margin:0 0 8px}.g-grid img{aspect-ratio:1}.g-grid figure,.g-mas figure{margin:0}
.g-mas{column-width:260px;column-gap:8px;margin:0 0 8px}.g-mas figure{break-inside:avoid;margin-bottom:8px}.g-mas img{height:auto}
figcaption{font-size:14px;color:var(--t2);padding:7px 3px 4px;white-space:pre-wrap;line-height:1.4}
.vid{max-width:900px;margin:36px 0}.vid video,.vid img{width:100%;display:block;border-radius:14px;background:#000}
.vid-c{margin:32px auto;text-align:center}.vid-c video{width:240px;height:240px;object-fit:cover;border-radius:50%;background:#000;display:block;margin:0 auto}
.audio{max-width:720px;margin:22px 0;background:var(--card);border-radius:16px;padding:14px 18px}
.audio span,.aud span{display:block;font-size:14px;color:var(--t2);margin-bottom:6px}.audio audio,.aud audio{width:100%;display:block}
.fileitem{max-width:720px;margin:18px 0;color:var(--t2)}
.post{max-width:780px;margin:36px 0;background:var(--card);border-radius:22px;padding:24px 26px}
.ptx{white-space:pre-wrap;margin:0 0 14px;word-break:break-word;font:400 19px/1.65 var(--body)}.post a{color:inherit;text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--t2)}
.pgal{display:grid;gap:6px;grid-template-columns:1fr 1fr;margin:0 -8px 14px}.pgal img{width:100%;height:240px;object-fit:cover;border-radius:12px;cursor:zoom-in;display:block}
.pgal.c1{grid-template-columns:1fr}.pgal.c1 img{height:auto;max-height:620px;object-fit:contain}.pgal.c3 img:first-child{grid-column:1/-1;height:340px}
.post video{width:100%;border-radius:12px;display:block;margin-bottom:6px;background:#000}.aud{margin:0 0 12px}
.pone{margin:0 0 16px}.pone img,.pone video{width:100%;height:auto;max-height:85vh;object-fit:contain;display:block;margin:0;border-radius:14px;background:#000;cursor:zoom-in}
.car{position:relative;margin:0 0 16px}.ctr{display:flex;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;scrollbar-width:none;border-radius:14px;background:#000;aspect-ratio:var(--car,1)}.ctr::-webkit-scrollbar{display:none}
.cs{flex:0 0 100%;min-width:0;height:100%;scroll-snap-align:center;scroll-snap-stop:always;display:flex;align-items:center;justify-content:center}
.cs img,.cs video{width:100%;height:100%;object-fit:contain;display:block;margin:0;border-radius:0;background:transparent;cursor:zoom-in}
.cdots{display:flex;justify-content:center;gap:6px;margin-top:10px}.cdots i{width:6px;height:6px;border-radius:50%;background:var(--t2);opacity:.45}.cdots i.on{opacity:1;background:var(--t)}
.cnum{position:absolute;top:10px;right:10px;background:rgba(0,0,0,.55);color:#fff;font:600 12px var(--sans);padding:3px 9px;border-radius:999px}
.cb{position:absolute;top:calc(50% - 26px);width:40px;height:40px;border:0;border-radius:50%;background:rgba(0,0,0,.45);color:#fff;font-size:22px;line-height:1;cursor:pointer;display:none}.cb.pv{left:10px}.cb.nx{right:10px}
@media(hover:hover) and (pointer:fine){.cb{display:block}}
figure.zam{max-width:900px;margin:36px 0}figure.zam img{width:100%;height:auto;max-height:90vh;object-fit:contain;display:block;border-radius:14px;cursor:zoom-in;background:var(--card)}
.acap{font-size:14px;color:var(--t2);margin:8px 2px 0;white-space:pre-wrap;line-height:1.4}.pnote{font-size:13px;color:var(--t2);margin:-8px 0 14px}
.plinks{display:grid;gap:4px}.post a.lnk{display:block;padding:8px 0;text-decoration:none}.lnk b{display:block;font-weight:600}.lnk b::after{content:" ↗";opacity:.5;font-weight:400}.lnk span{font-size:13px;color:var(--t2)}
footer{text-align:center;color:var(--t2);font-size:13px;padding:50px 20px 60px}
#bar{position:fixed;top:0;left:0;right:0;z-index:20;display:flex;align-items:center;gap:14px;padding:12px 5vw;background:color-mix(in srgb,var(--bg) 82%,transparent);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid var(--line);transform:translateY(-110%);transition:transform .25s}
#bar.on{transform:none}#bar b{font:600 16px var(--sans);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#bar .sp{flex:1}
#bar button{background:none;border:1px solid var(--line);color:var(--t);border-radius:999px;padding:6px 14px;font:500 13px var(--sans);cursor:pointer}
#prog{position:absolute;left:0;bottom:-1px;height:2px;background:var(--t);width:0}
#toc{position:fixed;top:0;right:0;bottom:0;width:min(360px,88vw);z-index:30;background:var(--bg);border-left:1px solid var(--line);padding:22px 22px 40px;overflow:auto;transform:translateX(105%);transition:transform .28s}
#toc.on{transform:none;box-shadow:-20px 0 60px rgba(0,0,0,.25)}
#toc h4{font:600 12px var(--sans);letter-spacing:.18em;text-transform:uppercase;color:var(--t2);margin:24px 0 8px}
#toc a{display:flex;gap:12px;align-items:baseline;padding:7px 8px;border-radius:8px;color:var(--t);text-decoration:none;font-size:15px}
#toc a:hover,#toc a.cur{background:var(--card)}#toc a i{font-style:normal;color:var(--t2);font-size:13px;margin-left:auto;white-space:nowrap}#toc a em{font-style:normal;color:var(--t2);min-width:2.4em}
#toc .x{position:absolute;top:14px;right:16px;background:none;border:0;color:var(--t);font-size:22px;cursor:pointer}
#scrim{position:fixed;inset:0;z-index:25;background:rgba(0,0,0,.4);display:none}#scrim.on{display:block}
#lb{position:fixed;inset:0;background:rgba(0,0,0,.94);display:none;flex-direction:column;align-items:center;justify-content:center;z-index:50;color:#fff}
#lb img{max-width:94vw;max-height:80vh}#lb p{margin:14px 70px 0;text-align:center;font-size:15px;white-space:pre-wrap;min-height:1.5em}
#lb button{position:absolute;background:rgba(255,255,255,.12);border:0;color:#fff;border-radius:50%;width:46px;height:46px;font-size:22px;cursor:pointer}
#pv{left:16px;top:50%}#nx{right:16px;top:50%}#x{top:14px;right:16px}
@media(max-width:640px){.pgal{margin:0 0 14px}.pgal img{height:170px}.gr{flex-wrap:wrap}.gr:not(.solo) figure{flex:1 1 40%}}
</style></head><body>${hero}<nav id="bar"><b>${escHtml(ch.title || 'Розділ')}</b><span class="sp"></span>${tocBtn}<div id="prog"></div></nav>${intro}<main>${parts.join('')}</main><footer>Створено в Chapters</footer>${tocHtml}<div id="lb"><img alt=""><p></p><button id="pv">‹</button><button id="nx">›</button><button id="x">✕</button></div><script>
const $=s=>document.querySelector(s),hero=$('.hero'),bar=$('#bar'),prog=$('#prog');
const im=[...document.querySelectorAll('img.z')],lb=$('#lb');let k=0;
function show(n){if(!im.length)return;k=(n+im.length)%im.length;lb.querySelector('img').src=im[k].src;
 const fg=im[k].closest('figure'),c=fg&&fg.querySelector('figcaption');lb.querySelector('p').textContent=c?c.textContent:'';lb.style.display='flex'}
im.forEach((m,n)=>m.onclick=()=>show(n));
$('#pv').onclick=e=>{e.stopPropagation();show(k-1)};$('#nx').onclick=e=>{e.stopPropagation();show(k+1)};
$('#x').onclick=()=>lb.style.display='none';lb.onclick=e=>{if(e.target===lb)lb.style.display='none'};
addEventListener('keydown',e=>{if(lb.style.display!='flex')return;if(e.key=='Escape')lb.style.display='none';if(e.key=='ArrowLeft')show(k-1);if(e.key=='ArrowRight')show(k+1)});
let sx=0;lb.addEventListener('touchstart',e=>{sx=e.touches[0].clientX},{passive:true});
lb.addEventListener('touchend',e=>{const d=e.changedTouches[0].clientX-sx;if(Math.abs(d)>60)show(k+(d<0?1:-1))});
document.querySelectorAll('.car').forEach(c=>{const t=c.querySelector('.ctr'),s=[...t.children],d=c.querySelectorAll('.cdots i'),nm=c.querySelector('.cnum');let j=0;
 const f=s[0]&&s[0].querySelector('img,video'),fit=(w,h)=>{if(w&&h)t.style.setProperty('--car',Math.max(.75,Math.min(1.91,w/h)))};
 if(f){if(f.tagName=='IMG'){if(f.complete&&f.naturalWidth)fit(f.naturalWidth,f.naturalHeight);else f.addEventListener('load',()=>fit(f.naturalWidth,f.naturalHeight))}else f.addEventListener('loadedmetadata',()=>fit(f.videoWidth,f.videoHeight))}
 t.addEventListener('scroll',()=>{const i=Math.round(t.scrollLeft/(t.clientWidth||1));if(i==j)return;j=i;d.forEach((x,n)=>x.classList.toggle('on',n==i));if(nm)nm.textContent=(i+1)+'/'+s.length;s.forEach((x,n)=>{if(n!=i)x.querySelectorAll('video').forEach(v=>v.pause())})},{passive:true});
 c.querySelector('.pv').onclick=()=>t.scrollTo({left:Math.max(0,j-1)*t.clientWidth,behavior:'smooth'});c.querySelector('.nx').onclick=()=>t.scrollTo({left:Math.min(s.length-1,j+1)*t.clientWidth,behavior:'smooth'})});
function onScroll(){const y=scrollY,h=hero?hero.offsetHeight:300;bar.classList.toggle('on',y>h*.7);
 const max=document.documentElement.scrollHeight-innerHeight;prog.style.width=(max>0?y/max*100:0)+'%'}
addEventListener('scroll',onScroll,{passive:true});onScroll();
const toc=$('#toc'),scrim=$('#scrim');
if(toc){const open=o=>{toc.classList.toggle('on',o);scrim.classList.toggle('on',o)};
 $('#tocb').onclick=()=>open(true);scrim.onclick=()=>open(false);toc.querySelector('.x').onclick=()=>open(false);
 toc.querySelectorAll('a').forEach(a=>a.onclick=()=>open(false));
 const links={};toc.querySelectorAll('a').forEach(a=>links[a.getAttribute('href').slice(1)]=a);
 const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){toc.querySelectorAll('a.cur').forEach(a=>a.classList.remove('cur'));if(links[e.target.id])links[e.target.id].classList.add('cur')}}),{rootMargin:'-40% 0px -55% 0px'});
 document.querySelectorAll('section.day').forEach(s=>io.observe(s))}
<\/script></body></html>`;

    return { html, skipped, totalBytes };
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
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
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
    light: { label: 'Світла', desc: 'Чиста',     cls: 'ch-theme-light' },
    paper: { label: 'Папір',  desc: 'З антиквою', cls: 'ch-theme-paper' }
  };
  const chThemeClass = t => {
    if (t === 'light') return 'ch-theme-light';
    if (t === 'paper') return 'ch-theme-paper';
    if (t === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) return 'ch-theme-light';
    return 'ch-theme-dark';
  };
  const formatFocus = f => {
    const [x, y] = chFocusPair(f);
    return `${x}% ${y}%`;
  };
  const fmtChPeriod = (s, e) => {
    if (!s && !e) return '';
    return s === e ? chFDate(s) : `${chFDate(s)} — ${chFDate(e)}`;
  };
  const entryKey = (dayDate, e, idx) => e.id ? `${dayDate}:${e.id}` : `${dayDate}:#${idx}`;
  const mediaKey = (ek, m, mi) => `${ek}:m${mi}:${m.view || m.thumb || m.path || mi}`;

  /* In-app Chapter reader matching desktop chapters.py 1:1 */
  function buildChapterReader(ch) {
    const st = chNormStyle(ch);
    const days = (ch.days || []).filter(d => d.entries && d.entries.length);
    const multiMonth = new Set(days.map(d => d.date.slice(0, 7))).size > 1;
    const dayTitles = ch.dayTitles || {};
    const dayTexts = ch.dayTexts || {};
    const rd = h('div', { class: `ch-reader ch-reader-pub ch-cov-${st.cover} ch-lay-${st.layout} ` + chThemeClass(st.theme) });

    if (ch.coverPath && st.cover !== 'minimal') {
      const heroWrap = h('div', { class: `ch-hero-wrap ${st.cover}` });
      const im = h('img', { class: 'ch-hero-img', alt: '' });
      im.style.objectPosition = formatFocus(ch.coverFocus);
      cloud.getMedia(ch.coverPath).then(b => { im.src = keep(URL.createObjectURL(b)); }).catch(() => heroWrap.remove());
      heroWrap.append(im,
        h('div', { class: 'ch-hero-in' },
          h('h1', { class: 'ch-pub-title', text: ch.title || 'Без назви' }),
          ch.subtitle ? h('p', { class: 'ch-pub-sub', text: ch.subtitle }) : null,
          h('p', { class: 'ch-pub-period', text: [ch.period || fmtChPeriod(ch.start, ch.end), days.length ? chStatsText(days) : ''].filter(Boolean).join(' · ') })
        )
      );
      rd.append(heroWrap);
    } else {
      rd.append(h('div', { class: 'ch-pub-head ch-minimal' },
        h('h1', { class: 'ch-pub-title', text: ch.title || 'Без назви' }),
        ch.subtitle ? h('p', { class: 'ch-pub-sub', text: ch.subtitle }) : null,
        h('p', { class: 'ch-pub-period', text: [ch.period || fmtChPeriod(ch.start, ch.end), days.length ? chStatsText(days) : ''].filter(Boolean).join(' · ') })
      ));
    }

    if (st.intro.trim()) {
      rd.append(h('section', { class: 'ch-pub-intro', text: st.intro.trim() }));
    }

    const main = h('div', { class: 'ch-pub-main' });
    let lastMonth = '';
    days.forEach(d => {
      const dt = new Date(d.date + 'T12:00');
      const ym = d.date.slice(0, 7);
      if (multiMonth && ym !== lastMonth) {
        main.append(h('div', { class: 'ch-pub-month' }, h('small', { text: String(dt.getFullYear()) }), h('span', { text: CH_MONTHS_N[dt.getMonth()] })));
        lastMonth = ym;
      }
      const dtitle = String(dayTitles[d.date] || '').trim();
      const dtext = String(dayTexts[d.date] || '').trim();
      const sec = h('section', { class: 'ch-pub-daysec' },
        h('header', { class: 'ch-pub-dh' },
          h('div', { class: 'ch-pub-dnum', text: String(dt.getDate()) }),
          h('div', { class: 'ch-pub-dmeta' }, h('b', { text: CH_MONTHS[dt.getMonth()] }), h('span', { text: CH_WEEKDAYS[dt.getDay()] })),
          dtitle ? h('h2', { class: 'ch-pub-dtt', text: dtitle }) : null
        ),
        dtext ? h('div', { class: 'ch-pub-dtx', text: dtext }) : null
      );

      let gal = [];
      const flushGal = () => {
        if (!gal.length) return;
        if (st.layout === 'grid') {
          const g = h('div', { class: 'ch-pub-ggrid' });
          gal.forEach(({ m, e }) => g.append(mediaEl(m, e, true)));
          sec.append(g);
        } else if (st.layout === 'masonry') {
          const g = h('div', { class: 'ch-pub-gmas' });
          gal.forEach(({ m, e }) => g.append(mediaEl(m, e, true)));
          sec.append(g);
        } else {
          let i = 0;
          const ars = gal.map(x => (x.m.w && x.m.h) ? Math.max(0.35, Math.min(3.2, x.m.w / x.m.h)) : 1.5);
          chPlanRows(ars).forEach(n => {
            const row = gal.slice(i, i + n); i += n;
            const rEl = h('div', { class: 'ch-pub-gr' + (n === 1 ? ' solo' : '') });
            row.forEach(({ m, e }) => {
              const ar = (m.w && m.h) ? Math.max(0.35, Math.min(3.2, m.w / m.h)) : 1.5;
              const fig = mediaEl(m, e, n > 1);
              fig.style.flex = `${ar} 1 0`;
              rEl.append(fig);
            });
            sec.append(rEl);
          });
        }
        gal = [];
      };

      // типи записів (2.6.0): просто фото — у галерею глави (як обрано в оформленні); замітка — файл на всю ширину,
      // під ним короткий підпис; публікація — одним цілим: фото й відео (кілька гортаються вбік), текст, голосове
      d.entries.forEach(e => {
        const ms = e.media || [], look = lookOf(e), txt = textOf(e).trim();
        if (look === 'text' || (!ms.length && look !== 'pub')) {
          flushGal();
          if (txt) sec.append(h('div', { class: 'ch-pub-text', text: txt }));
          return;
        }
        if (look === 'pub') {
          flushGal();
          const card = h('article', { class: 'ch-pub-post' });
          const vis = ms.filter(m => isVisual(m, e)), rest = ms.filter(m => !isVisual(m, e));
          if (vis.length > 1) card.append(carouselEl(vis, e));
          else vis.forEach(m => card.append(mediaEl(m, e, false)));
          if (txt) card.append(h('div', { class: 'ch-pub-text', text: txt }));
          rest.forEach(m => card.append(mediaEl(m, e, false)));
          sec.append(card);
          return;
        }
        const m = ms[0];
        if (m.kind === 'image' && !txt) { gal.push({ m, e }); return; }
        flushGal();
        const card = h('div', { class: 'ch-pub-entry ch-pub-zam' }, mediaEl(m, e, false));
        if (txt) card.append(h('div', { class: 'ch-pub-cap', text: txt }));
        sec.append(card);
      });
      flushGal();
      main.append(sec);
    });
    rd.append(main);
    return rd;
  }

  function viewChapter(ch) {
    const old = document.querySelector('#ch-wizard');
    if (old) old.remove();
    const st = chNormStyle(ch);
    const wrap = h('div', { id: 'ch-wizard', class: 'ch-wiz ' + chThemeClass(st.theme) });
    document.documentElement.classList.add('sheet-open');
    document.body.classList.add('sheet-open');
    const close = () => {
      wrap.classList.remove('is-open');
      setTimeout(() => {
        wrap.remove();
        if (!document.querySelector('.sheet:not([hidden])')) {
          document.documentElement.classList.remove('sheet-open');
          document.body.classList.remove('sheet-open');
        }
      }, 300);
    };
    wrap.append(
      h('div', { class: 'ch-wiz-top ch-view-top' },
        h('button', { class: 'ch-wiz-btn', type: 'button', text: 'Закрити', onclick: close }),
        h('div', { class: 'ch-wiz-step-lbl', text: 'Розділ' }),
        h('div', { class: 'ch-view-r' },
          h('button', { class: 'ch-wiz-btn ch-wiz-btn-r', type: 'button', text: 'Поділитися', onclick: () => shareChapter(ch) }),
          ch.source !== 'cloud' ? moreMenu('Ще', [['Видалити', () => askDeleteChapter(ch, close), 'danger']]) : null)
      ),
      h('div', { class: 'ch-wiz-body ch-view-body' }, buildChapterReader(ch))
    );
    document.body.append(wrap);
    requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('is-open')));
  }

  function editOrCreateChapter(existing) {
    const prev = document.querySelector('#ch-wizard');
    if (prev) prev.remove();
    const initStyle = chNormStyle(existing);

    const state = {
      step: 1,
      start: existing ? existing.start : addDays(today, -30),
      end: existing ? existing.end : today,
      title: existing ? (existing.title || '') : '',
      subtitle: existing ? (existing.subtitle || '') : '',
      style: { theme: initStyle.theme, cover: initStyle.cover, layout: initStyle.layout, intro: initStyle.intro },
      dayTitles: existing && existing.dayTitles ? Object.assign({}, existing.dayTitles) : {},
      dayTexts: existing && existing.dayTexts ? Object.assign({}, existing.dayTexts) : {},
      coverPath: existing ? (existing.coverPath || null) : null,
      coverFocus: existing && existing.coverFocus ? Object.assign({}, existing.coverFocus) : { x: 50, y: 50 },
      allDates: [],
      loadedRange: '',
      daysData: [],
      excludedEntries: new Set(),
      excludedMedia: new Set(),
      excludedText: new Set(),
      filter: 'all',
      loadingRange: false,
      saving: false
    };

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

    const close = () => {
      wrap.classList.remove('is-open');
      setTimeout(() => {
        wrap.remove();
        if (!document.querySelector('.sheet:not([hidden])')) {
          document.documentElement.classList.remove('sheet-open');
          document.body.classList.remove('sheet-open');
        }
      }, 300);
    };

    const datesReady = cloud.listDates().then(ld => {
      state.allDates = (ld && ld.dates ? ld.dates : []).slice().sort((x, y) => x.date.localeCompare(y.date));
      if (state.step === 1) renderStep();
    }).catch(() => {});

    const selectedPhotoPaths = () => {
      const out = [];
      state.daysData.forEach(d => d.entries.forEach((e, idx) => {
        const ek = entryKey(d.date, e, idx);
        if (state.excludedEntries.has(ek)) return;
        (e.media || []).forEach((m, mi) => {
          if (m.kind !== 'image') return;
          const p = m.view || m.thumb;
          if (!p || state.excludedMedia.has(mediaKey(ek, m, mi))) return;
          if (!out.includes(p)) out.push(p);
        });
      }));
      return out;
    };

    const buildFilteredDays = () => {
      const out = []; let count = 0, mediaCnt = 0, textCnt = 0;
      state.daysData.forEach(d => {
        const entries = [];
        d.entries.forEach((e, idx) => {
          const ek = entryKey(d.date, e, idx);
          if (state.excludedEntries.has(ek)) return;
          const origMedia = e.media || [];
          const keptMedia = origMedia.filter((m, mi) => !state.excludedMedia.has(mediaKey(ek, m, mi)));
          const rawTxt = (e.kind === 'note' || e.kind === 'post') ? e.text : e.caption;
          const hasText = !!(rawTxt && !state.excludedText.has(ek));
          if (!keptMedia.length && !hasText) return;
          const copy = Object.assign({}, e, { media: keptMedia });
          if (state.excludedText.has(ek)) {
            if (e.kind === 'note' || e.kind === 'post') copy.text = '';
            else copy.caption = '';
          }
          entries.push(copy);
          count++; mediaCnt += keptMedia.length;
          if (hasText) textCnt++;
        });
        if (entries.length) out.push({ date: d.date, entries });
      });
      return { days: out, count, mediaCnt, textCnt, total: mediaCnt + textCnt };
    };

    const countSelectedItems = () => {
      const f = buildFilteredDays();
      return { mediaCnt: f.mediaCnt, textCnt: f.textCnt, daysCnt: f.days.length, count: f.count, total: f.total };
    };

    const loadRangeData = async () => {
      const start = state.start <= state.end ? state.start : state.end;
      const end = state.start <= state.end ? state.end : state.start;
      state.start = start; state.end = end;
      const key = `${start}|${end}`;
      if (state.loadedRange === key && state.daysData.length) return;
      state.loadingRange = true; renderStep();
      try {
        await datesReady;
        const inRange = state.allDates.filter(x => x.date >= start && x.date <= end);
        const results = await Promise.all(inRange.map(d => cloud.getDay(d.date).then(data => ({ date: d.date, entries: (data && data.entries) || [] })).catch(() => ({ date: d.date, entries: [] }))));
        state.daysData = results.filter(d => d.entries.length > 0);
        state.loadedRange = key;
        const photos = selectedPhotoPaths();
        if (!state.coverPath || !photos.includes(state.coverPath)) state.coverPath = photos[0] || null;
      } finally { state.loadingRange = false; }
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
        const c = countSelectedItems();
        topRight.textContent = c.total ? String(c.total) : '';
        footMeta.textContent = c.total ? `Обрано: ${c.total} (${c.mediaCnt} медіа, ${c.textCnt} текст)` : 'Оберіть хоча б 1 матеріал';
        nextBtn.textContent = 'Далі';
        nextBtn.disabled = state.loadingRange || c.total === 0;
        nextBtn.onclick = () => {
          const photos = selectedPhotoPaths();
          if (!state.coverPath || !photos.includes(state.coverPath)) state.coverPath = photos[0] || null;
          state.step = 3; renderStep();
        };
      } else if (state.step === 3) {
        footMeta.textContent = 'Налаштуйте обкладинку, тему та розкладку';
        nextBtn.textContent = 'Передпрогляд';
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
            const nv = hasPc() ? chPcOnlyVideos(filtered.days) : 0;  // без програми на ПК повну версію нікому збирати
            const ch = {
              id: existing ? existing.id : ('ch-' + Date.now()),
              title: state.title.trim(),
              subtitle: state.subtitle.trim(),
              start: state.start,
              end: state.end,
              period: fmtChPeriod(state.start, state.end),
              theme: state.style.theme,
              style: Object.assign({}, state.style),
              dayTitles: Object.assign({}, state.dayTitles),
              dayTexts: Object.assign({}, state.dayTexts),
              coverPath: state.style.cover === 'minimal' ? null : state.coverPath,
              coverFocus: { x: state.coverFocus.x, y: state.coverFocus.y },
              count: filtered.count,
              days: filtered.days,
              full: nv ? { rev: Date.now(), videos: nv } : null, // запит до ПК: зібрати главу з оригіналами відео
              created: existing ? existing.created : Date.now(),
              source: 'local'
            };
            await cloud.saveLocalChapter(ch);
            close(); drawChapters();
          } finally { state.saving = false; updateChrome(); }
        };
      }
    };

    const renderStep1 = () => {
      const box = h('div', { class: 'ch-wiz-pane' });
      box.append(h('h2', { class: 'ch-wiz-h', text: 'Оберіть період' }), h('p', { class: 'ch-wiz-sub', text: 'Вкажіть діапазон дат, з якого зібрати вашу історію.' }));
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

    const renderStep2 = () => {
      const box = h('div', { class: 'ch-wiz-pane' });
      box.append(h('h2', { class: 'ch-wiz-h', text: 'Дні та матеріали' }), h('p', { class: 'ch-wiz-sub', text: 'Натискайте на фото, відео чи підписи, щоб миттєво виключити зайве.' }));
      if (state.loadingRange) { box.append(h('div', { class: 'ch-wiz-load' }, h('span', { class: 'spinner' }), h('span', { text: 'Завантажую матеріали періоду…' }))); body.append(box); return; }
      if (!state.daysData.length) { box.append(h('p', { class: 'empty', text: 'У вибраному періоді немає записів. Поверніться назад і оберіть інші дати.' })); body.append(box); return; }

      const fRow = h('div', { class: 'ch-wiz-filters' });
      [['all', 'Усі'], ['image', 'Фото'], ['video', 'Відео'], ['text', 'Текст']].forEach(([k, lbl]) => {
        fRow.append(h('button', { type: 'button', class: 'ch-wiz-pill' + (state.filter === k ? ' on' : ''), text: lbl, onclick: () => { state.filter = k; renderStep(); } }));
      });
      const allExcluded = state.daysData.every(d => d.entries.every((e, idx) => state.excludedEntries.has(entryKey(d.date, e, idx))));
      fRow.append(h('button', {
        type: 'button', class: 'ch-wiz-link-act', text: allExcluded ? 'Обрати все' : 'Зняти все',
        onclick: () => {
          if (allExcluded) { state.excludedEntries.clear(); state.excludedMedia.clear(); state.excludedText.clear(); }
          else state.daysData.forEach(d => d.entries.forEach((e, idx) => state.excludedEntries.add(entryKey(d.date, e, idx))));
          renderStep();
        }
      }));
      box.append(fRow);

      state.daysData.forEach(d => {
        const dt = new Date(d.date + 'T12:00');
        const dayLabel = isNaN(dt) ? d.date : dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' });
        const dayKeys = d.entries.map((e, idx) => entryKey(d.date, e, idx));
        const dayHasAny = dayKeys.some(k => !state.excludedEntries.has(k));

        const mediaItems = [], textItems = [];
        d.entries.forEach((e, idx) => {
          const ek = entryKey(d.date, e, idx), ms = e.media || [];
          const txt = (e.kind === 'note' || e.kind === 'post') ? e.text : e.caption;
          ms.forEach((m, mi) => {
            if (state.filter === 'image' && m.kind !== 'image') return;
            if (state.filter === 'video' && m.kind !== 'video') return;
            if (state.filter === 'text') return;
            mediaItems.push({ e, ek, m, mi, mk: mediaKey(ek, m, mi) });
          });
          if (txt && (state.filter === 'all' || state.filter === 'text')) textItems.push({ e, ek, txt, isCaption: ms.length > 0 });
        });
        if (!mediaItems.length && !textItems.length) return;

        const dtInp = h('input', { type: 'text', class: 'ch-wiz-day-inp', placeholder: 'Заголовок дня (необов’язково)', value: state.dayTitles[d.date] || '' });
        const dxInp = h('textarea', { class: 'ch-wiz-day-ta', rows: '2', placeholder: 'Текст перед вмістом дня (необов’язково)', value: state.dayTexts[d.date] || '' });
        dtInp.oninput = () => { state.dayTitles[d.date] = dtInp.value; };
        dxInp.oninput = () => { state.dayTexts[d.date] = dxInp.value; };

        const daySec = h('div', { class: 'ch-wiz-day' },
          h('div', { class: 'ch-wiz-day-head' },
            h('b', { text: dayLabel }),
            h('button', { type: 'button', class: 'ch-wiz-day-tog' + (dayHasAny ? ' on' : ''), text: dayHasAny ? 'Увімкнено' : 'Пропущено',
              onclick: () => { if (dayHasAny) dayKeys.forEach(k => state.excludedEntries.add(k)); else dayKeys.forEach(k => state.excludedEntries.delete(k)); renderStep(); }
            })
          ),
          h('details', { class: 'ch-wiz-day-det', open: !!(state.dayTitles[d.date] || state.dayTexts[d.date]) },
            h('summary', { text: 'Заголовок або опис дня' }),
            dtInp, dxInp
          )
        );

        if (mediaItems.length) {
          const grid = h('div', { class: 'ch-wiz-mgrid' });
          mediaItems.forEach(({ ek, m, mk }) => {
            const on = !state.excludedEntries.has(ek) && !state.excludedMedia.has(mk);
            const tile = h('button', {
              type: 'button', class: 'ch-wiz-mtile' + (on ? ' on' : ' off'),
              onclick: () => {
                if (state.excludedEntries.has(ek)) { state.excludedEntries.delete(ek); state.excludedMedia.delete(mk); }
                else if (state.excludedMedia.has(mk)) state.excludedMedia.delete(mk);
                else state.excludedMedia.add(mk);
                renderStep();
              }
            });
            const srcPath = m.thumb || m.view;
            if (m.kind === 'image' && srcPath) {
              const im = h('img', { alt: '', loading: 'lazy' });
              cloud.getMedia(srcPath).then(b => { im.src = keep(URL.createObjectURL(b)); }).catch(() => {});
              tile.append(im);
            } else if (m.kind === 'image' && (m.blob || isPoster(m.poster))) {
              // фото, якого ПК ще не обробив: копія в телефоні або маленька копія з запису
              tile.append(h('img', { alt: '', src: m.blob ? keep(URL.createObjectURL(m.blob)) : m.poster }));
            } else if (m.kind === 'image') tile.append(h('span', { class: 'ch-wiz-vbadge', text: 'Фото' }));
            else if (m.kind === 'video') tile.append(h('span', { class: 'ch-wiz-vbadge', text: /^circle_/i.test(m.name || m.view || '') ? '● Кружок' : '▶ Відео' }));
            else tile.append(h('span', { class: 'ch-wiz-vbadge', text: '♪ Аудіо' }));
            tile.append(h('span', { class: 'ch-wiz-check', text: on ? '✓' : '' }));
            grid.append(tile);
          });
          daySec.append(grid);
        }

        if (textItems.length) {
          const tlist = h('div', { class: 'ch-wiz-tlist' });
          textItems.forEach(({ ek, txt, isCaption }) => {
            const on = !state.excludedEntries.has(ek) && !state.excludedText.has(ek);
            tlist.append(h('button', {
              type: 'button', class: 'ch-wiz-tcard' + (on ? ' on' : ' off') + (isCaption ? ' is-cap' : ''),
              onclick: () => {
                if (state.excludedEntries.has(ek)) { state.excludedEntries.delete(ek); state.excludedText.delete(ek); }
                else if (state.excludedText.has(ek)) state.excludedText.delete(ek);
                else state.excludedText.add(ek);
                renderStep();
              }
            },
              h('div', { class: 'ch-wiz-tmeta' }, isCaption ? h('small', { class: 'ch-wiz-caplbl', text: 'Підпис до медіа' }) : null, h('span', { class: 'ch-wiz-ttxt', text: txt.length > 140 ? txt.slice(0, 140) + '…' : txt })),
              h('span', { class: 'ch-wiz-check', text: on ? '✓' : '' })
            ));
          });
          daySec.append(tlist);
        }
        box.append(daySec);
      });
      body.append(box);
    };

    const renderStep3 = () => {
      const box = h('div', { class: 'ch-wiz-pane' });
      box.append(h('h2', { class: 'ch-wiz-h', text: 'Назва та оформлення' }), h('p', { class: 'ch-wiz-sub', text: 'Потягніть обкладинку пальцем, щоб налаштувати композицію кадру.' }));

      const photos = selectedPhotoPaths();
      if (state.coverPath && state.style.cover !== 'minimal') {
        const stage = h('div', { class: 'ch-wiz-cov-stage' });
        const img = h('img', { alt: '' });
        img.style.objectPosition = formatFocus(state.coverFocus);
        cloud.getMedia(state.coverPath).then(b => { img.src = keep(URL.createObjectURL(b)); }).catch(() => {});
        stage.append(img, h('div', { class: 'ch-wiz-cov-hint', text: 'Потягніть фото пальцем' }));

        let drag = null;
        stage.addEventListener('touchstart', ev => { if (ev.touches.length === 1) drag = { x: ev.touches[0].clientX, y: ev.touches[0].clientY, fx: state.coverFocus.x, fy: state.coverFocus.y }; }, { passive: true });
        stage.addEventListener('touchmove', ev => {
          if (!drag || ev.touches.length !== 1) return;
          const r = stage.getBoundingClientRect();
          const dx = (ev.touches[0].clientX - drag.x) / Math.max(1, r.width);
          const dy = (ev.touches[0].clientY - drag.y) / Math.max(1, r.height);
          state.coverFocus = { x: Math.max(0, Math.min(100, drag.fx - dx * 90)), y: Math.max(0, Math.min(100, drag.fy - dy * 90)) };
          img.style.objectPosition = formatFocus(state.coverFocus);
          if (ev.cancelable) ev.preventDefault();
        }, { passive: false });
        stage.addEventListener('touchend', () => { drag = null; }, { passive: true });
        box.append(stage);
      }

      if (photos.length > 1 && state.style.cover !== 'minimal') {
        const strip = h('div', { class: 'ch-wiz-cov-strip' });
        photos.slice(0, 24).forEach(p => {
          const b = h('button', { type: 'button', class: 'ch-wiz-cov-thumb' + (state.coverPath === p ? ' on' : ''), onclick: () => { state.coverPath = p; state.coverFocus = { x: 50, y: 50 }; renderStep(); } });
          const im = h('img', { alt: '', loading: 'lazy' });
          cloud.getMedia(p).then(bl => { im.src = keep(URL.createObjectURL(bl)); }).catch(() => {});
          b.append(im); strip.append(b);
        });
        box.append(strip);
      }

      const tInp = h('input', { type: 'text', class: 'ch-wiz-inp', placeholder: 'Наприклад, Літо 2026', value: state.title });
      const sInp = h('input', { type: 'text', class: 'ch-wiz-inp', placeholder: 'Підзаголовок (необов’язково)', value: state.subtitle });
      const iInp = h('textarea', { class: 'ch-wiz-inp ch-wiz-ta', rows: '3', placeholder: 'Кілька слів перед початком (необов’язково)', value: state.style.intro });
      tInp.oninput = () => { state.title = tInp.value; updateChrome(); };
      sInp.oninput = () => { state.subtitle = sInp.value; };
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

      const covRow = h('div', { class: 'ch-wiz-presets' });
      [['big', 'Велика'], ['compact', 'Компактна'], ['minimal', 'Мінімалізм']].forEach(([k, lbl]) => {
        covRow.append(h('button', { type: 'button', class: 'ch-wiz-pill' + (state.style.cover === k ? ' on' : ''), text: lbl, onclick: () => { state.style.cover = k; renderStep(); } }));
      });
      box.append(h('div', { class: 'ch-wiz-fl ch-wiz-gap' }, h('small', { text: 'Верх сторінки' }), covRow));

      const layRow = h('div', { class: 'ch-wiz-presets' });
      [['rhythm', 'Ритмічні ряди'], ['grid', 'Сітка'], ['masonry', 'Колонки']].forEach(([k, lbl]) => {
        layRow.append(h('button', { type: 'button', class: 'ch-wiz-pill' + (state.style.layout === k ? ' on' : ''), text: lbl, onclick: () => { state.style.layout = k; renderStep(); } }));
      });
      box.append(h('div', { class: 'ch-wiz-fl ch-wiz-gap' }, h('small', { text: 'Розкладка фото' }), layRow));

      body.append(box);
    };

    const renderStep4 = () => {
      const filtered = buildFilteredDays();
      const draft = {
        title: state.title.trim() || 'Без назви',
        subtitle: state.subtitle.trim(),
        start: state.start,
        end: state.end,
        period: fmtChPeriod(state.start, state.end),
        theme: state.style.theme,
        style: state.style,
        dayTitles: state.dayTitles,
        dayTexts: state.dayTexts,
        coverPath: state.style.cover === 'minimal' ? null : state.coverPath,
        coverFocus: state.coverFocus,
        count: filtered.count,
        days: filtered.days
      };
      const nv = hasPc() ? chPcOnlyVideos(filtered.days) : 0;
      if (nv) body.append(h('div', { class: 'ch-full ch-full-wiz wait' },
        h('b', { class: 'ch-full-t', text: 'Повна версія збереться на комп’ютері' }),
        h('small', { class: 'ch-full-n', text: `${chOrigText(nv)} Коли на комп’ютері буде відкрита програма Chapters, вона сама збере повну версію з оригіналами. Тут, у списку розділів, буде видно, коли вона готова.` })));
      body.append(h('div', { class: 'ch-wiz-preview-wrap' }, buildChapterReader(draft)));
    };

    const renderStep = () => {
      body.textContent = ''; body.scrollTop = 0;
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
    if (!confirm(`Видалити розділ «${ch.title}»? Записи в архіві залишаться.`)) return;
    const done = cloud.deleteLocalChapter(ch.id);  // телефон одразу запам’ятовує видалення, тож повернутися вона вже не може
    if (hide) hide();
    await done.catch(() => {});
    drawChapters();
  }
  let chFullTimer = 0;
  async function drawChapters() {
    clearTimeout(chFullTimer);
    a.chaptersRoot.textContent = '';
    const [cloudList, localList, builds] = await Promise.all([cloud.listChapters(), cloud.listLocalChapters(),
      cloud.getChapterBuilds ? cloud.getChapterBuilds() : Promise.resolve({})]);
    const all = cloudList.concat(localList);
    a.chaptersRoot.append(
      h('div', { class: 'ch-top' },
        h('p', { text: all.length ? `Розділів у бібліотеці: ${all.length}` : 'Збирайте вибрані періоди життя в окремі історії.' }),
        h('button', { class: 'ch-create-btn', type: 'button', text: 'Створити', onclick: () => editOrCreateChapter(null) })
      )
    );
    if (!all.length) {
      a.chaptersRoot.append(h('p', { class: 'empty', text: 'Поки немає жодного розділу. Натисніть «Створити», щоб зібрати розділ за обраний період із вашого архіву.' }));
      return;
    }
    const grid = h('div', { class: 'ch-grid' });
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
      const cov = h('div', { class: 'ch-cover' + (ch.coverPath ? ' has' : ''), onclick: () => viewChapter(ch) },
        h('span', { text: ch.period || '' })
      );
      if (ch.coverPath) {
        cloud.getMedia(ch.coverPath).then(b => { cov.style.backgroundImage = `url('${keep(URL.createObjectURL(b))}')`; }).catch(() => {});
      }
      const acts = h('div', { class: 'ch-actions' },
        h('button', { class: 'link', type: 'button', text: 'Відкрити', onclick: () => viewChapter(ch) }),
        h('button', { class: 'link', type: 'button', text: 'Поділитися', onclick: () => shareChapter(ch) })
      );
      if (ch.source !== 'cloud') {
        acts.append(
          h('button', { class: 'link', type: 'button', text: 'Змінити', onclick: () => editOrCreateChapter(ch) })
        );
      }
      const syncTxt = ch.source === 'cloud' ? 'Google Drive' : (ch.syncState === 'synced' ? 'Синхронізовано з Drive' : (ch.syncState === 'quota_full' ? 'Диск переповнено (локально)' : 'Очікує синхронізації'));
      const card = h('article', { class: 'ch-card' }, cov, h('div', { class: 'ch-body' },
        h('div', { class: 'ch-head' }, h('b', { text: ch.title }),
          ch.source !== 'cloud' ? moreMenu('Ще', [['Видалити', () => askDeleteChapter(ch, () => card.remove()), 'danger']]) : null),
        ch.subtitle ? h('small', { text: ch.subtitle }) : null, h('small', { text: `Записів: ${ch.count || (ch.days ? ch.days.reduce((s, d) => s + d.entries.length, 0) : 0)}` }), h('small', { class: 'ch-sync-badge', text: syncTxt }), fullEl, acts));
      grid.append(card);
    });
    a.chaptersRoot.append(grid);
    // поки якась повна версія ще в дорозі, раз на 30 секунд перевіряємо стан від ПК (лише коли список глав на екрані)
    const pending = () => fulls.some(([el]) => !el.hidden && el.dataset.final !== '1');
    const poll = () => {
      chFullTimer = setTimeout(async () => {
        if (!fulls.length || !fulls[0][0].isConnected) return;
        if (document.visibilityState === 'visible' && a.chaptersRoot.offsetParent !== null) {
          const nb = await cloud.getChapterBuilds({ force: true });
          if (!fulls[0][0].isConnected) return;
          fulls.forEach(([el, ch, retry]) => chPaintFull(el, ch, nb, retry));
        }
        if (pending()) poll();
      }, 30000);
    };
    if (pending()) poll();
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
      if (ptrBusy || mode !== 'timeline' || a.timeline.hidden || tabArch.hidden) return;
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

  return {
    show: () => { setMode(mode); drawChapters(); },
    // що зараз відкрито: «Хронологія» чи «День» і який день (кнопка «+» додає запис саме в нього, 2.6.0)
    current: () => ({ mode, day: sel }),
    invalidate: () => { tlDirty = true; },
    syncQuiet: () => syncTimelineQuiet(false),
    refresh: async () => {
      tlDirty = true;
      if (mode === 'timeline') await drawTimeline(true);
      else { await drawCal(true); await drawDay(true); }
      await drawChapters();
    },
    openDay: openDayMode,
    drawChapters
  };
}
window.CSView = { mount };
})();
