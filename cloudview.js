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
  let mode = 'timeline'; // за замовчуванням: «Хронологія»
  let V = { y: T.getFullYear(), m: T.getMonth() + 1 }, sel = today, urls = [], focusId = null;

  const keep = u => { urls.push(u); return u; };
  const closeAllMenus = except => {
    document.querySelectorAll('.more-menu').forEach(m => { if (m !== except) m.hidden = true; });
  };
  document.addEventListener('click', () => closeAllMenus(null));
  const freeUrls = () => { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; };

  function openLightbox(src, cap) {
    const lb = document.querySelector('#lightbox'), body = document.querySelector('#lb-body'), capEl = document.querySelector('#lb-cap');
    if (!lb || !body) return;
    body.textContent = '';
    body.style.transition = '';
    body.style.transform = '';
    lb.style.transition = '';
    lb.style.background = '';
    body.append(h('img', { src, alt: '' }));
    if (capEl) capEl.textContent = cap || '';
    document.body.classList.add('lb-open');
    lb.hidden = false;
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
        timeEl.textContent = e.pending ? 'Очікує відправки' : 'Аудіо недоступне';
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
    }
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
        const srcPath = m.full || m.view;
        let url = '';
        const cachedBlob = !m.blob && m.name && window.CSCircleCache ? await window.CSCircleCache.get(m.name) : null;
        if (m.blob) url = keep(URL.createObjectURL(m.blob));
        else if (cachedBlob) url = keep(URL.createObjectURL(cachedBlob));
        else if (srcPath) url = keep(URL.createObjectURL(await cloud.getMedia(srcPath)));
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

    if (!m.thumb) {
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
      wrap.append(h('img', { alt: '', src: u, onclick: () => openLightbox(u, capText) }));
      return wrap;
    }
    if (m.kind === 'image' || m.kind === 'video') {
      if (path) {
        const img = h('img', { alt: m.title || '', class: 'ph', loading: 'lazy' });
        wrap.append(img);
        cloud.getMedia(m.kind === 'image' && m.view ? m.view : (m.thumb || path)).then(b => {
          const u = keep(URL.createObjectURL(b));
          img.src = u; img.classList.remove('ph');
          img.onclick = () => openLightbox(u, capText);
        }).catch(() => img.replaceWith(h('div', { class: 'cnote', text: 'Превʼю недоступне' })));
      } else {
        wrap.append(h('div', { class: 'cnote', text: (m.kind === 'video' ? 'Відео' : 'Фото') + ': ' + m.name }));
      }
      if (m.kind === 'video' && !compactMulti) wrap.append(h('div', { class: 'cnote', text: 'Відео (оригінал на ПК)' }));
    } else if (m.kind === 'audio') {
      if (m.blob || m.full) {
        wrap.append(voicePlayerEl(m, e));
      } else {
        wrap.append(h('div', { class: 'cnote', text: 'Аудіо: ' + (m.title || m.name) + (e.pending ? '' : ' (на ПК)') }));
      }
    } else {
      wrap.append(h('div', { class: 'cnote', text: 'Файл: ' + (m.title || m.name) }));
    }
    return wrap;
  }

  function entryEl(e, onMutate) {
    const imgs = (e.media || []).filter(m => m.kind === 'image' || m.kind === 'video');
    const others = (e.media || []).filter(m => m.kind !== 'image' && m.kind !== 'video');
    const hasVisual = imgs.length > 0;
    const el = h('article', { class: 'cen' + (hasVisual ? ' media-first' : '') + (e.id === focusId ? ' focus' : '') });
    const body = h('div', { class: 'cbody' });

    if (imgs.length > 1) {
      const grid = h('div', { class: 'cm-grid' });
      imgs.forEach(m => grid.append(mediaEl(m, e, true)));
      body.append(grid);
    } else {
      imgs.forEach(m => body.append(mediaEl(m, e, false)));
    }

    const txt = e.kind === 'note' || e.kind === 'post' ? e.text : e.caption;
    if (txt) {
      const ctxEl = h('div', { class: 'ctx', text: txt });
      body.append(ctxEl);
      requestAnimationFrame(() => {
        if (ctxEl.scrollHeight > 142) {
          ctxEl.classList.add('ctx-clamp');
          ctxEl.onclick = ev => {
            ev.stopPropagation();
            ctxEl.classList.toggle('ctx-expanded');
          };
        }
      });
    }
    others.forEach(m => body.append(mediaEl(m, e, false)));
    (e.links || []).forEach(l => {
      if (/^https?:\/\//.test(l.url)) body.append(h('a', { class: 'clnk', href: l.url, target: '_blank', rel: 'noopener noreferrer', text: l.title || l.url }));
    });

    const pLabel = e.pending === 'queued' ? 'очікує відправки' : e.pending === 'sending' ? 'надсилається' : e.pending === 'sent' ? 'надіслано, чекає на ПК' : e.pending === 'failed' ? 'помилка відправки' : '';
    const meta = [e.time ? e.time.slice(0, 5) : '', e.private ? '🔒' : '', pLabel].filter(Boolean).join(' · ');
    const act = h('div', { class: 'cact', hidden: true });
    const menu = h('div', { class: 'more-menu', hidden: true },
      h('button', { type: 'button', text: 'Змінити', onclick: () => { menu.hidden = true; editEntryInline(e, body, act, onMutate); } }),
      h('button', { class: 'danger', type: 'button', text: 'Видалити', onclick: async () => { menu.hidden = true; if (!confirm('Видалити запис? На ПК він піде в кошик.')) return; markDeletedLocal(e.id); await cloud.deleteEntry(e); onMutate(); } })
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
      const lite = dayDocs.map(d => ({
        date: d.date,
        entries: (d.entries || []).map(e => Object.assign({}, e, {
          media: (e.media || []).map(m => Object.assign({}, m, { blob: null }))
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
    const sent = a.timeline.querySelector('#tl-sentinel');
    if (sent) { sent.hidden = false; }
    try {
      const slice = tlDates.slice(tlCursor, tlCursor + TL_BATCH);
      tlCursor += slice.length;
      const results = await Promise.all(slice.map(item => cloud.getDay(item.date).catch(() => ({ date: item.date, entries: [] }))));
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
    initLoader.remove();
    tlDates = ld.dates || [];
    if (!tlDates.length) {
      tlLoaded = true; tlDirty = false; tlSig = '';
      a.timeline.append(h('p', { class: 'empty', text: ld.error ? ld.error.msg : 'В архіві ще немає записів. Натисніть «+», щоб додати перший спогад.' }));
      return;
    }
    const firstSlice = tlDates.slice(0, TL_BATCH);
    const firstDocs = await Promise.all(firstSlice.map(item => cloud.getDay(item.date, { force }).catch(() => ({ date: item.date, entries: [] }))));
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

  let quietBusy = false;
  async function syncTimelineQuiet(force) {
    if (quietBusy || !tlLoaded) return;
    quietBusy = true;
    try {
      const ld = await cloud.listDates({ force: !!force });
      const freshDates = ld.dates || [];
      if (!freshDates.length) return;
      const firstSlice = freshDates.slice(0, TL_BATCH);
      const firstDocs = await Promise.all(firstSlice.map(item => cloud.getDay(item.date, { force: !!force }).catch(() => ({ date: item.date, entries: [] }))));
      const newSig = snapSig(freshDates, firstDocs);
      const mapped = firstDocs.map((d, idx) => ({ date: firstSlice[idx].date, entries: d.entries || [] }));
      saveTlSnap(freshDates, mapped);
      if (newSig !== tlSig) {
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
        h('button', { class: 'chip', type: 'button', text: 'Додати в цей день', onclick: () => a.openComposer(sel) })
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

  function buildStandaloneHtml(ch) {
    const theme = ch.theme || 'auto';
    const body = (ch.days || []).map(d => {
      const itemsHtml = d.entries.map(e => {
        const txt = e.kind === 'note' || e.kind === 'post' ? e.text : e.caption;
        return `<div class="entry">${txt ? `<p>${escHtml(txt)}</p>` : ''}${(e.media || []).map(m => `<p class="meta">📎 ${escHtml(m.name)}</p>`).join('')}</div>`;
      }).join('');
      return `<section class="day"><h2>${escHtml(d.date)}</h2>${itemsHtml}</section>`;
    }).join('');
    return `<!doctype html><html lang="uk" data-theme="${escHtml(theme)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(ch.title)}</title><style>body{font:17px/1.6 -apple-system,system-ui,sans-serif;max-width:740px;margin:0 auto;padding:32px 20px;background:#1c1c1e;color:#f5f5f7}h1{font-size:36px;margin:0 0 8px}.sub{color:#98989f;margin:0 0 28px}.day{border-top:1px solid #3a3a3d;padding-top:20px;margin-top:24px}.entry{margin:14px 0}.meta{color:#98989f;font-size:13px}</style></head><body><h1>${escHtml(ch.title)}</h1><p class="sub">${escHtml(ch.subtitle || '')} · ${escHtml(ch.period || '')}</p>${body}<footer>Створено в Chapters</footer></body></html>`;
  }

  async function shareChapter(ch) {
    const htmlStr = buildStandaloneHtml(ch);
    const filename = (ch.title || 'chapter').replace(/[^a-zA-Zа-яА-ЯіїєґІЇЄҐ0-9_-]+/g, '_') + '.html';
    const file = new File([htmlStr], filename, { type: 'text/html' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ title: ch.title, files: [file] }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const u = URL.createObjectURL(file);
    const link = h('a', { href: u, download: filename });
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(u), 2000);
  }

  function viewChapter(ch) {
    openChapterModal((panel, close) => {
      panel.append(h('div', { class: 'ph' }, h('b', { text: 'Перегляд Chapter' }), h('button', { class: 'link', type: 'button', text: 'Закрити', onclick: close })));
      const rd = h('div', { class: 'ch-reader' });
      if (ch.coverPath) {
        const im = h('img', { class: 'ch-hero-img', alt: '' });
        cloud.getMedia(ch.coverPath).then(b => { im.src = keep(URL.createObjectURL(b)); }).catch(() => im.remove());
        rd.append(im);
      }
      rd.append(h('h1', { text: ch.title }), h('p', { class: 'sub', text: [ch.subtitle, ch.period].filter(Boolean).join(' · ') }));
      (ch.days || []).forEach(d => {
        const dt = new Date(d.date + 'T12:00');
        rd.append(h('div', { class: 'tl-month', text: dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' }) }));
        d.entries.forEach(e => {
          const txt = e.kind === 'note' || e.kind === 'post' ? e.text : e.caption;
          const card = h('div', { class: 'cen' });
          (e.media || []).forEach(m => card.append(mediaEl(m, e, false)));
          if (txt) card.append(h('div', { class: 'ctx', text: txt }));
          rd.append(card);
        });
      });
      panel.append(rd);
    });
  }

  function editOrCreateChapter(existing) {
    openChapterModal((panel, close) => {
      panel.append(h('div', { class: 'ph' }, h('b', { text: existing ? 'Редагувати Chapter' : 'Новий Chapter' }), h('button', { class: 'link', type: 'button', text: 'Скасувати', onclick: close })));
      const tInp = h('input', { type: 'text', placeholder: 'Назва глави', value: existing ? existing.title : '' });
      const sInp = h('input', { type: 'text', placeholder: 'Короткий підзаголовок (необов’язково)', value: existing ? (existing.subtitle || '') : '' });
      const dFrom = h('input', { type: 'date', value: existing ? existing.start : addDays(today, -30) });
      const dTo = h('input', { type: 'date', value: existing ? existing.end : today });
      const thSel = h('select', {}, ['auto', 'dark', 'light', 'paper'].map(v => h('option', { value: v, text: { auto: 'Авто', dark: 'Темна', light: 'Світла', paper: 'Папір' }[v] })));
      thSel.value = (existing && existing.theme) || 'auto';
      const saveBtn = h('button', { class: 'primary', type: 'button', text: existing ? 'Зберегти зміни' : 'Створити Chapter' });
      saveBtn.onclick = async () => {
        const title = tInp.value.trim();
        if (!title) { tInp.focus(); return; }
        saveBtn.disabled = true; saveBtn.textContent = 'Збираю матеріали…';
        try {
          const start = dFrom.value <= dTo.value ? dFrom.value : dTo.value;
          const end = dFrom.value <= dTo.value ? dTo.value : dFrom.value;
          const ld = await cloud.listDates();
          const inRange = (ld.dates || []).filter(x => x.date >= start && x.date <= end).sort((x, y) => x.date.localeCompare(y.date));
          const days = []; let coverPath = existing ? existing.coverPath : null; let count = 0;
          for (const d of inRange) {
            const data = await cloud.getDay(d.date);
            if (!data.entries.length) continue;
            days.push({ date: d.date, entries: data.entries });
            count += data.entries.length;
            if (!coverPath) {
              const firstImg = data.entries.flatMap(e => e.media || []).find(m => m.kind === 'image' && (m.view || m.thumb));
              if (firstImg) coverPath = firstImg.view || firstImg.thumb;
            }
          }
          const ch = {
            id: existing ? existing.id : ('ch-' + Date.now()),
            title, subtitle: sInp.value.trim(), start, end,
            period: start === end ? start : `${start} — ${end}`,
            theme: thSel.value, coverPath, count, days,
            created: existing ? existing.created : Date.now(), source: 'local'
          };
          await cloud.saveLocalChapter(ch);
          close(); drawChapters();
        } finally { saveBtn.disabled = false; }
      };
      panel.append(
        h('label', { class: 'fl', text: 'Назва' }, tInp),
        h('label', { class: 'fl', text: 'Підзаголовок' }, sInp),
        h('div', { class: 'row' }, h('label', { class: 'dl', text: 'З ' }, dFrom), h('label', { class: 'dl', text: 'по ' }, dTo)),
        h('label', { class: 'fl', text: 'Оформлення' }, thSel),
        saveBtn
      );
    });
  }

  async function drawChapters() {
    a.chaptersRoot.textContent = '';
    const [cloudList, localList] = await Promise.all([cloud.listChapters(), cloud.listLocalChapters()]);
    const all = cloudList.concat(localList);
    a.chaptersRoot.append(
      h('div', { class: 'ch-top' },
        h('p', { text: all.length ? `Глав у бібліотеці: ${all.length}` : 'Збирайте вибрані періоди життя в окремі історії.' }),
        h('button', { class: 'ch-create-btn', type: 'button', text: 'Створити', onclick: () => editOrCreateChapter(null) })
      )
    );
    if (!all.length) {
      a.chaptersRoot.append(h('p', { class: 'empty', text: 'Поки немає жодного Chapter. Натисніть «Створити», щоб зібрати главу за обраний період із вашого архіву.' }));
      return;
    }
    const grid = h('div', { class: 'ch-grid' });
    all.forEach(ch => {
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
          h('button', { class: 'link', type: 'button', text: 'Змінити', onclick: () => editOrCreateChapter(ch) }),
          h('button', { class: 'link', type: 'button', text: 'Видалити', onclick: async () => { if (confirm(`Видалити Chapter «${ch.title}»? Записи в архіві залишаться.`)) { await cloud.deleteLocalChapter(ch.id); drawChapters(); } } })
        );
      }
      grid.append(h('article', { class: 'ch-card' }, cov, h('div', { class: 'ch-body' }, h('b', { text: ch.title }), ch.subtitle ? h('small', { text: ch.subtitle }) : null, h('small', { text: `Записів: ${ch.count || (ch.days ? ch.days.reduce((s, d) => s + d.entries.length, 0) : 0)}` }), acts)));
    });
    a.chaptersRoot.append(grid);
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
