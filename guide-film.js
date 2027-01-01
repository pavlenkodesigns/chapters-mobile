/* Rozdily: живий телефон в інструкції «Як це працює» (2.28.0, за макетом від 01.01.2027; сама інструкція — guide.js, вигляд — guide.css).
   Це не відео: екрани застосунку складено з тих самих кольорів і розмірів, а камера, палець і сценарії рухають їх просто на сторінці.
   Архів тут вигаданий, фото — з Unsplash (папка guide/). Сценарій кожного пункту — звичайна послідовність: підвести камеру, натиснути,
   зачекати. Його можна спинити, перервати або прогнати миттєво. Якщо в телефоні вимкнено анімації, замість показу стоять готові кадри */
(() => {
'use strict';
// який це iPhone: у Safari 27, 26 і давніших «Поширити» лежить у різних місцях. Не видно — показуємо найновіший
const IOS = (() => { const m = /iPhone|iPod/.test(navigator.userAgent) && navigator.userAgent.match(/Version\/(\d+)/); return m ? +m[1] : 27; })();
const ICONS = {
  arch: '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  chap: '<rect x="3" y="7.5" width="13" height="13.5" rx="3.2"/><path d="M8.5 3H17a4 4 0 0 1 4 4v9.5"/>',
  find: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  set: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  sync: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
  clip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
  ring: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/>',
  send: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  down: '<path d="m6 9 6 6 6-6"/>', left: '<path d="m15 5-7 7 7 7"/>', right: '<path d="m9 5 7 7-7 7"/>',
  dots: '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></g>',
  share: '<path d="M12 15V3.5M7.5 7.5 12 3l4.500 4.500M6 11.500H5A1.500 1.500 0 0 0 3.500 13v6.500A1.500 1.500 0 0 0 5 21h14a1.500 1.500 0 0 0 1.500-1.500V13a1.500 1.500 0 0 0-1.500-1.500h-1"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',
  play: '<path d="M8 5.500v13l11-6.500z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8.500 6v12M15.500 6v12"/>',
  again: '<path d="M4 12a8 8 0 1 0 2.600-5.900L4 8.500"/><path d="M4 3.500v5h5"/>',
  swipe: '<path d="M12 4v16M7 9l5-5 5 5M7 15l5 5 5-5"/>',
  cal: '<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M16 2v4M8 2v4M3 10h18M8 14.500h3v3H8z"/>',
  fold: '<path d="M3 18.500v-12A2.500 2.500 0 0 1 5.500 4H9a3 3 0 0 1 2.200 1l.9 1a2 2 0 0 0 1.500.7h4.900A2.500 2.500 0 0 1 21 9.200v9.300a2.500 2.500 0 0 1-2.500 2.500h-13A2.500 2.500 0 0 1 3 18.500z"/>',
  tap: '<circle cx="12" cy="12" r="3.400"/><circle cx="12" cy="12" r="8.500"/>',
  calplus: '<path d="M21 11V7a3 3 0 0 0-3-3H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h6M16 2v4M8 2v4M3 10h18M18 15v6M15 18h6"/>',
  side: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>',
  word: '<path d="M4 7V5h16v2M12 5v14M9 19h6"/>',
  open: '<path d="M7 17 17 7M9 7h8v8"/>',
  cloud: '<path d="M7 19a5 5 0 0 1-.6-9.960A6 6 0 0 1 18 9.500 4.800 4.800 0 0 1 17.500 19z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.400 9.300a2.700 2.700 0 1 1 3.900 2.700c-.8.4-1.300 1-1.300 1.900"/><circle cx="12" cy="16.900" r=".6" fill="currentColor" stroke-width="1"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M12 8v6M9 11h6"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  heart: '<path d="M12 20s-7.500-4.600-7.500-10A4.300 4.300 0 0 1 12 7.500 4.300 4.300 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z" fill="currentColor" stroke="none"/>',
  ok: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
};
const ic = (n, w = 1.9) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
const U = n => `calc(${n}*var(--u))`;
// data-s — вигляд одного елемента: правила безпеки сайту забороняють стилі просто в розмітці, тож його ставить dress
const dress = box => { for (const e of box.querySelectorAll('[data-s]')) e.style.cssText = e.dataset.s; };
const img = (n, cls = '', st = '') => `<img src="guide/${n}.webp" alt="" draggable="false"${cls ? ` class="${cls}"` : ''}${st ? ` data-s="${st}"` : ''}>`;

/* ---------- вигаданий архів ---------- */
const REC = {
  path: {t: '10:00', pic: 21, ar: '12/7'},
  rainy: {t: '19:30', pic: 18, ar: '3/2', cap: 'Вечір під парасолею'},
  puppy: {t: '11:20', pic: 6, ar: '5/3', cap: 'Знайомтеся'},
  cup: {t: '16:45', pic: 16, ar: '4/3'},
  sky: {t: '21:40', pic: 903, ar: '3/2', cap: 'Такого неба в місті не буває.'},
  home: {t: '18:20', text: 'Повернулися. У багажнику досі пахне лісом, і ніхто не хоче розбирати речі.'},
  rain: {t: '20:05', voice: '0:42', cap: 'Як шумить дощ по даху буса'},
  wood: {t: '13:30', pics: [932, 977, 924], text: 'Ліс зверху, ліс у тумані й один дуже поважний гриб.'},
  lake: {t: '19:20', pic: 575, ar: '3/2', cap: 'Озеро, якого немає на карті.'},
  deer: {t: '12:40', pic: 1003, ar: '640/660', cap: 'Гостя прийшла сама'},
  road: {t: '17:00', pics: [1018, 988, 688], text: 'Перші двісті кілометрів погода вирішувала, якою їй бути.'},
  van: {t: '05:10', pic: 655, ar: '16/9', cap: 'Виїзд о п’ятій ранку.'},
  coffee: {t: '09:15', pic: 635, ar: '3/2', cap: 'Субота починається з кави'},
  canoe: {t: '15:10', pic: 1011, ar: '3/2', cap: 'Знайшлося в маминому телефоні'},
  gas: {t: '14:20', text: 'Заправка, 45 літрів. Чек у бардачку.'},
  leaves: {t: '17:30', pic: 17, ar: '4/3', cap: 'Назбирали листя для гербарію'},
};
const DAYS = [['2026-10-30', ['path']], ['2026-10-28', ['rainy']], ['2026-10-25', ['puppy']], ['2026-10-10', ['cup']], ['2026-10-05', ['sky', 'home']], ['2026-10-04', ['rain', 'wood']], ['2026-10-03', ['lake', 'deer']], ['2026-10-02', ['road', 'gas', 'van']]];
const MON = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
const MONG = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const WD = ['Неділя', 'Понеділок', 'Вівторок', 'Середа', 'Четвер', 'П’ятниця', 'Субота'], WDS = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
// папки: число місяця → [фото, скільки записів]; 0 — папка без фото
const FOLD = {
  10: {2: [655, 3], 3: [1003, 2], 4: [924, 2], 5: [903, 2], 10: [16, 1], 14: [7, 2], 18: [9, 3], 21: [0, 1], 25: [6, 1], 28: [18, 1], 30: [21, 1]},
  9: {3: [442, 1], 6: [4, 2], 12: [22, 1], 13: [19, 2], 20: [0, 1], 27: [15, 1]},
};
const at0 = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };

/* ---------- з чого складено екрани ---------- */
const wave = (() => { const h = [5, 9, 14, 8, 17, 22, 12, 7, 15, 20, 24, 16, 9, 13, 19, 11, 6, 10, 16, 21, 14, 8, 12, 18, 23, 15, 9, 6, 11, 17, 13, 7, 10, 15, 8, 5]; return (on = 0) => `<span class="a-wave">${h.map((x, i) => `<i${i < on ? ' class="on"' : ''} data-s="height:${U(x / 10)}"></i>`).join('')}</span>`; })();
const voice = (len, on = 0) => `<div class="a-vp"><i>${ic('play')}</i>${wave(on)}<small>${len}</small></div>`;
function card(id, cls = '') {
  const r = REC[id];
  const body = r.pics ? `<div class="a-deck">${img('t' + r.pics[0])}${img('t' + r.pics[1])}${img(r.pics[2])}</div><div class="a-pts"><i></i><i></i><i></i></div><p class="a-text">${r.text}</p>`
    : r.pic ? img(r.pic, 'a-pic', `aspect-ratio:${r.ar}`) + (r.cap ? `<p class="a-cap">${r.cap}</p>` : '')
    : r.voice ? voice(r.voice) + `<p class="a-cap">${r.cap}</p>` : `<p class="a-text">${r.text}</p>`;
  return `<article class="a-card ${r.pics || r.pic ? 'pic ' : ''}${cls}" data-rec="${id}"><div class="a-meta"><span>${r.t}</span><span class="a-dots">${ic('dots')}</span></div>${body}<div class="a-menu"><p>Змінити</p><p class="bad">Видалити</p></div></article>`;
}
const dateLine = iso => { const d = at0(iso); return `<p class="a-date" data-day="${iso}">${WDS[d.getDay()]}, ${d.getDate()} ${MONG[d.getMonth()]}</p>`; };
const seg = on => `<div class="a-seg"><button type="button" data-seg="line"${on ? '' : ' class="on"'}>Хронологія</button><button type="button" data-seg="day"${on ? ' class="on"' : ''}>День</button></div>`;
// film: у показі є ще два записи, які з’являються на очах
function feed(film) {
  const day = ([iso, ids]) => dateLine(iso) + (film && iso === '2026-10-03' ? `<div class="a-grow g-old"><div>${card('canoe')}</div></div>` : '') + ids.map(x => card(x)).join('');
  return `<p class="a-year">2026</p><p class="a-month">Жовтень</p>` + (film ? `<div class="a-grow g-new"><div>${dateLine('2026-10-31')}${card('coffee')}</div></div>` : '') + DAYS.map(day).join('');
}
const folder = (d, [p, n]) => `<span class="a-fo">${p ? img('t' + p) : ''}<svg viewBox="0 0 92 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0 100V41c0-4.400 3.600-8 8-8h27.500c3.100 0 5.300.9 7.500 3.100l6.300 6.300c2.200 2.200 4.300 3.100 7.400 3.100H84c4.400 0 8 3.600 8 8V100z"/></svg><b>${d}</b><em>${n}</em></span>`;
// late: [число, фото, записів] — папка, яка з’явиться на очах; add — папки лише для цього показу
function month(y, m, sel = 0, late = null, add = {}) {
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, n = new Date(y, m, 0).getDate(), f = {...FOLD[m], ...add}; let s = '<span class="a-cd"></span>'.repeat(lead);
  for (let d = 1; d <= n; d++) { const L = late && late[0] === d; s += `<button type="button" tabindex="-1" class="a-cd${f[d] ? ' f' : ''}${L ? ' late' : ''}${d === sel ? ' sel' : ''}" data-d="${d}" data-s="--i:${d}"><span class="a-plain">${d}</span>${f[d] ? folder(d, f[d]) : L ? folder(d, late.slice(1)) : ''}</button>`; }
  return `<div class="a-days" data-m="${m}">${s}</div>`;
}
const calendar = (months, title) => `<div class="a-cal"><div class="a-calh"><i class="prev">${ic('left', 2.2)}</i><b>${title}</b><i class="next">${ic('right', 2.2)}</i><span class="today">Сьогодні</span></div><div class="a-wds">${['ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ', 'НД'].map(x => `<span>${x}</span>`).join('')}</div><div class="a-mons">${months}</div></div>`;
const dayBlock = (iso, body, cls = '') => { const d = at0(iso); return `<div class="a-dc ${cls}" data-dc="${d.getDate()}"><div class="a-dayh"><div><b>${WD[d.getDay()]}</b><small>${d.getDate()} ${MONG[d.getMonth()]} ${d.getFullYear()} р.</small></div><span class="a-chip a-addday">Додати в цей день</span></div>${body}</div>`; };
const NONE = '<p class="a-none">У цей день записів немає.</p>';

/* «Новий запис»; маленький календар потрібен лише там, де міняють дату */
function composer(pic, pick) {
  const lead = (new Date(2026, 9, 1).getDay() + 6) % 7;
  const cal = pick ? `<div class="a-pick"><b>Жовтень 2026</b><div>${'<span></span>'.repeat(lead)}${Array.from({length: 31}, (_, i) => `<span class="${i === 30 ? 'sel' : ''}" data-p="${i + 1}">${i + 1}</span>`).join('')}</div></div>` : '';
  return `<div class="a-dim"></div><div class="a-comp"><i class="a-hd"></i><div class="a-cph"><b>Новий запис</b><span class="a-chip a-dch"><span class="a-dl">Сьогодні</span>${ic('down', 2)}</span></div><p class="a-type" data-ph="Про що розкажеш?"></p><div class="a-att">${[].concat(pic).map(p => img(p)).join('')}</div><div class="a-tools"><span class="a-rb t-clip">${ic('clip')}<u>Фото, відео або файл</u></span><span class="a-rb t-mic">${ic('mic')}<u>Голос</u></span><span class="a-rb t-ring">${ic('ring')}<u>Відео-кружечок</u></span><span class="a-send">${ic('send', 2.2)}</span></div>${cal}</div>`;
}

/* ---------- телефон цілком ---------- */
const TABS = [['arch', 'Архів'], ['chap', 'Розділи'], ['find', 'Пошук'], ['set', 'Налаштування']];
const TITLE = {arch: 'Rozdily', chap: 'Розділи', find: 'Пошук', set: 'Налаштування'};
const statusBar = `<div class="a-sb"><b>9:41</b><svg viewBox="0 0 66 12" fill="#fff" aria-hidden="true"><rect y="8" width="3" height="4" rx="1"/><rect x="5" y="5.500" width="3" height="6.500" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" width="3" height="12" rx="1"/><rect x="39.500" y=".5" width="22" height="11" rx="3.500" fill="none" stroke="#fff" opacity=".5"/><rect x="41.500" y="2.500" width="18" height="7" rx="2"/></svg></div>`;
const navBar = on => `<div class="a-nav">${TABS.map(([k, t]) => `<button type="button" data-tab="${k}"${k === on ? ' class="on"' : ''}>${ic(k)}<span>${t}</span></button>`).join('')}</div>`;
const topBar = t => `<div class="a-top"><b class="a-h">${t}</b><i class="a-net"></i><i class="a-ic a-sync">${ic('sync', 2)}</i></div>`;
const phone = (tab, body, extra = '', fab = true) => `<div class="ph a">${statusBar}${topBar(TITLE[tab])}${body}${fab ? `<i class="a-fab">${ic('plus', 2.4)}</i>` : ''}${navBar(tab)}${extra}<i class="fg"></i></div>`;

const settingsHtml = () => `<div class="a-set s-arch"><h4>Твій архів</h4><b>Google Drive</b><small>твоя@gmail.com</small><div class="a-bar"><i></i></div><small class="s-q">Зайнято 2,7 ГБ з 15 ГБ</small><span class="a-chip s-sync">Синхронізувати зараз</span></div>
<div class="a-set s-help"><h4>Допомога</h4><button type="button" class="a-row" data-help="icon">${ic('phone')}<span>Значок на початковий екран</span>${ic('right')}</button><button type="button" class="a-row" data-help="chap">${ic('chap')}<span>Як зібрати розділ</span>${ic('right')}</button><button type="button" class="a-row" data-help="">${ic('lock')}<span>Політика конфіденційності</span>${ic('right')}</button></div>
<p class="a-out">Відкликати доступ Google</p><p class="a-ver">Rozdily · версія ${typeof VERSION === 'string' ? VERSION : ''}</p>`;
const chapterCard = n => `<div class="a-ch">${img('card')}<div class="a-chb"><span>${n}</span><i class="c-share">${ic('share', 1.8)}</i><i class="c-dots">${ic('dots')}</i></div></div>`;
const RES1 = [['3 жовт. 2026 р.', '<mark>Озеро</mark>, якого немає на карті.'], ['16 серп. 2026 р.', 'Сиділи до темряви: <mark>озеро</mark> тепле, а вода ще довго тримала світло.']];
const RES2 = [['30 жовт. 2026 р.', 'Фото'], ['25 жовт. 2026 р.', 'Знайомтеся'], ['5 жовт. 2026 р.', 'Такого неба в місті не буває.'], ['5 жовт. 2026 р.', 'Повернулися. У багажнику досі пахне лісом…']];
const results = (cls, list, n) => `<div class="${cls}"><p class="a-cnt">Знайдено: ${n}</p>${list.map(([d, t]) => `<section class="a-res"><div><small>${d}</small><span>${t}</span></div></section>`).join('')}</div>`;

/* ---------- камера, палець і час ---------- */
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const PACE = .9;  // загальний темп показу

class Film {
  constructor(win, scene) {
    this.win = win; this.scene = scene; this.run = 0; this.cur = -1; this.state = 'idle';
    this.box = document.createElement('div'); this.box.className = 'cam'; win.prepend(this.box); this.reset(); this.cam(null, 0, 0);
    this.ro = new ResizeObserver(() => { if (this.eye && win.clientWidth) { this.box.classList.add('still'); this.cam(...this.eye); void this.box.offsetWidth; this.box.classList.remove('still'); } }); this.ro.observe(win);
  }
  get R() { return parseFloat(getComputedStyle(this.win).fontSize); }  // одна --u у пікселях
  reset() { this.box.innerHTML = this.scene.html(); dress(this.box); this.ph = this.box.firstElementChild; this.y = 0; this.finger_ = false; if (this.scene.ready) this.scene.ready(this); }

  /* ---- що вміє сценарій ---- */
  q(s) { return typeof s === 'string' ? this.ph.querySelector(s) : s; }
  on(c, s) { const e = s ? this.q(s) : this.ph; if (e) e.classList.add(...c.split(' ')); }
  off(c, s) { const e = s ? this.q(s) : this.ph; if (e) e.classList.remove(...c.split(' ')); }
  text(s, t) { this.q(s).textContent = t; }
  do(f) { f(this.ph); }
  at(s) { if (Array.isArray(s)) { const R = this.R; return {x: s[0] * R, y: s[1] * R, top: s[1] * R, w: 0, h: 0}; } const a = this.q(s).getBoundingClientRect(), p = this.ph.getBoundingClientRect(), k = p.width / this.ph.offsetWidth; return {x: (a.x + a.width / 2 - p.x) / k, y: (a.y + a.height / 2 - p.y) / k, top: (a.y - p.y) / k, w: a.width / k, h: a.height / k}; }
  // ціль — місце на екрані: селектор або [ліворуч, згори] у --u, якщо потрібне вікно ще тільки виїжджає
  // камера: без цілі — телефон завширшки цілком (у високому вікні на комп’ютері — і заввишки), з ціллю — крупно довкола неї; 'fit' — ціль цілком,
  // але не дрібніше трьох чвертей. За край телефона далеко не заїжджає
  cam(s, k, ms = 900, dy = 0) {
    this.eye = [s, k, 0, dy]; const W = this.win.clientWidth, H = this.win.clientHeight, w = this.ph.offsetWidth, h = this.ph.offsetHeight, R = this.R; if (!W) return; let x, y;
    if (this.scene.fit) { k = Math.min(W / w, H / h); x = (W - w * k) / 2; y = (H - h * k) / 2; }
    else if (!s) { k = H > 45 * R ? (H - 4 * R) / h : k || this.scene.wide || .64; x = (W - w * k) / 2; y = 2 * R; }
    else { const c = this.at(s), m = 1.6 * R; if (k === 'fit') k = Math.max(.74, Math.min(.95, (W - m) / c.w, (H - 1.5 * m) / c.h)); else if (H < 27 * R) k *= .94;
      x = w * k + 2 * m < W ? (W - w * k) / 2 : Math.min(m, Math.max(W - w * k - m, W / 2 - c.x * k)); y = Math.min(2 * R, Math.max(H - h * k - 2 * R, !dy && c.h * k > H - m ? .8 * m - c.top * k : H / 2 - (c.y + dy * R) * k)); }
    this.k = k; this.cx = x; this.cy = y; this.box.style.setProperty('--cm', ms + 'ms'); this.box.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${k})`;
  }
  scroll(y, ms = 900) { const e = this.q('.a-in'); this.y = Math.max(0, y); e.style.setProperty('--ms', ms + 'ms'); e.style.setProperty('--y', -this.y + 'px'); }
  to(s, pad = 0, ms = 900) { const e = this.q(s).getBoundingClientRect(), v = this.q('.a-in').getBoundingClientRect(), k = this.ph.getBoundingClientRect().width / this.ph.offsetWidth; this.scroll((e.y - v.y) / k - pad * this.R, ms); }
  finger(x, y, ms) { const f = this.q('.fg'), R = this.R, set = (a, b, m) => { f.style.setProperty('--fm', m + 'ms'); f.style.setProperty('--fx', a + 'px'); f.style.setProperty('--fy', b + 'px'); }; if (!this.finger_) { set(x + 4 * R, y + 7 * R, 0); void f.offsetWidth; this.finger_ = true; f.classList.add('on'); } set(x, y, ms); }
  hide() { this.finger_ = false; this.off('on dn', '.fg'); }
  async tap(s, ms = 560) { const p = this.at(s); this.finger(p.x, p.y, ms); await this.wait(ms + 80); this.on('dn', '.fg'); this.on('hit', s); await this.wait(190); this.off('dn', '.fg'); this.off('hit', s); await this.wait(110); }
  async point(s, ms = 460) { const p = this.at(s); this.finger(p.x, p.y, ms); await this.wait(ms); }
  // палець веде стрічку: f — яку частину вікна проїхати
  async drag(f) { const H = this.win.clientHeight / this.k, x = (this.win.clientWidth / 2 - this.cx) / this.k + 6 * this.R, y = (this.win.clientHeight / 2 - this.cy) / this.k; this.finger(x, y + H * .26, 0); await this.wait(140); this.on('dn', '.fg'); this.scroll(this.y + Math.min(H, 50 * this.R) * f, 1150); this.finger(x, y - H * .24, 430); await this.wait(430); this.hide(); await this.wait(760); }
  async type(s, t, per = 46) { this.on('on', s); for (let i = 1; i <= t.length; i++) { this.text(s, t.slice(0, i)); await this.wait(per); } this.off('on', s); }
  // найзрозуміліший кадр пункту: його побачить той, у кого анімації вимкнено
  still() { if (!this.frozen) return; this.frozen(); this.frozen = null; return new Promise(() => {}); }
  wait(ms) {
    if (this.fast) return Promise.resolve(); const run = this.run;
    return new Promise(ok => { let left = ms * PACE, t0; this.go = () => { t0 = performance.now(); this.timer = setTimeout(() => { if (run === this.run) ok(); }, left); }; this.stay = () => { clearTimeout(this.timer); left = Math.max(0, left - (performance.now() - t0)); }; if (!this.paused) this.go(); });
  }

  /* ---- показ ---- */
  // фото цього показу: без них починати зарано, але довше за півтори секунди не чекаємо
  seen() { return this.pics || (this.pics = Promise.race([Promise.all([...this.box.querySelectorAll('img')].map(i => i.decode().catch(() => {}))), new Promise(ok => setTimeout(ok, 1500))])); }
  // скільки триває пункт: той самий сценарій без картинки, складаються лише паузи
  async length(i) { let t = 0; const d = Object.create(this); for (const m of ['on', 'off', 'text', 'do', 'cam', 'scroll', 'to', 'finger', 'hide']) d[m] = () => {}; d.at = () => ({x: 0, y: 0}); d.wait = ms => { t += ms * PACE; return Promise.resolve(); }; await this.scene.steps[i](d); return t; }
  async before(i) { this.box.classList.add('still'); this.reset(); this.fast = true; this.cam(null, 0, 0); for (let j = 0; j < i; j++) await this.scene.steps[j](this); this.fast = false; this.hide(); void this.box.offsetWidth; this.box.classList.remove('still'); }
  async play(i = 0, one = false) {
    const run = ++this.run; clearTimeout(this.timer); this.paused = false; this.set('play'); await this.seen(); if (run !== this.run) return;
    if (calm.matches) { await this.before(i); this.box.classList.add('still'); this.fast = true; const shown = new Promise(ok => { this.frozen = ok; }); await Promise.race([this.scene.steps[i](this), shown]); this.frozen = null; this.fast = false; this.hide(); this.mark(i, 0); this.set('done'); return; }
    if (this.cur >= 0 || i) { this.box.classList.add('dip'); this.mark(i, 0, true); await this.wait(190); }
    await this.before(i); this.box.classList.remove('dip');
    for (; i < this.scene.steps.length; i++) { this.cur = i; const ms = await this.length(i); if (run !== this.run) return; this.mark(i, ms); await this.scene.steps[i](this); if (one) break; }
    this.hide(); this.set('done');
  }
  // повернути на початок: сторінка пішла з екрана
  rest() { this.run++; clearTimeout(this.timer); this.cur = -1; this.paused = false; this.box.classList.remove('dip'); this.set('idle'); this.before(0); this.mark(-1, 0); }
  end() { this.run++; clearTimeout(this.timer); this.ro.disconnect(); this.box.remove(); this.mark(-1, 0); }
  pause(on) { if (this.state !== 'play' && this.state !== 'pause') return; this.paused = on; if (on) this.stay && this.stay(); else this.go && this.go(); this.set(on ? 'pause' : 'play'); }
  set(s) { this.state = s; if (this.onstate) this.onstate(s); }
  mark(i, ms, soft) { if (this.onmark) this.onmark(i, ms, soft); }
}

/* ---------- сценарії ---------- */
const view = (...x) => `<div class="a-view"><div class="a-in">${x.join('')}</div></div>`;
const all = (p, q, f) => { for (const e of p.querySelectorAll(q)) f(e); };
const pickDay = d => p => { all(p, '.a-cd.sel', e => e.classList.remove('sel')); all(p, '.a-dc', e => e.classList.toggle('on', e.dataset.dc === String(d))); all(p, `.a-days:not(.away) [data-d="${d}"]`, e => e.classList.add('sel')); };
const turn = (m, title, back) => p => { all(p, '.a-days', e => { e.classList.toggle('away', e.dataset.m !== String(m)); e.classList.toggle('back', !!back); }); p.querySelector('.a-calh b').textContent = title; };
const SCENES = {
  /* «Головне»: розрізнені моменти → кожен на свій день → розділ, яким діляться */
  main: {
    fit: true,
    html: momentsHtml,
    ready(f) {  // куди летіти кожному моменту: у середину своєї папки
      const R = f.R, box = f.ph, k = box.getBoundingClientRect().width / box.offsetWidth || 1, o = box.getBoundingClientRect(), cell = d => { const r = box.querySelector(`.a-cd[data-d="${d}"]`).getBoundingClientRect(); return {x: (r.x + r.width / 2 - o.x) / k / R, y: (r.y + r.height / 2 - o.y) / k / R, w: r.width / k / R}; };
      for (const e of box.querySelectorAll('[data-to]')) { const c = cell(e.dataset.to), s = e.style, x = +s.getPropertyValue('--x'), y = +s.getPropertyValue('--y'), w = +s.getPropertyValue('--w'); s.setProperty('--tx', U((c.x - x).toFixed(2))); s.setProperty('--ty', U((c.y - y).toFixed(2))); s.setProperty('--ts', (c.w / w).toFixed(3)); }
      for (const e of box.querySelectorAll('[data-from]')) { const c = cell(e.dataset.from); e.style.left = U(c.x.toFixed(2)); e.style.top = U(c.y.toFixed(2)); e.style.setProperty('--gx', U((17.9 - c.x).toFixed(2))); e.style.setProperty('--gy', U((13.6 - c.y).toFixed(2))); }
    },
    steps: [
      async s => { await s.wait(250); s.on('m1'); await s.wait(4300); },
      async s => { s.on('m2'); await s.wait(4400); },
      async s => { s.on('m3'); await s.wait(1100); s.on('m4'); await s.wait(2300); s.on('m5'); await s.wait(3200); },
    ],
  },

  line: {
    html: () => phone('arch', view(seg(0), feed(true)), composer([635, 1011], true)),
    steps: [
      async s => { s.cam(null); await s.wait(650); for (const f of [.62, .8, .8, .8]) await s.drag(f); await s.still(); await s.wait(400); s.scroll(0, 1000); await s.wait(1100); },
      async s => {
        s.cam('.a-fab', .95); await s.wait(800); await s.tap('.a-fab'); s.hide(); s.on('sheet'); await s.wait(60); s.cam('.a-tools', .92, 900, -9); await s.wait(1000);
        for (const n of ['clip', 'mic', 'ring']) { s.on('lit', '.t-' + n); await s.wait(1050); s.off('lit', '.t-' + n); }
        await s.tap('.t-clip'); s.hide(); s.on('photo ready'); s.cam('.a-tools', .76, 900, -15.5); await s.wait(800); await s.type('.a-type', 'Субота починається з кави'); await s.still(); await s.wait(250); await s.tap('.a-send');
        s.hide(); s.off('sheet'); s.cam(null); await s.wait(480); s.on('in', '.g-new'); await s.wait(2000);
      },
      async s => {
        s.cam('.a-fab', .9); s.text('.a-type', ''); s.on('old'); await s.wait(700); await s.tap('.a-fab'); s.hide(); s.on('sheet'); s.cam('.a-tools', .76, 900, -15.5); await s.wait(1000);
        await s.tap('.a-dch'); s.on('open', '.a-pick'); await s.wait(750); await s.tap('[data-p="3"]'); s.off('sel', '[data-p="31"]'); s.on('sel', '[data-p="3"]'); await s.still(); await s.wait(350); s.text('.a-dl', '3 жовтня'); s.off('open', '.a-pick'); s.hide(); await s.wait(500);
        await s.type('.a-type', REC.canoe.cap); await s.tap('.a-send'); s.hide(); s.off('sheet'); s.cam(null); await s.wait(500); s.to('[data-day="2026-10-03"]', 1.4, 1700); await s.wait(1500); s.on('in', '.g-old'); await s.wait(2100);
      },
      async s => { s.cam('.g-old .a-dots', .92, 900, 4); await s.wait(900); await s.tap('.g-old .a-dots'); s.on('open', '.g-old .a-menu'); await s.still(); await s.wait(650); await s.point('.g-old .a-menu p'); s.on('hit', '.g-old .a-menu p'); await s.wait(1000); s.off('hit', '.g-old .a-menu p'); await s.point('.g-old .bad'); s.on('hit', '.g-old .bad'); await s.wait(1200); s.off('hit', '.g-old .bad'); s.hide(); s.off('open', '.g-old .a-menu'); await s.wait(500); },
    ],
  },

  day: {
    html: () => phone('arch', view(seg(1), calendar(month(2026, 10, 31, [8, 17, 1], {31: [635, 1]}) + month(2026, 9).replace('a-days', 'a-days away'), 'Жовтень 2026'),
      `<div class="a-dcs">${dayBlock('2026-10-31', card('coffee'), 'on')}${dayBlock('2026-10-03', card('deer') + card('lake'))}${dayBlock('2026-10-08', `<div class="a-sw8">${NONE}</div><div class="a-grow g-8"><div>${card('leaves')}</div></div>`)}</div>`), composer([17])).replace('ph a', 'ph a bare'),
    steps: [
      async s => { s.cam('.a-cal', 'fit'); await s.wait(600); s.off('bare'); await s.wait(1700); s.cam('[data-d="3"]', 1.1, 900, 1.5); s.on('big', '[data-d="3"]'); await s.still(); await s.wait(2500); s.off('big', '[data-d="3"]'); s.cam('.a-cal', 'fit'); await s.wait(700); },
      async s => { s.cam('.a-cal', 'fit'); await s.wait(250); await s.tap('[data-d="3"]'); s.do(pickDay(3)); await s.wait(600); s.hide(); s.to('.a-dcs', -1.4, 1100); s.cam(null, .72, 1100); await s.still(); await s.wait(2100); s.to('.a-dc.on .a-card:last-child', 1, 1100); await s.wait(1900); s.scroll(0, 900); await s.wait(700); },
      async s => {
        s.cam('.a-cal', 'fit'); await s.wait(700); await s.tap('[data-d="8"]'); s.do(pickDay(8)); await s.wait(650); s.cam('.a-dc.on', .9, 900); await s.still(); await s.wait(1100); await s.tap('.a-dc.on .a-addday'); s.hide(); s.text('.a-dl', '8 жовтня'); s.on('sheet'); s.cam('.a-tools', .86, 900, -10); await s.wait(1100); s.on('photo ready'); s.cam('.a-tools', .76, 900, -15.5); await s.wait(650); await s.type('.a-type', REC.leaves.cap); await s.tap('.a-send');
        s.hide(); s.off('sheet'); s.on('in', '.g-8'); s.on('fill8'); s.cam('.a-cal', 'fit'); await s.wait(900); s.on('in', '[data-d="8"]'); await s.wait(2000);
      },
      async s => { s.cam('.a-cal', 'fit'); await s.wait(800); await s.tap('.prev'); s.do(turn(9, 'Вересень 2026')); s.hide(); await s.still(); await s.wait(2000); await s.tap('.today'); s.do(turn(10, 'Жовтень 2026', true)); s.do(pickDay(31)); s.hide(); await s.wait(1500); },
    ],
  },

  chap: {
    html: () => phone('chap', view(`<div class="a-grow g-card"><div>${chapterCard('8 записів')}</div></div>`, `<div class="a-ch">${img('card2')}<div class="a-chb"><span>5 записів</span><i>${ic('share', 1.8)}</i><i>${ic('dots')}</i></div></div>`), `<div class="a-dim"></div>${wizardHtml()}${shareHtml()}`),
    steps: [
      async s => {
        s.cam(null); await s.wait(700); s.cam('.a-fab', .92); await s.wait(800); await s.tap('.a-fab'); s.hide(); s.on('wz s1'); s.cam([19.5, 28.5], .86); await s.wait(1300);
        await s.tap('.d-from'); s.text('.d-from b', '02.10.2026'); await s.wait(250); await s.tap('.d-to', 420); s.text('.d-to b', '05.10.2026'); s.on('found'); s.hide(); await s.still(); await s.wait(1900); s.cam([19.5, 66], .86); await s.wait(600); await s.tap('.w-go'); s.hide(); s.off('s1'); s.on('s2'); await s.wait(300);
      },
      async s => {
        s.cam([19.5, 30], .86); await s.wait(900); await s.type('.a-dt', 'Виїзд о п’ятій', 62); await s.wait(700); s.on('lower', '.a-sin'); await s.wait(900);
        await s.tap('.g-gas .a-dots'); s.on('open', '.g-gas .a-menu'); await s.still(); await s.wait(600); await s.tap('.g-gas .a-menu p'); s.hide(); s.off('open', '.g-gas .a-menu'); s.on('out', '.g-gas'); await s.wait(1900); s.cam([19.5, 66], .86); await s.wait(600); await s.tap('.w-go'); s.hide(); s.off('s2'); s.on('s3'); await s.wait(300);
      },
      async s => {
        s.cam([19.5, 32.6], .8); await s.wait(1000); await s.tap('.a-ths img:nth-child(2)'); for (const [a, b] of [['.a-ths img:nth-child(1)', '.a-ths img:nth-child(2)'], ['.a-cov img:nth-child(1)', '.a-cov img:nth-child(2)']]) { s.off('on', a); s.on('on', b); } s.hide(); await s.wait(700);
        await s.type('.a-cov b', 'Осінь без карти', 70); await s.still(); await s.wait(900); s.text('.w-go', 'Створити розділ'); s.cam([19.5, 66], .86); await s.wait(600); await s.tap('.w-go'); s.hide(); s.off('wz s3'); s.cam(null); await s.wait(550); s.on('in', '.g-card'); await s.wait(1700);
      },
      async s => {
        s.cam('.g-card', .86, 900, -6); await s.wait(700); await s.tap('.g-card .c-share'); s.hide(); s.on('sharing'); s.cam([19.5, 62], .86); await s.wait(1100); await s.tap('.a-sw'); s.on('made'); await s.wait(800); await s.tap('.a-sw', 200); s.hide(); s.off('sharing'); s.on('chat'); s.cam([19.5, 22], .86); await s.wait(700); s.on('sent'); await s.wait(1500); s.on('reply'); await s.wait(2600);
      },
    ],
  },

  find: {
    html: () => phone('find', view('<div class="a-field"><p class="a-type" data-ph="Слово, місяць або рік"></p></div>', `<div class="a-ress"><p class="a-hint r0">Знайди будь-який день за словом, місяцем або роком.<small>Наприклад: море, липень, 2026</small></p>${results('r1', RES1, 2)}${results('r2', RES2, 22)}</div>`), `<div class="a-over">${seg(1)}${dayBlock('2026-10-03', card('lake', 'mark'), 'on')}</div>`, false).replace('ph a', 'ph a q0'),
    wide: .7,
    steps: [
      async s => { s.cam([19.5, 20], .92); await s.wait(700); await s.tap('.a-field'); s.hide(); await s.type('.a-type', 'озеро', 130); s.off('q0'); s.on('q1'); await s.wait(2600); },
      async s => { s.cam([19.5, 20], .92); await s.tap('.a-field', 420); s.hide(); s.off('q1'); s.text('.a-type', ''); await s.wait(200); await s.type('.a-type', 'жовтень 2026', 80); s.on('q2'); await s.wait(2700); },
      async s => { s.cam([19.5, 20], .92, 700); s.off('q2'); s.on('q1'); s.text('.a-type', 'озеро'); await s.wait(900); await s.tap('.r1 .a-res'); s.hide(); s.on('there'); s.text('.a-h', 'Rozdily'); s.off('on', '[data-tab="find"]'); s.on('on', '[data-tab="arch"]'); s.cam([19.5, 40.5], .74, 1000); await s.wait(2800); },
    ],
  },

  set: {
    html: () => phone('set', view(settingsHtml()), '', false).replace('ph a', 'ph a low'),
    wide: .7,
    steps: [
      async s => { s.cam([19.5, 18.4], .92); await s.wait(600); s.off('low'); s.on('lit', '.s-arch'); await s.still(); await s.wait(2800); s.off('lit', '.s-arch'); },
      async s => { s.cam('.s-sync', .92, 900, -8); await s.wait(600); await s.tap('.s-sync'); s.hide(); s.cam([19.5, 15], .88); s.on('spin'); await s.still(); await s.wait(2600); s.off('spin'); await s.wait(700); },
      async s => { s.cam('.s-help', .9, 900, 4); await s.wait(600); s.on('lit', '.s-help'); await s.still(); await s.wait(1700); s.off('lit', '.s-help'); await s.point('.a-out'); await s.wait(1500); s.hide(); },
    ],
  },

  ios: {
    html: () => browserHtml('ios'), wide: .66,
    steps: [
      async s => { s.cam(null); await s.wait(1100); s.cam('.br-bar', .95, 1000); await s.wait(700); s.on('lit', '.br-cap'); await s.still(); await s.wait(1700); s.off('lit', '.br-cap'); },
      async s => { s.cam('.br-bar', 1); await s.wait(500); await s.tap('.br-go'); s.hide(); if (IOS < 26) { s.on('shr'); s.cam('.br-share', .8, 900, 6); } else s.on('menu'); await s.still(); await s.wait(1500); },
      async s => { if (IOS >= 26) { s.cam('.br-menu', .95); await s.wait(500); await s.tap('.m-share'); s.hide(); s.off('menu'); s.on('shr'); } s.cam('.br-share', .8, 900, 6); await s.wait(1200); s.on('down'); await s.still(); await s.wait(900); await s.tap('.sh-home'); s.hide(); s.off('shr'); s.on('addw'); await s.wait(300); },
      async s => { s.cam([19.5, 30.5], .86, 800); await s.still(); await s.wait(1400); await s.tap('.ad-ok'); s.hide(); s.off('addw'); s.on('desk'); await s.wait(300); },
      async s => { s.cam([19.5, 25], .86); await s.wait(600); s.on('born'); await s.still(); await s.wait(1300); await s.tap('.hm-r'); s.hide(); s.on('run'); s.cam(null); await s.wait(2600); },
    ],
  },
  and: {
    html: () => browserHtml('and'), wide: .66,
    steps: [
      async s => { s.cam(null); await s.wait(900); s.cam('.br-bar', .95, 900, 8); await s.wait(700); s.on('lit', '.br-cap'); await s.still(); await s.wait(1700); s.off('lit', '.br-cap'); },
      async s => { s.cam('.br-bar', 1, 800, 8); await s.wait(500); await s.tap('.br-go'); s.hide(); s.on('menu'); s.cam('.br-menu', .9); await s.still(); await s.wait(1600); },
      async s => { s.cam('.br-menu', .9); await s.still(); await s.wait(500); await s.tap('.m-share'); s.hide(); s.off('menu'); s.on('addw'); await s.wait(300); },
      async s => { s.cam([19.5, 40], .9); await s.still(); await s.wait(1300); await s.tap('.ad-ok'); s.hide(); s.off('addw'); s.on('desk'); await s.wait(300); },
      async s => { s.cam([19.5, 25], .86); await s.wait(600); s.on('born'); await s.still(); await s.wait(1300); await s.tap('.hm-r'); s.hide(); s.on('run'); s.cam(null); await s.wait(2600); },
    ],
  },
};

/* ---------- те, чого немає на звичайних екранах ---------- */
function momentsHtml() {
  // [у який день, x, y, ширина, висота, поворот, що всередині]
  const T = [
    [3, 7.4, 8, 11, 13.2, -5, img(1003)], [5, 24.3, 4.9, 18.4, 7, 2.5, '<p>Повернулися. У багажнику досі пахне лісом.</p>', 'mo-g'], [3, 20.2, 14.2, 14, 9.6, -2, img(575)], [2, 31, 12, 7.6, 7.6, 0, img('t688') + `<b>${ic('play')}</b>`, 'mo-c'],
    [4, 10.2, 18.6, 17, 5.2, 3, voice('0:42', 13), 'mo-g'], [5, 28.2, 21.4, 11.6, 9.4, 5, img(903)], [4, 6.4, 25.4, 9.6, 7.4, -4, img('t924')], [2, 18, 24.6, 11, 7.4, -2, img(655)],
  ];
  const tile = ([to, x, y, w, h, r, c, cls = ''], i) => `<div class="mo-t ${cls}" data-to="${to}" data-s="--x:${x};--y:${y};--w:${w};--h:${h};--r:${r}deg;--i:${i}"><div>${c}</div></div>`;
  let cal = calendar(month(2026, 10), 'Жовтень 2026'); for (const d of [2, 3, 4, 5]) cal = cal.replace(`class="a-cd f" data-d="${d}"`, `class="a-cd f late own" data-d="${d}"`);
  return `<div class="mo a"><div class="mo-cal">${cal}</div>${T.map(tile).join('')}${[[2, 655], [3, 1003], [4, 924], [5, 903]].map(([d, p], i) => `<div class="mo-f" data-from="${d}" data-s="--i:${i}">${img('t' + p)}</div>`).join('')}<div class="mo-card">${img('card')}</div><p class="mo-re">Ніби з вами там побували<i>${ic('heart')}</i></p></div>`;
}
function wizardHtml() {
  return `<div class="a-wz"><div class="a-wzt"><p><span>Скасувати</span><b>Створення</b></p><div class="a-wzl"><i></i><i></i><i></i><i></i></div></div>
<section class="a-step s-1"><h3>Обери період</h3><p class="sub">З яких днів зібрати розділ?</p><div class="a-pills">${['7 днів', '30 днів', 'Цей місяць', 'Минулий місяць', 'Цей рік'].map(x => `<span class="a-chip">${x}</span>`).join('')}</div><div class="a-two"><div class="d-from"><small>З дати</small><b></b></div><div class="d-to"><small>По дату</small><b></b></div></div><div class="a-sum"><b>2 жовтня 2026 — 5 жовтня 2026</b><small>Знайдено днів: 4 · приблизно записів: 9</small></div></section>
<section class="a-step s-2"><div class="a-sin"><h3>Хронологія розділу</h3><p class="sub">Ось усе за ці дні. Дай дню заголовок, а зайве прибери через «⋯».</p>${dateLine('2026-10-02')}<p class="a-dt" data-ph="Заголовок дня"></p>${card('van')}<div class="a-gone g-gas"><div>${card('gas').replace('<p>Змінити</p><p class="bad">Видалити</p>', '<p>Прибрати з розділу</p>')}</div><p>Прибрано: замітка, 14:20 · <b>Повернути</b></p></div>${card('road')}</div></section>
<section class="a-step s-3"><h3>Назва та оформлення</h3><div class="a-cov">${img(688, 'on')}${img(655)}<div><b></b><small>2 жовтня 2026 — 5 жовтня 2026</small></div></div><div class="a-ths">${[688, 655, 1018, 988, 1003, 575].map((p, i) => img('t' + p, i ? '' : 'on')).join('')}</div></section>
<div class="a-wzf"><span class="a-go w-go">Далі</span></div></div>`;
}
const shareHtml = () => `<div class="a-share"><i class="a-hd"></i><div class="a-cph"><b>Поділитися розділом</b><span class="a-fin">Готово</span></div>${img('link', 'lp')}<h4>Посилання на розділ</h4><div class="a-sw"><span class="a-go">Створити посилання</span><span class="a-go">Надіслати посилання</span></div><p class="note">Розділ відкриється в браузері так само, як тут: без входу і без застосунку.</p></div>
<div class="a-chat"><div class="a-who"><i>М</i><b>Мама</b></div><div class="a-msg">${img('link')}<b>Осінь без карти</b><small>2–5 жовтня 2026</small></div><div class="a-msg re">Ніби з вами там побували!</div></div>`;
// схематичний браузер телефона: лише те, на що треба натискати, решта — сірі смужки
function browserHtml(kind) {
  const ios = kind === 'ios', v = IOS, bar = (w, c = '') => `<i class="sk ${c}" data-s="width:${U(w)}"></i>`, page = `<div class="br-page"><img src="icons/icon-192.png?v=89" alt=""><b>Rozdily</b><p>Твоє життя, розділ за розділом</p><div>${[['image', 'Зберігай моменти'], ['arch', 'Повертайся до будь-якого дня'], ['chap', 'Збирай розділи й ділися']].map(([i, t]) => `<span>${ic(i)}${t}</span>`).join('')}</div><em>Увійти через Google</em></div>`;
  const lines = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10"/></svg>';
  const addr = ios ? `<div class="br-bar"><span class="br-c">${ic('left', 2.2)}</span><span class="br-cap">${v >= 27 ? `<i class="br-go">${lines}</i>` : ''}<b>rozdily</b></span><span class="br-c ${v < 27 ? 'br-go' : ''}">${v >= 27 ? '' : v === 26 ? ic('dots') : ic('share', 1.9)}</span></div>`
    : `<div class="br-bar"><span class="br-cap"><b>rozdily</b></span><i class="br-go"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.900"/><circle cx="12" cy="12" r="1.900"/><circle cx="12" cy="19" r="1.900"/></svg></i></div>`;
  const menu = ios ? `<div class="br-menu"><p class="m-share">${ic('share', 1.8)}Поширити</p><p>${bar(2, 'dot')}${bar(12)}</p><p>${bar(2, 'dot')}${bar(9)}</p><p>${bar(2, 'dot')}${bar(13)}</p></div>`
    : `<div class="br-menu"><p>${bar(2, 'dot')}${bar(10)}</p><p>${bar(2, 'dot')}${bar(7)}</p><p>${bar(2, 'dot')}${bar(12)}</p><p class="m-share">${ic('phone')}Установити й створити ярлик</p><p>${bar(2, 'dot')}${bar(9)}</p></div>`;
  const share = ios ? `<div class="br-share"><div class="sh-h"><img src="icons/icon-192.png?v=89" alt=""><span><b>Rozdily</b><small>rozdily</small></span></div><div class="sh-a">${'<i></i>'.repeat(5)}</div><div class="sh-l"><div><p>${bar(2, 'dot')}${bar(9)}</p><p>${bar(2, 'dot')}${bar(14)}</p><p>${bar(2, 'dot')}${bar(11)}</p><p class="sh-home">${ic('phone')}На Початковий екран</p><p>${bar(2, 'dot')}${bar(8)}</p></div></div></div>` : '';
  const add = ios ? `<div class="br-add"><div class="ad-t"><i>${ic('x')}</i><b>На Початковий екран</b><span class="ad-ok">Додати</span></div><div class="ad-r"><img src="icons/icon-192.png?v=89" alt=""><span><b>Rozdily</b><small>rozdily</small></span></div><div class="ad-r"><span>Відкрити як вебпрограму</span><i class="ad-sw"></i></div></div>`
    : `<div class="br-add"><b>Установити застосунок</b><div class="ad-r"><img src="icons/icon-192.png?v=89" alt=""><span><b>Rozdily</b><small>rozdily</small></span></div><p><span>Скасувати</span><span class="ad-ok">Установити</span></p></div>`;
  const home = `<div class="hm"><div class="hm-g">${Array.from({length: 11}, () => '<span><i></i></span>').join('')}<span class="hm-r"><img src="icons/icon-192.png?v=89" alt=""><small>Rozdily</small></span></div><div class="hm-d"><i></i><i></i><i></i><i></i></div></div>`;
  const app = `<div class="hm-app">${topBar('Rozdily')}${view(seg(0), feed())}<i class="a-fab">${ic('plus', 2.4)}</i>${navBar('arch')}</div>`;
  return `<div class="ph a br ${kind}${ios && v === 26 ? ' v26' : ''}">${statusBar}${page}${addr}<div class="a-dim"></div>${menu}${share}${add}${home}${app}<i class="fg"></i></div>`;
}

window.CSGuideFilm = { Film, SCENES, IOS, ic, calm };
})();
