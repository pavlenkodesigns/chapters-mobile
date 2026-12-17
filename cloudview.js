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
    if (m.kind === 'video') {
      const stopEv = ev => ev.stopPropagation();
      const vidSrcPath = m.full || (m.view && /\.(mp4|mov|webm|m4v|ogv)(\?|$)/i.test(m.view) ? m.view : '');
      const mountVideo = (blobOrUrl, posterUrl) => {
        const url = typeof blobOrUrl === 'string' ? blobOrUrl : keep(URL.createObjectURL(blobOrUrl));
        const v = h('video', {
          class: 'cv-video',
          controls: true,
          playsinline: true,
          preload: 'metadata',
          src: url,
          onclick: stopEv,
          ontouchstart: stopEv
        });
        v.setAttribute('webkit-playsinline', '');
        v.setAttribute('playsinline', '');
        if (posterUrl) v.poster = posterUrl;
        wrap.replaceChildren(v);
      };
      if (m.blob) {
        mountVideo(m.blob, '');
        return wrap;
      }
      const thumbPath = m.thumb || (m.view && /\.(jpe?g|png|webp|gif)(\?|$)/i.test(m.view) ? m.view : '');
      if (thumbPath || vidSrcPath) {
        const ph = h('img', { alt: m.title || '', class: 'ph', loading: 'lazy' });
        wrap.append(ph);
        let posterUrl = '';
        const loadPoster = thumbPath
          ? cloud.getMedia(thumbPath).then(b => {
              posterUrl = keep(URL.createObjectURL(b));
              ph.src = posterUrl; ph.classList.remove('ph');
              return posterUrl;
            }).catch(() => '')
          : Promise.resolve('');
        if (vidSrcPath) {
          Promise.all([loadPoster, cloud.getMedia(vidSrcPath).catch(() => null)]).then(([pUrl, vb]) => {
            if (vb && (/^video\//i.test(vb.type || '') || /\.(mp4|mov|webm|m4v|ogv)$/i.test(vidSrcPath))) {
              mountVideo(vb, pUrl);
            } else if (!pUrl) {
              wrap.replaceChildren(h('div', { class: 'cnote', text: 'Відео недоступне: ' + (m.name || '') }));
            } else if (!compactMulti) {
              ph.onclick = () => openLightbox(pUrl, capText);
              wrap.append(h('div', { class: 'cnote', text: 'Відео (оригінал на ПК)' }));
            }
          });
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
          img.onclick = () => openLightbox(u, capText);
        }).catch(() => img.replaceWith(h('div', { class: 'cnote', text: 'Превʼю недоступне' })));
      } else {
        wrap.append(h('div', { class: 'cnote', text: 'Фото: ' + (m.name || '') }));
      }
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

  const MAX_EMBED_SINGLE = 20 * 1024 * 1024;  // 20 МБ на один файл для HTML-вбудовування
  const MAX_EMBED_TOTAL  = 45 * 1024 * 1024;  // 45 МБ сумарно, щоб не переповнити памʼять Safari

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
        h('b', { text: 'Експорт Chapter' }),
        lbl,
        h('div', { class: 'ch-export-bar' }, barFill),
        sub
      )
    );
    document.body.append(el);
    return {
      update(done, total, bytes, note) {
        const pct = total ? Math.round((done / total) * 100) : 100;
        barFill.style.width = pct + '%';
        lbl.textContent = note || `Вбудовую медіа: ${done} з ${total} · ${fmtMb(bytes)}`;
      },
      close() { el.remove(); }
    };
  }

  async function buildStandaloneHtml(ch, onProgress) {
    const themeMode = ch.theme || 'dark';
    const focus = formatFocus(ch.coverFocus);
    let totalBytes = 0;
    const skipped = [];

    const tasks = [];
    if (ch.coverPath) tasks.push({ type: 'cover' });
    (ch.days || []).forEach(d => {
      (d.entries || []).forEach(e => {
        (e.media || []).forEach(() => tasks.push({ type: 'media' }));
      });
    });
    const totalTasks = tasks.length;
    let doneTasks = 0;
    const tick = async (note) => {
      if (onProgress) onProgress(doneTasks, totalTasks, totalBytes, note);
      await new Promise(r => setTimeout(r, 0));
    };

    const loadAndEmbed = async (m, label, allowThumbFallback) => {
      let blob = null;
      let usedThumbOnly = false;
      try {
        if (m && m.blob) {
          blob = m.blob;
        } else if (m && typeof m === 'string') {
          blob = await cloud.getMedia(m);
        } else if (m) {
          if (m.kind === 'image') {
            const p = m.view || m.thumb;
            if (p) blob = await cloud.getMedia(p);
          } else if (m.kind === 'video') {
            const vp = m.full || (m.view && /\.(mp4|mov|webm|m4v|ogv)(\?|$)/i.test(m.view) ? m.view : '');
            if (vp) {
              blob = await cloud.getMedia(vp).catch(() => null);
              if (blob && !/^video\//i.test(blob.type || '') && !/\.(mp4|mov|webm|m4v|ogv)$/i.test(vp)) blob = null;
            }
            if (!blob && allowThumbFallback && m.thumb) {
              blob = await cloud.getMedia(m.thumb).catch(() => null);
              if (blob) usedThumbOnly = true;
            }
          } else if (m.kind === 'audio') {
            const ap = m.full || m.view;
            if (ap) blob = await cloud.getMedia(ap);
          }
        }
      } catch (err) {
        skipped.push(`${label} (помилка завантаження)`);
        return null;
      }
      if (!blob) {
        skipped.push(`${label} (недоступно на пристрої)`);
        return null;
      }
      if (blob.size > MAX_EMBED_SINGLE) {
        skipped.push(`${label} (${fmtMb(blob.size)} — більше ліміту ${fmtMb(MAX_EMBED_SINGLE)})`);
        return null;
      }
      if (totalBytes + blob.size > MAX_EMBED_TOTAL) {
        skipped.push(`${label} (перевищено загальний ліміт ${fmtMb(MAX_EMBED_TOTAL)})`);
        return null;
      }
      try {
        const dataUrl = await blobToDataUrl(blob);
        totalBytes += blob.size;
        return { dataUrl, mime: blob.type || '', usedThumbOnly, size: blob.size };
      } catch (err) {
        skipped.push(`${label} (не вдалося закодувати)`);
        return null;
      }
    };

    let coverHtml = '';
    if (ch.coverPath) {
      const cRes = await loadAndEmbed(ch.coverPath, 'Обкладинка', false);
      doneTasks++;
      await tick();
      if (cRes && cRes.dataUrl) {
        coverHtml = `<div class="hero-wrap"><img class="hero" src="${cRes.dataUrl}" alt="" style="object-position:${escHtml(focus)}"></div>`;
      }
    }

    const daySections = [];
    for (const d of (ch.days || [])) {
      if (!d.entries || !d.entries.length) continue;
      const dt = new Date(d.date + 'T12:00');
      const dTitle = isNaN(dt) ? d.date : dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' });
      const entryParts = [];
      for (const e of d.entries) {
        const txt = (e.kind === 'note' || e.kind === 'post') ? e.text : e.caption;
        const mParts = [];
        for (const m of (e.media || [])) {
          const isCircle = m.kind === 'video' && (/circle|video_note/i.test(m.name || '') || e.kind === 'video_note');
          const lbl = m.name || m.title || m.kind || 'файл';
          if (m.kind === 'image') {
            const res = await loadAndEmbed(m, lbl, false);
            if (res) mParts.push(`<img class="ex-img" src="${res.dataUrl}" alt="${escHtml(m.title || '')}" onclick="openLb(this.src)">`);
          } else if (m.kind === 'video') {
            let posterAttr = '';
            if (m.thumb) {
              try {
                const pb = await cloud.getMedia(m.thumb);
                if (pb && pb.size <= 3 * 1024 * 1024 && totalBytes + pb.size <= MAX_EMBED_TOTAL) {
                  const pUrl = await blobToDataUrl(pb);
                  totalBytes += pb.size;
                  posterAttr = ` poster="${pUrl}"`;
                }
              } catch (err) {}
            }
            const res = await loadAndEmbed(m, lbl, true);
            if (res && !res.usedThumbOnly) {
              mParts.push(`<video class="${isCircle ? 'ex-circle' : 'ex-vid'}" controls playsinline webkit-playsinline preload="metadata"${posterAttr} src="${res.dataUrl}"></video>`);
            } else if (res && res.usedThumbOnly) {
              mParts.push(`<div class="ex-vid-stub"><img class="ex-img" src="${res.dataUrl}" alt=""><div class="meta">Відео (оригінал на ПК): ${escHtml(lbl)}</div></div>`);
            }
          } else if (m.kind === 'audio') {
            const res = await loadAndEmbed(m, lbl, false);
            if (res) mParts.push(`<audio class="ex-aud" controls src="${res.dataUrl}"></audio>`);
          } else {
            mParts.push(`<p class="meta">📎 ${escHtml(lbl)}</p>`);
          }
          doneTasks++;
          await tick();
        }
        if (mParts.length || txt) {
          entryParts.push(`<article class="entry">${mParts.join('')}${txt ? `<p class="txt">${escHtml(txt)}</p>` : ''}</article>`);
        }
      }
      if (entryParts.length) {
        daySections.push(`<section class="day"><h2>${escHtml(dTitle)}</h2>${entryParts.join('')}</section>`);
      }
    }

    const html = `<!doctype html><html lang="uk" data-theme="${escHtml(themeMode)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${escHtml(ch.title || 'Chapter')}</title><style>
:root{--bg:#0b0b0d;--fg:#f5f5f7;--mut:#98989f;--line:rgba(255,255,255,.12);--card:#161618}
html[data-theme="light"]{--bg:#f5f5f7;--fg:#111114;--mut:#6e6e73;--line:rgba(0,0,0,.1);--card:#fff}
html[data-theme="paper"]{--bg:#f4efe6;--fg:#24201a;--mut:#6b6154;--line:rgba(36,32,26,.12);--card:#fbf8f2}
@media (prefers-color-scheme:light){html[data-theme="auto"]{--bg:#f5f5f7;--fg:#111114;--mut:#6e6e73;--line:rgba(0,0,0,.1);--card:#fff}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16.5px/1.58 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
.hero-wrap{width:100%;max-height:70vh;aspect-ratio:4/3;overflow:hidden;background:var(--card)}
.hero{width:100%;height:100%;object-fit:cover;display:block}
.wrap{max-width:720px;margin:0 auto;padding:24px 18px 56px}
.head{text-align:center;margin-bottom:28px}
.period{font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--mut);margin-bottom:8px}
h1{font-size:32px;line-height:1.15;letter-spacing:-.025em;margin:0}
.sub{color:var(--mut);margin:10px 0 0;font-size:16px}
.day{border-top:0.5px solid var(--line);padding-top:22px;margin-top:26px}
.day h2{font-size:13px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--mut);text-align:center;margin:0 0 16px}
.entry{margin:0 0 20px}
.ex-img{width:100%;height:auto;max-height:82vh;object-fit:contain;border-radius:16px;display:block;margin:0 0 10px;background:var(--card);cursor:zoom-in}
.ex-vid{width:100%;height:auto;max-height:78vh;border-radius:16px;display:block;margin:0 0 10px;background:#000}
.ex-circle{width:240px;height:240px;object-fit:cover;border-radius:50%;display:block;margin:0 auto 10px;background:#000}
.ex-aud{width:100%;display:block;margin:0 0 10px}
.txt{margin:6px 0 0;white-space:pre-wrap}
.meta{color:var(--mut);font-size:13px;margin:4px 0}
footer{text-align:center;color:var(--mut);font-size:12px;margin-top:40px;padding-top:18px;border-top:0.5px solid var(--line)}
.lb{position:fixed;inset:0;background:rgba(0,0,0,.95);display:none;align-items:center;justify-content:center;z-index:99;padding:16px}
.lb.on{display:flex}
.lb img{max-width:100%;max-height:100%;object-fit:contain}
</style></head><body>${coverHtml}<div class="wrap"><header class="head"><div class="period">${escHtml(ch.period || fmtChPeriod(ch.start, ch.end))}</div><h1>${escHtml(ch.title || 'Chapter')}</h1>${ch.subtitle ? `<p class="sub">${escHtml(ch.subtitle)}</p>` : ''}</header>${daySections.join('')}<footer>Створено в Chapters</footer></div><div id="lb" class="lb" onclick="this.classList.remove('on')"><img id="lbi" alt=""></div><script>function openLb(s){document.getElementById('lbi').src=s;document.getElementById('lb').classList.add('on');}<\/script></body></html>`;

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
        alert(`Chapter експортовано (${fmtMb(file.size)}), але деякі файли пропущено:\n• ` + skipped.slice(0, 8).join('\n• ') + (skipped.length > 8 ? `\n…та ще ${skipped.length - 8}` : ''));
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
      alert('Не вдалося експортувати Chapter: ' + (e && e.message ? e.message : 'невідома помилка'));
    }
  }

  const CH_THEMES = {
    auto:  { label: 'Авто',   desc: 'Системна',  cls: 'ch-theme-dark' },
    dark:  { label: 'Темна',  desc: 'Обсидіан',  cls: 'ch-theme-dark' },
    light: { label: 'Світла', desc: 'Чиста',     cls: 'ch-theme-light' },
    paper: { label: 'Папір',  desc: 'Тепла',     cls: 'ch-theme-paper' }
  };
  const chThemeClass = t => {
    if (t === 'light') return 'ch-theme-light';
    if (t === 'paper') return 'ch-theme-paper';
    if (t === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) return 'ch-theme-light';
    return 'ch-theme-dark';
  };
  const formatFocus = f => (f && typeof f.x === 'number' && typeof f.y === 'number') ? `${f.x.toFixed(1)}% ${f.y.toFixed(1)}%` : '50% 50%';
  const fmtChPeriod = (s, e) => {
    if (!s && !e) return '';
    const f = d => {
      const dt = new Date(d + 'T12:00');
      return isNaN(dt) ? d : dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short', year: 'numeric' });
    };
    return s === e ? f(s) : `${f(s)} — ${f(e)}`;
  };
  const entryKey = (dayDate, e, idx) => e.id ? `${dayDate}:${e.id}` : `${dayDate}:#${idx}`;
  const mediaKey = (ek, m, mi) => `${ek}:m${mi}:${m.view || m.thumb || m.path || mi}`;

  function buildChapterReader(ch) {
    const rd = h('div', { class: 'ch-reader ch-reader-pub ' + chThemeClass(ch.theme) });
    if (ch.coverPath) {
      const heroWrap = h('div', { class: 'ch-hero-wrap' });
      const im = h('img', { class: 'ch-hero-img', alt: '' });
      im.style.objectPosition = formatFocus(ch.coverFocus);
      cloud.getMedia(ch.coverPath).then(b => { im.src = keep(URL.createObjectURL(b)); }).catch(() => heroWrap.remove());
      heroWrap.append(im);
      rd.append(heroWrap);
    }
    const head = h('div', { class: 'ch-pub-head' },
      h('div', { class: 'ch-pub-period', text: ch.period || fmtChPeriod(ch.start, ch.end) }),
      h('h1', { class: 'ch-pub-title', text: ch.title || 'Без назви' }),
      ch.subtitle ? h('p', { class: 'ch-pub-sub', text: ch.subtitle }) : null
    );
    rd.append(head);
    (ch.days || []).forEach(d => {
      if (!d.entries || !d.entries.length) return;
      const dt = new Date(d.date + 'T12:00');
      rd.append(h('div', { class: 'ch-pub-day', text: isNaN(dt) ? d.date : dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' }) }));
      d.entries.forEach(e => {
        const txt = e.kind === 'note' || e.kind === 'post' ? e.text : e.caption;
        const card = h('div', { class: 'ch-pub-entry' });
        const ms = e.media || [];
        if (ms.length) {
          const mg = h('div', { class: 'ch-pub-media' + (ms.length > 1 ? ' multi' : '') });
          ms.forEach(m => mg.append(mediaEl(m, e, false)));
          card.append(mg);
        }
        if (txt) card.append(h('div', { class: 'ch-pub-text', text: txt }));
        if (ms.length || txt) rd.append(card);
      });
    });
    return rd;
  }

  function viewChapter(ch) {
    const old = document.querySelector('#ch-wizard');
    if (old) old.remove();
    const wrap = h('div', { id: 'ch-wizard', class: 'ch-wiz ' + chThemeClass(ch.theme) });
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
        h('div', { class: 'ch-wiz-step-lbl', text: 'Chapter' }),
        h('span', { class: 'ch-wiz-spacer' })
      ),
      h('div', { class: 'ch-wiz-body ch-view-body' }, buildChapterReader(ch))
    );
    document.body.append(wrap);
    requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('is-open')));
  }

  function editOrCreateChapter(existing) {
    const prev = document.querySelector('#ch-wizard');
    if (prev) prev.remove();

    const state = {
      step: 1,
      start: existing ? existing.start : addDays(today, -30),
      end: existing ? existing.end : today,
      title: existing ? (existing.title || '') : '',
      subtitle: existing ? (existing.subtitle || '') : '',
      theme: (existing && existing.theme) || 'dark',
      coverPath: existing ? (existing.coverPath || null) : null,
      coverFocus: existing && existing.coverFocus ? Object.assign({}, existing.coverFocus) : { x: 50, y: 50 },
      allDates: [],
      loadedRange: '',
      daysData: [], // [{ date, entries }]
      excludedEntries: new Set(),
      excludedMedia: new Set(),
      excludedText: new Set(),
      filter: 'all', // all | image | video | text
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

    wrap.append(
      h('div', { class: 'ch-wiz-head' },
        h('div', { class: 'ch-wiz-top' }, topLeft, stepLbl, topRight),
        progBar
      ),
      body,
      foot
    );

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
      state.daysData.forEach(d => {
        d.entries.forEach((e, idx) => {
          const ek = entryKey(d.date, e, idx);
          if (state.excludedEntries.has(ek)) return;
          (e.media || []).forEach((m, mi) => {
            if (m.kind !== 'image') return;
            const p = m.view || m.thumb;
            if (!p) return;
            if (state.excludedMedia.has(mediaKey(ek, m, mi))) return;
            if (!out.includes(p)) out.push(p);
          });
        });
      });
      return out;
    };

    const buildFilteredDays = () => {
      const out = [];
      let count = 0, mediaCnt = 0, textCnt = 0;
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
          count++;
          mediaCnt += keptMedia.length;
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
      state.loadingRange = true;
      renderStep();
      try {
        await datesReady;
        const inRange = state.allDates.filter(x => x.date >= start && x.date <= end);
        const results = await Promise.all(inRange.map(d => cloud.getDay(d.date).then(data => ({ date: d.date, entries: (data && data.entries) || [] })).catch(() => ({ date: d.date, entries: [] }))));
        state.daysData = results.filter(d => d.entries.length > 0);
        state.loadedRange = key;
        const photos = selectedPhotoPaths();
        if (!state.coverPath || !photos.includes(state.coverPath)) {
          state.coverPath = photos[0] || null;
        }
      } finally {
        state.loadingRange = false;
      }
    };

    const updateChrome = () => {
      stepLbl.textContent = `Крок ${state.step} з 4`;
      topLeft.textContent = state.step === 1 ? 'Скасувати' : '← Назад';
      topLeft.onclick = () => {
        if (state.step === 1) close();
        else { state.step--; renderStep(); }
      };
      progBar.querySelectorAll('span').forEach(sp => {
        const n = Number(sp.dataset.step);
        sp.classList.toggle('on', n <= state.step);
      });
      topRight.textContent = '';
      footMeta.textContent = '';
      nextBtn.disabled = false;

      if (state.step === 1) {
        const inRange = state.allDates.filter(x => x.date >= state.start && x.date <= state.end);
        const entriesEst = inRange.reduce((s, d) => s + (d.count || 0), 0);
        if (state.allDates.length) {
          footMeta.textContent = inRange.length ? `Днів в архіві: ${inRange.length}${entriesEst ? ` · Записів: ${entriesEst}` : ''}` : 'У цьому періоді немає записів';
        }
        nextBtn.textContent = 'Далі';
        nextBtn.onclick = async () => {
          state.step = 2;
          await loadRangeData();
          renderStep();
        };
      } else if (state.step === 2) {
        const c = countSelectedItems();
        topRight.textContent = c.total ? `${c.total}` : '';
        footMeta.textContent = c.total ? `Обрано: ${c.total} (${c.mediaCnt} медіа, ${c.textCnt} текст)` : 'Оберіть хоча б 1 матеріал';
        nextBtn.textContent = 'Далі';
        nextBtn.disabled = state.loadingRange || c.total === 0;
        nextBtn.onclick = () => {
          const photos = selectedPhotoPaths();
          if (!state.coverPath || !photos.includes(state.coverPath)) state.coverPath = photos[0] || null;
          state.step = 3;
          renderStep();
        };
      } else if (state.step === 3) {
        footMeta.textContent = 'Перевірте назву та обкладинку';
        nextBtn.textContent = 'Передпрогляд';
        nextBtn.disabled = !state.title.trim();
        nextBtn.onclick = () => {
          if (!state.title.trim()) return;
          state.step = 4;
          renderStep();
        };
      } else {
        const filtered = buildFilteredDays();
        footMeta.textContent = `${filtered.days.length} дн. · ${filtered.count} зап.`;
        nextBtn.textContent = state.saving ? 'Зберігаю…' : (existing ? 'Зберегти зміни' : 'Створити Chapter');
        nextBtn.disabled = state.saving || !filtered.days.length;
        nextBtn.onclick = async () => {
          if (state.saving) return;
          state.saving = true;
          updateChrome();
          try {
            const ch = {
              id: existing ? existing.id : ('ch-' + Date.now()),
              title: state.title.trim(),
              subtitle: state.subtitle.trim(),
              start: state.start,
              end: state.end,
              period: fmtChPeriod(state.start, state.end),
              theme: state.theme,
              coverPath: state.coverPath,
              coverFocus: state.coverFocus,
              count: filtered.count,
              days: filtered.days,
              created: existing ? existing.created : Date.now(),
              source: 'local'
            };
            await cloud.saveLocalChapter(ch);
            close();
            drawChapters();
          } finally {
            state.saving = false;
            updateChrome();
          }
        };
      }
    };

    const renderStep1 = () => {
      const box = h('div', { class: 'ch-wiz-pane' });
      box.append(
        h('h2', { class: 'ch-wiz-h', text: 'Оберіть період' }),
        h('p', { class: 'ch-wiz-sub', text: 'Вкажіть діапазон дат, з якого зібрати вашу історію.' })
      );

      const presets = [
        { label: '7 днів', fn: () => [addDays(today, -6), today] },
        { label: '30 днів', fn: () => [addDays(today, -29), today] },
        { label: 'Цей місяць', fn: () => { const d = new Date(); return [`${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`, today]; } },
        { label: 'Минулий місяць', fn: () => {
          const d = new Date();
          const f = new Date(d.getFullYear(), d.getMonth() - 1, 1);
          const l = new Date(d.getFullYear(), d.getMonth(), 0);
          return [`${f.getFullYear()}-${pad(f.getMonth() + 1)}-01`, `${l.getFullYear()}-${pad(l.getMonth() + 1)}-${pad(l.getDate())}`];
        }},
        { label: 'Цей рік', fn: () => [`${new Date().getFullYear()}-01-01`, today] }
      ];
      const pRow = h('div', { class: 'ch-wiz-presets' });
      presets.forEach(p => {
        const [ps, pe] = p.fn();
        const active = state.start === ps && state.end === pe;
        pRow.append(h('button', {
          type: 'button',
          class: 'ch-wiz-pill' + (active ? ' on' : ''),
          text: p.label,
          onclick: () => { state.start = ps; state.end = pe; renderStep(); }
        }));
      });
      box.append(pRow);

      const dFrom = h('input', { type: 'date', value: state.start, max: today });
      const dTo = h('input', { type: 'date', value: state.end, max: today });
      dFrom.onchange = () => { state.start = dFrom.value || today; if (state.start > state.end) state.end = state.start; renderStep(); };
      dTo.onchange = () => { state.end = dTo.value || today; if (state.end < state.start) state.start = state.end; renderStep(); };

      box.append(
        h('div', { class: 'ch-wiz-dates' },
          h('label', { class: 'ch-wiz-date-card' }, h('small', { text: 'З дати' }), dFrom),
          h('label', { class: 'ch-wiz-date-card' }, h('small', { text: 'По дату' }), dTo)
        )
      );

      const inRange = state.allDates.filter(x => x.date >= state.start && x.date <= state.end);
      const entriesEst = inRange.reduce((s, d) => s + (d.count || 0), 0);
      box.append(
        h('div', { class: 'ch-wiz-summary' },
          h('b', { text: fmtChPeriod(state.start, state.end) }),
          h('span', { text: state.allDates.length ? (inRange.length ? `Знайдено днів: ${inRange.length}${entriesEst ? ` · приблизно записів: ${entriesEst}` : ''}` : 'За цей період ще немає збережених записів.') : 'Завантаження статистики архіву…' })
        )
      );
      body.append(box);
    };

    const renderStep2 = () => {
      const box = h('div', { class: 'ch-wiz-pane' });
      box.append(
        h('h2', { class: 'ch-wiz-h', text: 'Дні та матеріали' }),
        h('p', { class: 'ch-wiz-sub', text: 'Натискайте на фото, відео чи нотатки, щоб миттєво виключити зайве.' })
      );
      if (state.loadingRange) {
        box.append(h('div', { class: 'ch-wiz-load' }, h('span', { class: 'spinner' }), h('span', { text: 'Завантажую матеріали періоду…' })));
        body.append(box);
        return;
      }
      if (!state.daysData.length) {
        box.append(h('p', { class: 'empty', text: 'У вибраному періоді немає записів. Поверніться назад і оберіть інші дати.' }));
        body.append(box);
        return;
      }

      const fRow = h('div', { class: 'ch-wiz-filters' });
      [['all', 'Усі'], ['image', 'Фото'], ['video', 'Відео'], ['text', 'Текст']].forEach(([k, lbl]) => {
        fRow.append(h('button', {
          type: 'button',
          class: 'ch-wiz-pill' + (state.filter === k ? ' on' : ''),
          text: lbl,
          onclick: () => { state.filter = k; renderStep(); }
        }));
      });
      const allExcluded = state.daysData.every(d => d.entries.every((e, idx) => state.excludedEntries.has(entryKey(d.date, e, idx))));
      fRow.append(h('button', {
        type: 'button',
        class: 'ch-wiz-link-act',
        text: allExcluded ? 'Обрати все' : 'Зняти все',
        onclick: () => {
          if (allExcluded) {
            state.excludedEntries.clear();
            state.excludedMedia.clear();
            state.excludedText.clear();
          } else {
            state.daysData.forEach(d => d.entries.forEach((e, idx) => state.excludedEntries.add(entryKey(d.date, e, idx))));
          }
          renderStep();
        }
      }));
      box.append(fRow);

      state.daysData.forEach(d => {
        const dt = new Date(d.date + 'T12:00');
        const dayLabel = isNaN(dt) ? d.date : dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' });
        const dayKeys = d.entries.map((e, idx) => entryKey(d.date, e, idx));
        const dayHasAny = dayKeys.some(k => !state.excludedEntries.has(k));

        const mediaItems = [];
        const textItems = [];
        d.entries.forEach((e, idx) => {
          const ek = entryKey(d.date, e, idx);
          const ms = e.media || [];
          const txt = (e.kind === 'note' || e.kind === 'post') ? e.text : e.caption;
          ms.forEach((m, mi) => {
            if (state.filter === 'image' && m.kind !== 'image') return;
            if (state.filter === 'video' && m.kind !== 'video') return;
            if (state.filter === 'text') return;
            mediaItems.push({ e, ek, m, mi, mk: mediaKey(ek, m, mi) });
          });
          if (txt && (state.filter === 'all' || state.filter === 'text')) {
            textItems.push({ e, ek, txt, isCaption: ms.length > 0 });
          }
        });
        if (!mediaItems.length && !textItems.length) return;

        const daySec = h('div', { class: 'ch-wiz-day' });
        daySec.append(
          h('div', { class: 'ch-wiz-day-head' },
            h('b', { text: dayLabel }),
            h('button', {
              type: 'button',
              class: 'ch-wiz-day-tog' + (dayHasAny ? ' on' : ''),
              text: dayHasAny ? 'Увімкнено' : 'Пропущено',
              onclick: () => {
                if (dayHasAny) dayKeys.forEach(k => state.excludedEntries.add(k));
                else dayKeys.forEach(k => state.excludedEntries.delete(k));
                renderStep();
              }
            })
          )
        );

        if (mediaItems.length) {
          const grid = h('div', { class: 'ch-wiz-mgrid' });
          mediaItems.forEach(({ ek, m, mk }) => {
            const on = !state.excludedEntries.has(ek) && !state.excludedMedia.has(mk);
            const tile = h('button', {
              type: 'button',
              class: 'ch-wiz-mtile' + (on ? ' on' : ' off'),
              onclick: () => {
                if (state.excludedEntries.has(ek)) {
                  state.excludedEntries.delete(ek);
                  state.excludedMedia.delete(mk);
                } else if (state.excludedMedia.has(mk)) {
                  state.excludedMedia.delete(mk);
                } else {
                  state.excludedMedia.add(mk);
                }
                renderStep();
              }
            });
            const srcPath = m.thumb || m.view;
            if (m.kind === 'image' && srcPath) {
              const im = h('img', { alt: '', loading: 'lazy' });
              cloud.getMedia(srcPath).then(b => { im.src = keep(URL.createObjectURL(b)); }).catch(() => {});
              tile.append(im);
            } else if (m.kind === 'video') {
              tile.append(h('span', { class: 'ch-wiz-vbadge', text: /^circle_/i.test(m.name || m.view || '') ? '● Кружок' : '▶ Відео' }));
            } else {
              tile.append(h('span', { class: 'ch-wiz-vbadge', text: '♪ Аудіо' }));
            }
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
              type: 'button',
              class: 'ch-wiz-tcard' + (on ? ' on' : ' off') + (isCaption ? ' is-cap' : ''),
              onclick: () => {
                if (state.excludedEntries.has(ek)) {
                  state.excludedEntries.delete(ek);
                  state.excludedText.delete(ek);
                } else if (state.excludedText.has(ek)) {
                  state.excludedText.delete(ek);
                } else {
                  state.excludedText.add(ek);
                }
                renderStep();
              }
            },
              h('div', { class: 'ch-wiz-tmeta' },
                isCaption ? h('small', { class: 'ch-wiz-caplbl', text: 'Підпис до медіа' }) : null,
                h('span', { class: 'ch-wiz-ttxt', text: txt.length > 140 ? txt.slice(0, 140) + '…' : txt })
              ),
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
      box.append(
        h('h2', { class: 'ch-wiz-h', text: 'Назва та оформлення' }),
        h('p', { class: 'ch-wiz-sub', text: 'Потягніть обкладинку пальцем, щоб налаштувати композицію кадру.' })
      );

      const photos = selectedPhotoPaths();
      if (state.coverPath) {
        const stage = h('div', { class: 'ch-wiz-cov-stage' });
        const img = h('img', { alt: '' });
        img.style.objectPosition = formatFocus(state.coverFocus);
        cloud.getMedia(state.coverPath).then(b => { img.src = keep(URL.createObjectURL(b)); }).catch(() => {});
        const hint = h('div', { class: 'ch-wiz-cov-hint', text: 'Потягніть фото пальцем' });
        stage.append(img, hint);

        let drag = null;
        stage.addEventListener('touchstart', ev => {
          if (ev.touches.length !== 1) return;
          drag = { x: ev.touches[0].clientX, y: ev.touches[0].clientY, fx: state.coverFocus.x, fy: state.coverFocus.y };
        }, { passive: true });
        stage.addEventListener('touchmove', ev => {
          if (!drag || ev.touches.length !== 1) return;
          const r = stage.getBoundingClientRect();
          const dx = (ev.touches[0].clientX - drag.x) / Math.max(1, r.width);
          const dy = (ev.touches[0].clientY - drag.y) / Math.max(1, r.height);
          state.coverFocus = {
            x: Math.max(0, Math.min(100, drag.fx - dx * 90)),
            y: Math.max(0, Math.min(100, drag.fy - dy * 90))
          };
          img.style.objectPosition = formatFocus(state.coverFocus);
          if (ev.cancelable) ev.preventDefault();
        }, { passive: false });
        stage.addEventListener('touchend', () => { drag = null; }, { passive: true });

        box.append(stage);
      }

      if (photos.length > 1) {
        const strip = h('div', { class: 'ch-wiz-cov-strip' });
        photos.slice(0, 24).forEach(p => {
          const b = h('button', {
            type: 'button',
            class: 'ch-wiz-cov-thumb' + (state.coverPath === p ? ' on' : ''),
            onclick: () => { state.coverPath = p; state.coverFocus = { x: 50, y: 50 }; renderStep(); }
          });
          const im = h('img', { alt: '', loading: 'lazy' });
          cloud.getMedia(p).then(bl => { im.src = keep(URL.createObjectURL(bl)); }).catch(() => {});
          b.append(im);
          strip.append(b);
        });
        box.append(strip);
      }

      const tInp = h('input', { type: 'text', class: 'ch-wiz-inp', placeholder: 'Назва глави', value: state.title });
      const sInp = h('input', { type: 'text', class: 'ch-wiz-inp', placeholder: 'Короткий підзаголовок (необов’язково)', value: state.subtitle });
      tInp.oninput = () => { state.title = tInp.value; updateChrome(); };
      sInp.oninput = () => { state.subtitle = sInp.value; };

      box.append(
        h('div', { class: 'ch-wiz-fields' },
          h('label', { class: 'ch-wiz-fl' }, h('small', { text: 'Назва' }), tInp),
          h('label', { class: 'ch-wiz-fl' }, h('small', { text: 'Підзаголовок' }), sInp)
        )
      );

      const thGrid = h('div', { class: 'ch-wiz-themes' });
      Object.entries(CH_THEMES).forEach(([k, info]) => {
        thGrid.append(h('button', {
          type: 'button',
          class: 'ch-wiz-thcard ' + info.cls + (state.theme === k ? ' on' : ''),
          onclick: () => { state.theme = k; renderStep(); }
        },
          h('span', { class: 'ch-wiz-thdot' }),
          h('b', { text: info.label }),
          h('small', { text: info.desc })
        ));
      });
      box.append(h('div', { class: 'ch-wiz-fl' }, h('small', { text: 'Оформлення' }), thGrid));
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
        theme: state.theme,
        coverPath: state.coverPath,
        coverFocus: state.coverFocus,
        count: filtered.count,
        days: filtered.days
      };
      const frame = h('div', { class: 'ch-wiz-preview-wrap' }, buildChapterReader(draft));
      body.append(frame);
    };

    const renderStep = () => {
      body.textContent = '';
      body.scrollTop = 0;
      if (state.step === 1) renderStep1();
      else if (state.step === 2) renderStep2();
      else if (state.step === 3) renderStep3();
      else renderStep4();
      updateChrome();
    };

    renderStep();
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
      const syncTxt = ch.source === 'cloud' ? 'Google Drive' : (ch.syncState === 'synced' ? 'Синхронізовано з Drive' : (ch.syncState === 'quota_full' ? 'Диск переповнено (локально)' : 'Очікує синхронізації'));
      grid.append(h('article', { class: 'ch-card' }, cov, h('div', { class: 'ch-body' }, h('b', { text: ch.title }), ch.subtitle ? h('small', { text: ch.subtitle }) : null, h('small', { text: `Записів: ${ch.count || (ch.days ? ch.days.reduce((s, d) => s + d.entries.length, 0) : 0)}` }), h('small', { class: 'ch-sync-badge', text: syncTxt }), acts)));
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
