/* Екрани «Архів» (Хронологія + День), «Chapters» і «Пошук». Працює через провайдера (cloud). Весь текст через textContent. */
(function () {
'use strict';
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
const MAX_EXPORT_BYTES = 25 * 1024 * 1024;
const blobToDataUrl = b => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsDataURL(b); });

function mount(a) {
  const cloud = a.cloud, T = new Date(), today = isoDay(T);
  let mode = 'timeline';
  let V = { y: T.getFullYear(), m: T.getMonth() + 1 }, sel = today, urls = [], focusId = null;
  let lbUrl = null, dayGen = 0, calGen = 0;

  const keep = (u, list) => { (list || urls).push(u); return u; };
  const freeUrls = (list) => { const arr = list || urls; arr.forEach(u => URL.revokeObjectURL(u)); arr.length = 0; };

  function closeLightbox() {
    const lb = document.querySelector('#lightbox');
    if (lb) lb.hidden = true;
    if (lbUrl) { URL.revokeObjectURL(lbUrl); lbUrl = null; }
  }
  function openLightbox(blobOrUrl, cap) {
    const lb = document.querySelector('#lightbox'), body = document.querySelector('#lb-body'), capEl = document.querySelector('#lb-cap');
    if (!lb || !body) return;
    if (lbUrl) { URL.revokeObjectURL(lbUrl); lbUrl = null; }
    let src = '';
    if (blobOrUrl instanceof Blob) { lbUrl = URL.createObjectURL(blobOrUrl); src = lbUrl; }
    else src = String(blobOrUrl || '');
    body.textContent = '';
    body.append(h('img', { src, alt: '' }));
    if (capEl) capEl.textContent = cap || '';
    lb.hidden = false;
  }
  const lbx = document.querySelector('#lbx'), lbEl = document.querySelector('#lightbox');
  if (lbx) lbx.onclick = closeLightbox;
  if (lbEl) lbEl.onclick = e => { if (e.target === lbEl) closeLightbox(); };

  /* ---------- рендер картки запису ---------- */
  function mediaEl(m, e, compactMulti, urlList) {
    const wrap = h('div', { class: 'cm' });
    const path = m.view || m.thumb;
    const capText = e.caption || m.title || '';
    if (m.blob && m.kind === 'image') {
      const u = keep(URL.createObjectURL(m.blob), urlList);
      wrap.append(h('img', { alt: '', src: u, onclick: () => openLightbox(m.blob, capText) }));
      return wrap;
    }
    if (m.kind === 'image' || m.kind === 'video') {
      if (path) {
        const img = h('img', { alt: m.title || '', class: 'ph', loading: 'lazy' });
        wrap.append(img);
        cloud.getMedia(m.kind === 'image' && m.view ? m.view : (m.thumb || path)).then(b => {
          const u = keep(URL.createObjectURL(b), urlList);
          img.src = u; img.classList.remove('ph');
          img.onclick = () => openLightbox(b, capText);
        }).catch(() => img.replaceWith(h('div', { class: 'cnote', text: 'Превʼю недоступне' })));
      } else {
        wrap.append(h('div', { class: 'cnote', text: (m.kind === 'video' ? 'Відео' : 'Фото') + ': ' + m.name }));
      }
      if (m.kind === 'video' && !compactMulti) wrap.append(h('div', { class: 'cnote', text: 'Відео (оригінал на ПК)' }));
    } else if (m.kind === 'audio') {
      if (m.blob) {
        wrap.append(h('audio', { controls: true, src: keep(URL.createObjectURL(m.blob), urlList) }));
      } else if (m.full) {
        const box = h('div');
        box.append(h('button', {
          class: 'chip', type: 'button', text: '▶ ' + (m.title || m.name),
          onclick: ev => {
            ev.target.disabled = true;
            cloud.getMedia(m.full).then(b => {
              box.textContent = '';
              box.append(h('audio', { controls: true, autoplay: true, src: keep(URL.createObjectURL(b), urlList) }));
            }).catch(() => { ev.target.disabled = false; ev.target.textContent = 'Не вдалося завантажити'; });
          }
        }));
        wrap.append(box);
      } else {
        wrap.append(h('div', { class: 'cnote', text: 'Аудіо: ' + (m.title || m.name) + (e.pending ? '' : ' (на ПК)') }));
      }
    } else {
      wrap.append(h('div', { class: 'cnote', text: 'Файл: ' + (m.title || m.name) }));
    }
    return wrap;
  }

  function entryEl(e, onMutate, urlList) {
    const imgs = (e.media || []).filter(m => m.kind === 'image' || m.kind === 'video');
    const others = (e.media || []).filter(m => m.kind !== 'image' && m.kind !== 'video');
    const hasVisual = imgs.length > 0;
    const el = h('article', { class: 'cen' + (hasVisual ? ' media-first' : '') + (e.id === focusId ? ' focus' : '') });
    const body = h('div', { class: 'cbody' });

    if (imgs.length > 1) {
      const grid = h('div', { class: 'cm-grid' });
      imgs.forEach(m => grid.append(mediaEl(m, e, true, urlList)));
      body.append(grid);
    } else {
      imgs.forEach(m => body.append(mediaEl(m, e, false, urlList)));
    }

    const txt = e.kind === 'note' || e.kind === 'post' ? e.text : e.caption;
    if (txt) body.append(h('div', { class: 'ctx', text: txt }));
    others.forEach(m => body.append(mediaEl(m, e, false, urlList)));
    (e.links || []).forEach(l => {
      if (/^https?:\/\//.test(l.url)) body.append(h('a', { class: 'clnk', href: l.url, target: '_blank', rel: 'noopener noreferrer', text: l.title || l.url }));
    });

    const pLabel = e.pending === 'queued' ? 'Збережено на телефоні' : e.pending === 'sending' ? 'Надсилається в Google Drive…' : e.pending === 'sent' ? 'Відправлено в Google Drive' : e.pending === 'failed' ? 'Помилка відправки' : 'Збережено в архіві';
    const meta = [e.time ? e.time.slice(0, 5) : '', e.private ? '🔒' : '', pLabel].filter(Boolean).join(' · ');
    const act = h('div', { class: 'cact' },
      h('button', { class: 'link', type: 'button', text: 'Змінити', onclick: () => editEntryInline(e, body, act, onMutate) }),
      h('button', { class: 'link', type: 'button', text: 'Видалити', onclick: async () => { if (!confirm('Видалити запис? На ПК він піде в кошик.')) return; await cloud.deleteEntry(e); onMutate(); } })
    );
    el.append(h('div', { class: 'cmeta', text: meta }), body, act);
    return el;
  }

  function editEntryInline(e, body, act, onMutate) {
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
  let tlDates = [], tlCursor = 0, tlBusy = false, tlLastY = null, tlLastM = null, tlObs = null, tlLoaded = new Set(), tlGen = 0;
  const TL_BATCH = 7;

  async function loadMoreTimeline() {
    if (tlBusy || tlCursor >= tlDates.length) return;
    tlBusy = true;
    const myGen = tlGen;
    const listBox = a.timeline.querySelector('.tl-list');
    const moreBtn = a.timeline.querySelector('.tl-more');
    if (moreBtn) { moreBtn.disabled = true; moreBtn.textContent = 'Завантаження…'; }
    let hadErr = false, errMsg = '';
    try {
      const target = Math.min(tlDates.length, tlCursor + TL_BATCH);
      while (tlCursor < target) {
        if (myGen !== tlGen) return;
        const item = tlDates[tlCursor];
        if (tlLoaded.has(item.date)) { tlCursor++; continue; }
        let d;
        try { d = await cloud.getDay(item.date); }
        catch (err) { hadErr = true; errMsg = (err && err.message) || 'Помилка завантаження.'; break; }
        if (myGen !== tlGen) return;
        if (d.error && !d.stale && (!d.entries || !d.entries.length)) {
          hadErr = true; errMsg = d.error.msg || 'Не вдалося завантажити день.'; break;
        }
        tlLoaded.add(item.date);
        tlCursor++;
        if (!d.entries || !d.entries.length) continue;
        const y = +item.date.slice(0, 4), m = +item.date.slice(5, 7);
        if (y !== tlLastY) { listBox.append(h('div', { class: 'tl-year', text: String(y) })); tlLastY = y; tlLastM = null; }
        if (m !== tlLastM) { listBox.append(h('div', { class: 'tl-month', text: MN[m - 1] })); tlLastM = m; }
        const dt = new Date(item.date + 'T12:00');
        const dayBox = h('section', { class: 'tl-day' },
          h('div', { class: 'tl-dh' },
            h('b', { text: dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', weekday: 'short' }) }),
            h('button', { class: 'link', type: 'button', text: 'Відкрити день', onclick: () => openDayMode(item.date) })
          )
        );
        d.entries.forEach(e => dayBox.append(entryEl(e, () => drawTimeline(false))));
        listBox.append(dayBox);
      }
    } finally {
      tlBusy = false;
      if (myGen === tlGen && moreBtn) {
        moreBtn.disabled = false;
        moreBtn.hidden = !hadErr && tlCursor >= tlDates.length;
        moreBtn.textContent = hadErr ? `${errMsg} Повторити` : 'Завантажити ще';
      }
    }
  }

  async function drawTimeline(force) {
    if (tlObs) { tlObs.disconnect(); tlObs = null; }
    freeUrls();
    const myGen = ++tlGen;
    a.timeline.textContent = '';
    tlLastY = null; tlLastM = null; tlCursor = 0; tlLoaded = new Set();
    let ld;
    try { ld = await cloud.listDates({ force }); }
    catch (e) { ld = { dates: [], error: { msg: (e && e.message) || 'Не вдалося завантажити список дат.' } }; }
    if (myGen !== tlGen) return;
    tlDates = ld.dates || [];
    if (!tlDates.length) {
      const box = h('div', { class: 'empty' }, h('p', { text: ld.error ? ld.error.msg : 'В архіві ще немає записів. Натисніть «+», щоб додати перший спогад.' }));
      if (ld.error) box.append(h('button', { class: 'chip', type: 'button', text: 'Повторити', onclick: () => drawTimeline(true) }));
      a.timeline.append(box);
      return;
    }
    const listBox = h('div', { class: 'tl-list' });
    const sent = h('div', { id: 'tl-sentinel' });
    const moreBtn = h('button', { class: 'chip tl-more', type: 'button', text: 'Завантажити ще', onclick: loadMoreTimeline });
    a.timeline.append(listBox, sent, moreBtn);
    await loadMoreTimeline();
    if (myGen !== tlGen) return;
    if ('IntersectionObserver' in window) {
      tlObs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && !tlBusy) loadMoreTimeline(); }, { rootMargin: '300px' });
      tlObs.observe(sent);
    }
  }

  /* ---------- 2. ДЕНЬ (календар + перехід між сусідніми днями) ---------- */
  const cal = h('div', { class: 'ccal' }), day = h('div', { class: 'cday' });
  a.archive.textContent = ''; a.archive.append(cal, day);

  async function drawCal(force) {
    const myGen = ++calGen;
    let r;
    try { r = await cloud.listMonth(V.y, V.m, { force }); }
    catch (e) { r = { days: {}, error: { msg: (e && e.message) || 'Помилка завантаження календаря.' } }; }
    if (myGen !== calGen) return;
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
    if (r.error) {
      cal.append(h('div', { class: 'bmsg' }, h('span', { class: 'cnote', text: r.error.msg }), h('button', { class: 'link', type: 'button', text: 'Повторити', onclick: () => drawCal(true) })));
    }
  }

  async function drawDay(force) {
    const myGen = ++dayGen;
    let d;
    try { d = await cloud.getDay(sel, { force }); }
    catch (e) { d = { date: sel, entries: [], stale: false, error: { msg: (e && e.message) || 'Не вдалося завантажити день.' } }; }
    if (myGen !== dayGen) return;
    freeUrls();
    const dt = new Date(sel + 'T12:00');
    day.textContent = '';
    day.append(
      h('div', { class: 'dnav' },
        h('button', { class: 'chip', type: 'button', text: '‹ Попередній', onclick: () => openDayMode(addDays(sel, -1)) }),
        h('button', { class: 'chip', type: 'button', text: 'Наступний ›', onclick: () => openDayMode(addDays(sel, 1)) })
      ),
      h('div', { class: 'dhead' },
        h('div', {}, h('b', { text: dt.toLocaleDateString('uk-UA', { weekday: 'long' }) }), h('div', { class: 'dsub', text: dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' }) })),
        h('button', { class: 'chip', type: 'button', text: 'Додати в цей день', onclick: () => a.openComposer(sel) })
      )
    );
    if (d.stale) day.append(h('p', { class: 'cnote', text: 'Показано збережену копію, свіжих даних немає.' }));
    if (d.error && !d.entries.length && !d.stale) {
      day.append(h('p', { class: 'cnote', text: d.error.msg }), h('button', { class: 'chip', type: 'button', text: 'Повторити', onclick: () => drawDay(true) }));
    } else if (!d.entries.length && !d.error) {
      day.append(h('p', { class: 'empty', text: 'У цей день записів немає.' }));
    }
    d.entries.forEach(e => day.append(entryEl(e, () => drawDay())));
    const f = day.querySelector('.focus'); if (f && f.scrollIntoView) f.scrollIntoView({ block: 'center' });
  }

  function setMode(m) {
    mode = m;
    a.modes.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    a.timeline.hidden = m !== 'timeline';
    a.archive.hidden = m !== 'day';
    if (m === 'timeline') drawTimeline();
    else { drawCal(); drawDay(); }
  }
  function openDayMode(date, id) {
    sel = date; focusId = id || null;
    V = { y: +date.slice(0, 4), m: +date.slice(5, 7) };
    setMode('day');
    if (a.onOpenDay) a.onOpenDay();
  }
  a.modes.querySelectorAll('button').forEach(b => { b.onclick = () => setMode(b.dataset.m); });

  /* ---------- 3. ПОШУК ---------- */
  const q = h('input', { type: 'search', placeholder: 'Текст, назва, дата (напр. 2026-12 або березень)', enterkeyhint: 'search', 'aria-label': 'Пошук по архіву' });
  const res = h('div', { class: 'cres' });
  a.searchRoot.textContent = '';
  a.searchRoot.append(h('div', { class: 'csearch' }, q), res);

  let st = 0;
  async function doSearch() {
    const text = q.value.trim(), id = ++st; res.textContent = '';
    if (!text) { res.append(h('p', { class: 'empty', text: 'Введіть слово, фразу, рік або місяць для пошуку по вашому архіву.' })); return; }
    res.append(h('p', { class: 'empty', text: 'Шукаю…' }));
    let r;
    try { r = await cloud.searchArchive(text); }
    catch (e) {
      if (id !== st) return;
      res.textContent = '';
      res.append(h('p', { class: 'cnote', text: (e && e.message) || 'Не вдалося виконати пошук.' }), h('button', { class: 'chip', type: 'button', text: 'Повторити', onclick: doSearch }));
      return;
    }
    if (id !== st) return;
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
  function openChapterModal(renderFn, onClose) {
    const m = document.querySelector('#ch-modal'), p = document.querySelector('#ch-panel');
    if (!m || !p) return;
    const close = () => { m.hidden = true; if (onClose) onClose(); };
    p.textContent = '';
    renderFn(p, close);
    m.hidden = false;
    m.onclick = ev => { if (ev.target === m) close(); };
  }

  async function buildStandaloneHtml(ch) {
    const theme = ch.theme || 'auto';
    let embeddedBytes = 0;
    const embedBlob = async (b) => {
      if (!b || embeddedBytes + b.size > MAX_EXPORT_BYTES) return null;
      embeddedBytes += b.size;
      return blobToDataUrl(b);
    };
    let coverHtml = '';
    if (ch.coverPath) {
      try {
        const b = await cloud.getMedia(ch.coverPath);
        const du = await embedBlob(b);
        if (du) coverHtml = `<img class="hero" alt="" src="${du}">`;
      } catch (e) {}
    }
    const dayParts = [];
    for (const d of ch.days || []) {
      const itemsHtml = [];
      for (const e of d.entries || []) {
        const mediaHtml = [];
        for (const m of e.media || []) {
          if (m.kind === 'image') {
            try {
              const b = m.blob || (m.view || m.thumb ? await cloud.getMedia(m.view || m.thumb) : null);
              const du = await embedBlob(b);
              if (du) { mediaHtml.push(`<figure><img alt="" src="${du}"></figure>`); continue; }
            } catch (err) {}
            mediaHtml.push(`<p class="meta">🖼 ${escHtml(m.name)}</p>`);
          } else if (m.kind === 'audio') {
            try {
              const b = m.blob || (m.full ? await cloud.getMedia(m.full) : null);
              const du = await embedBlob(b);
              if (du) { mediaHtml.push(`<audio controls src="${du}"></audio>`); continue; }
            } catch (err) {}
            mediaHtml.push(`<p class="meta">♪ ${escHtml(m.title || m.name)} (оригінал на ПК)</p>`);
          } else if (m.kind === 'video') {
            try {
              const b = m.view || m.thumb ? await cloud.getMedia(m.view || m.thumb) : null;
              const du = await embedBlob(b);
              if (du) { mediaHtml.push(`<figure><img alt="" src="${du}"><figcaption>Відео: ${escHtml(m.name)} (оригінал на ПК)</figcaption></figure>`); continue; }
            } catch (err) {}
            mediaHtml.push(`<p class="meta">▶ Відео: ${escHtml(m.name)} (оригінал на ПК)</p>`);
          } else {
            mediaHtml.push(`<p class="meta">📎 ${escHtml(m.name)}</p>`);
          }
        }
        const txt = e.kind === 'note' || e.kind === 'post' ? e.text : e.caption;
        itemsHtml.push(`<div class="entry">${mediaHtml.join('')}${txt ? `<p>${escHtml(txt)}</p>` : ''}</div>`);
      }
      dayParts.push(`<section class="day"><h2>${escHtml(d.date)}</h2>${itemsHtml.join('')}</section>`);
    }
    return `<!doctype html><html lang="uk" data-theme="${escHtml(theme)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(ch.title)}</title><style>body{font:17px/1.6 -apple-system,system-ui,sans-serif;max-width:740px;margin:0 auto;padding:32px 20px;background:#1c1c1e;color:#f5f5f7}img.hero{width:100%;max-height:360px;object-fit:cover;border-radius:16px;margin-bottom:20px}h1{font-size:36px;margin:0 0 8px}.sub{color:#98989f;margin:0 0 28px}.day{border-top:1px solid #3a3a3d;padding-top:20px;margin-top:24px}.entry{margin:16px 0}figure{margin:0 0 10px}figure img{width:100%;border-radius:12px;display:block}figcaption,.meta{color:#98989f;font-size:13px;margin-top:4px}audio{width:100%;margin:8px 0}</style></head><body>${coverHtml}<h1>${escHtml(ch.title)}</h1><p class="sub">${escHtml(ch.subtitle || '')} · ${escHtml(ch.period || '')}</p>${dayParts.join('')}<footer>Створено в Chapters</footer></body></html>`;
  }

  async function shareChapter(ch, btn) {
    const oldText = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Готую…'; }
    try {
      const htmlStr = await buildStandaloneHtml(ch);
      const filename = (ch.title || 'chapter').replace(/[^a-zA-Zа-яА-ЯіїєґІЇЄҐ0-9_-]+/g, '_') + '.html';
      const file = new File([htmlStr], filename, { type: 'text/html' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ title: ch.title, files: [file] }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      const u = URL.createObjectURL(file);
      const link = h('a', { href: u, download: filename });
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(u), 3000);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = oldText; }
    }
  }

  function viewChapter(ch) {
    const chUrls = [];
    openChapterModal((panel, close) => {
      panel.append(h('div', { class: 'ph' }, h('b', { text: 'Перегляд Chapter' }), h('button', { class: 'link', type: 'button', text: 'Закрити', onclick: close })));
      const rd = h('div', { class: 'ch-reader' });
      if (ch.coverPath) {
        const im = h('img', { class: 'ch-hero-img', alt: '' });
        cloud.getMedia(ch.coverPath).then(b => { im.src = keep(URL.createObjectURL(b), chUrls); }).catch(() => im.remove());
        rd.append(im);
      }
      rd.append(h('h1', { text: ch.title }), h('p', { class: 'sub', text: [ch.subtitle, ch.period].filter(Boolean).join(' · ') }));
      (ch.days || []).forEach(d => {
        const dt = new Date(d.date + 'T12:00');
        rd.append(h('div', { class: 'tl-month', text: dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' }) }));
        d.entries.forEach(e => {
          const txt = e.kind === 'note' || e.kind === 'post' ? e.text : e.caption;
          const card = h('div', { class: 'cen' });
          (e.media || []).forEach(m => card.append(mediaEl(m, e, false, chUrls)));
          if (txt) card.append(h('div', { class: 'ctx', text: txt }));
          rd.append(card);
        });
      });
      panel.append(rd);
    }, () => freeUrls(chUrls));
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
        h('button', { class: 'chip', type: 'button', text: '+ Створити', onclick: () => editOrCreateChapter(null) })
      )
    );
    if (!all.length) {
      a.chaptersRoot.append(h('p', { class: 'empty', text: 'Поки немає жодного Chapter. Натисніть «+ Створити», щоб зібрати главу за обраний період із вашого архіву.' }));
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
        h('button', { class: 'link', type: 'button', text: 'Поділитися', onclick: ev => shareChapter(ch, ev.target) })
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

  return {
    show: () => { setMode(mode); drawChapters(); },
    refresh: async () => {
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
