/* Вкладка «Архів»: календар, пошук, стрічка дня. Працює лише через провайдера (cloud), без знань про Google. Весь текст виводиться через textContent. */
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
const MN = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];

function mount(a) {
  const cloud = a.cloud, T = new Date(), today = isoDay(T);
  let V = { y: T.getFullYear(), m: T.getMonth() + 1 }, sel = today, urls = [], focusId = null;
  const q = h('input', { type: 'search', placeholder: 'Пошук по записах', enterkeyhint: 'search', 'aria-label': 'Пошук' });
  const res = h('div', { class: 'cres' }), cal = h('div', { class: 'ccal' }), day = h('div', { class: 'cday' });
  a.root.textContent = ''; a.root.append(h('div', { class: 'csearch' }, q), res, cal, day);
  const keep = u => { urls.push(u); return u; };
  const freeUrls = () => { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; };

  async function drawCal(force) {
    const r = await cloud.listMonth(V.y, V.m, { force });
    const first = (new Date(V.y, V.m - 1, 1).getDay() + 6) % 7, n = new Date(V.y, V.m, 0).getDate(), cells = [];
    ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'].forEach(x => cells.push(h('span', { class: 'wd', text: x })));
    for (let i = 0; i < first; i++) cells.push(h('span'));
    for (let d = 1; d <= n; d++) {
      const k = `${V.y}-${pad(V.m)}-${pad(d)}`;
      cells.push(h('button', { type: 'button', class: 'cd' + (r.days[d] ? ' has' : '') + (k === sel ? ' sel' : '') + (k === today ? ' now' : ''), 'aria-label': `${d} ${MN[V.m - 1]}${r.days[d] ? ', записів: ' + r.days[d] : ''}`, text: String(d), onclick: () => { sel = k; focusId = null; drawCal(); drawDay(); } }));
    }
    const go = dm => { V.m += dm; if (V.m < 1) { V.m = 12; V.y--; } if (V.m > 12) { V.m = 1; V.y++; } drawCal(); };
    cal.textContent = '';
    cal.append(h('div', { class: 'chead' }, h('button', { class: 'icon', type: 'button', 'aria-label': 'Попередній місяць', text: '‹', onclick: () => go(-1) }), h('b', { text: `${MN[V.m - 1]} ${V.y}` }),
      h('button', { class: 'icon', type: 'button', 'aria-label': 'Наступний місяць', text: '›', onclick: () => go(1) }),
      h('button', { class: 'link', type: 'button', text: 'Сьогодні', onclick: () => { V = { y: T.getFullYear(), m: T.getMonth() + 1 }; sel = today; drawCal(); drawDay(); } })),
      h('div', { class: 'cgrid' }, cells));
  }

  function mediaEl(m, e) {
    const wrap = h('div', { class: 'cm' });
    const path = m.thumb || m.view;
    if (m.blob && m.kind === 'image') { wrap.append(h('img', { alt: '', src: keep(URL.createObjectURL(m.blob)) })); return wrap; }
    if (m.kind === 'image' || m.kind === 'video') {
      if (path) { const img = h('img', { alt: m.title || '', class: 'ph' }); wrap.append(img); cloud.getMedia(m.view && m.kind === 'image' ? m.view : path).then(b => { img.src = keep(URL.createObjectURL(b)); img.classList.remove('ph'); }).catch(() => img.replaceWith(h('div', { class: 'cnote', text: 'Превʼю недоступне' }))); }
      else wrap.append(h('div', { class: 'cnote', text: (m.kind === 'video' ? 'Відео' : 'Фото') + ': ' + m.name }));
      if (m.kind === 'video') wrap.append(h('div', { class: 'cnote', text: 'Відео зберігається на ПК' }));
    } else if (m.kind === 'audio') {
      if (m.full) { const box = h('div'); box.append(h('button', { class: 'chip', type: 'button', text: '▶ ' + (m.title || m.name), onclick: ev => { ev.target.disabled = true; cloud.getMedia(m.full).then(b => { box.textContent = ''; box.append(h('audio', { controls: true, autoplay: true, src: keep(URL.createObjectURL(b)) })); }).catch(() => { ev.target.disabled = false; ev.target.textContent = 'Не вдалося завантажити'; }); } })); wrap.append(box); }
      else wrap.append(h('div', { class: 'cnote', text: 'Аудіо: ' + (m.title || m.name) + (e.pending ? '' : ' (на ПК)') }));
    } else wrap.append(h('div', { class: 'cnote', text: 'Файл: ' + (m.title || m.name) }));
    return wrap;
  }

  function entryEl(e) {
    const el = h('article', { class: 'cen' + (e.id === focusId ? ' focus' : '') });
    const body = h('div', { class: 'cbody' });
    const txt = e.kind === 'note' || e.kind === 'post' ? e.text : e.caption;
    if (txt) body.append(h('div', { class: 'ctx', text: txt }));
    (e.media || []).forEach(m => body.append(mediaEl(m, e)));
    (e.links || []).forEach(l => { if (/^https?:\/\//.test(l.url)) body.append(h('a', { class: 'clnk', href: l.url, target: '_blank', rel: 'noopener noreferrer', text: l.title || l.url })); });
    const meta = [e.time.slice(0, 5), e.private ? '🔒' : '', e.pending === 'queued' ? 'очікує відправки' : e.pending === 'sent' ? 'надіслано, чекає на ПК' : '', e.cloudPreviewOnly ? 'Оригінал зберігається на ПК' : ''].filter(Boolean).join(' · ');
    const act = h('div', { class: 'cact' },
      h('button', { class: 'link', type: 'button', text: 'Змінити', onclick: () => edit(e, body, act) }),
      h('button', { class: 'link', type: 'button', text: 'Видалити', onclick: async () => { if (!confirm('Видалити запис? На ПК він піде в кошик.')) return; await cloud.deleteEntry(e); drawDay(); drawCal(); } }));
    el.append(h('div', { class: 'cmeta', text: meta }), body, act); return el;
  }
  function edit(e, body, act) {
    const old = e.kind === 'note' || e.kind === 'post' ? e.text : e.caption, ta = h('textarea', { rows: '4' }); ta.value = old || '';
    body.textContent = ''; body.append(ta); act.textContent = '';
    act.append(h('button', { class: 'chip', type: 'button', text: 'Зберегти', onclick: async () => { if (ta.value.trim() !== (old || '').trim()) await cloud.editEntry(e, { text: ta.value }); drawDay(); } }), h('button', { class: 'link', type: 'button', text: 'Скасувати', onclick: () => drawDay() }));
    ta.focus();
  }

  async function drawDay(force) {
    freeUrls();
    const d = await cloud.getDay(sel, { force }), dt = new Date(sel + 'T12:00');
    day.textContent = '';
    day.append(h('div', { class: 'dhead' }, h('div', {}, h('b', { text: dt.toLocaleDateString('uk-UA', { weekday: 'long' }) }), h('div', { class: 'dsub', text: dt.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' }) })),
      h('button', { class: 'chip', type: 'button', text: 'Додати в цей день', onclick: () => a.openComposer(sel) })));
    if (d.stale) day.append(h('p', { class: 'cnote', text: 'Показано збережену копію, свіжих даних немає.' }));
    if (d.error && !d.entries.length && !d.stale) day.append(h('p', { class: 'cnote', text: d.error.msg }));
    if (!d.entries.length && !d.error) day.append(h('p', { class: 'empty', text: 'У цей день записів немає.' }));
    d.entries.forEach(e => day.append(entryEl(e)));
    const f = day.querySelector('.focus'); if (f && f.scrollIntoView) f.scrollIntoView({ block: 'center' });
  }

  let st = 0;
  async function doSearch() {
    const text = q.value.trim(), id = ++st; res.textContent = '';
    if (!text) return;
    const r = await cloud.search(text); if (id !== st) return;
    res.append(h('div', { class: 'rhead', text: r.results.length ? `Знайдено: ${r.results.length}` : 'Нічого не знайдено' }));
    if (r.error && r.error.code !== 'offline') res.append(h('p', { class: 'cnote', text: r.error.msg }));
    r.results.forEach(x => res.append(h('button', { class: 'rit', type: 'button', onclick: () => { sel = x.date; V = { y: +x.date.slice(0, 4), m: +x.date.slice(5, 7) }; focusId = x.id; drawCal(); drawDay(); } },
      h('b', { text: new Date(x.date + 'T12:00').toLocaleDateString('uk-UA', { day: 'numeric', month: 'short', year: 'numeric' }) + (x.pending ? ' · не надіслано' : '') }), h('span', { text: x.snippet }))));
  }
  let qt; q.oninput = () => { clearTimeout(qt); qt = setTimeout(doSearch, 250); };

  return { show: () => { drawCal(); drawDay(); }, refresh: async () => { await drawCal(); await drawDay(); }, openDay: (date, id) => { sel = date; focusId = id || null; V = { y: +date.slice(0, 4), m: +date.slice(5, 7) }; drawCal(); drawDay(); } };
}
window.CSView = { mount };
})();
