/* Rozdily: «Як це працює» — інструкція, що розкривається з логотипа (2.28.0, за макетом від 01.01.2027).
   Сім сторінок, які гортають убік: головне, п’ять частин застосунку й значок на екран телефона. Угорі кожної живий телефон
   (guide-film.js) сам показує пункт за пунктом; дотик до пункту показує лише його. Вигляд — guide.css.
   Складається лише тоді, коли її відкрили, і живе в окремому дереві (shadow DOM): стилі застосунку й інструкції не змішуються.
   На телефоні вона на весь екран, у широкому вікні комп’ютера — вікно посередині (умова та сама, що для wide.css).
   A («застосунок») — те, що дає app.js: звідки розкриватися, куди вести кнопкам, чи може Chrome сам поставити значок */
(() => {
'use strict';
const { Film, SCENES, IOS, ic, calm } = window.CSGuideFilm, host = document.getElementById('guide'), html = document.documentElement;
const CURVE = 'cubic-bezier(.32,.72,0,1)', nap = ms => new Promise(ok => setTimeout(ok, ms));
let A = null, big = false, os = /Android/.test(navigator.userAgent) ? 'and' : 'ios';  // big — широке вікно комп’ютера

// пункт: [значок або номер, заголовок, пояснення, заголовок і пояснення для комп’ютера, якщо там інакше]
const PAGES = [
  {id: 'main', tab: 'Головне', h: 'Твоє життя, розділ за розділом', lead: 'У телефоні тисячі фото, а що за ними стояло, забувається. У Rozdily поруч із фото лежать твої слова й голос.', pts: [
    ['image', 'Зберігай моменти', 'Фото, відео, голос або кілька слів'], ['arch', 'Повертайся до будь-якого дня', 'Кожен запис сам стає на свою дату'], ['chap', 'Збирай розділи й ділися', 'Відпустка, місяць або цілий рік']]},
  {id: 'line', tab: 'Хронологія', h: 'Хронологія', lead: 'Усі твої дні однією стрічкою. Найновіші вгорі.', go: 'Відкрити Хронологію', pts: [
    ['swipe', 'Гортай униз', 'І повертайся назад у часі, день за днем'], ['plus', 'Натисни «+»', 'Текст, фото, відео, голос або файл', 'Натисни «Новий запис»'], ['cal', 'Обери іншу дату', 'Старе фото стане на той день, коли це сталося'], ['dots', 'Торкнися трьох крапок', 'Запис можна змінити або видалити', 'Натисни три крапки']]},
  {id: 'day', tab: 'День', h: 'День', lead: 'Календар, у якому видно, коли щось було, і один день цілком.', go: 'Відкрити День', pts: [
    ['fold', 'Папка — це день із записами', 'Фото цього дня, а внизу кількість записів'], ['tap', 'Торкнися папки', 'Записи цього дня відкриються під календарем', 'Натисни папку', 'Записи цього дня відкриються поруч із календарем'], ['calplus', 'Дописуй у будь-який день', 'Навіть у порожній: «Додати в цей день»', '', 'Навіть у порожній: поле для запису стоїть під датою'], ['side', 'Гортай місяці', 'Стрілками, а «Сьогодні» поверне назад']]},
  {id: 'chap', tab: 'Розділи', h: 'Розділи', lead: 'Розділ — це гарна сторінка з обраних днів: відпустка, місяць або цілий рік.', go: 'Відкрити Розділи', pts: [
    [1, 'Натисни «+» і обери період', 'Тиждень, місяць, рік або свої дати', 'Натисни «Новий розділ» і обери період'], [2, 'Залиш головне', 'Дай дням заголовки, а зайве прибери'], [3, 'Обери обкладинку й назву', 'І тему: темну або світлу'], [4, 'Поділися посиланням', 'Розділ відкриється без входу й без застосунку. Доступ можна закрити будь-коли']]},
  {id: 'find', tab: 'Пошук', h: 'Пошук', lead: 'Пам’ятаєш лише слово або місяць? Цього досить.', go: 'Відкрити Пошук', pts: [
    ['word', 'Шукай за словом', 'З тексту або підпису: «озеро», «кава»'], ['cal', 'Шукай за датою', 'Місяць, рік або день: «жовтень 2026»'], ['open', 'Торкнися знайденого', 'І відкриється той самий день', 'Натисни на знайдене']]},
  {id: 'set', tab: 'Налаштування', h: 'Налаштування', lead: 'Тут видно, де лежить твій архів і скільки місця лишилося.', go: 'Відкрити Налаштування', pts: [
    ['cloud', 'Архів у твоєму Google Drive', 'Смужка показує, скільки місця вже зайнято'], ['sync', 'Синхронізувати зараз', 'Те саме робить кругла стрілка вгорі. Зелена крапка поруч — зв’язок є', '', 'А чи все вже збережено, видно внизу ліворуч'], ['help', 'Допомога й вихід', 'Вийдеш, а записи лишаться в Google Drive']]},
  {id: 'icon', tab: 'Значок на екран', h: 'Rozdily на екрані телефона', lead: 'Значок стане поруч з іншими застосунками. Завантажувати з магазину нічого не треба.', pts: []},
];
const SHARE = ['Обери «Поширити», а тоді «На Початковий екран»', 'Не видно цього пункту? Прогорни список нижче'];
const ICON = {
  ios: [[1, 'Відкрий Rozdily у Safari', 'Посилання з Telegram чи Instagram спершу відкрий у Safari'],
    ...(IOS >= 27 ? [[2, 'Натисни три рисочки', 'Вони ліворуч від адреси. Якщо їх немає, натисни «⋯» праворуч'], [3, ...SHARE]] : IOS === 26 ? [[2, 'Натисни «⋯»', 'Праворуч від адреси внизу екрана'], [3, ...SHARE]] : [[2, 'Натисни «Поширити»', 'Квадрат зі стрілкою вгору внизу екрана'], [3, 'Обери «На Початковий екран»', SHARE[1]]]),
    [4, 'Натисни «Додати»', '«Відкрити як вебпрограму» залиш увімкненим'], [5, 'Відкрий Rozdily зі значка', 'Увійди через Google ще раз: записи вже там']],
  and: [[1, 'Відкрий Rozdily у Chrome', 'Посилання з Telegram чи Instagram спершу відкрий у Chrome'], [2, 'Натисни три крапки', 'Вони праворуч від адреси вгорі екрана'], [3, 'Обери «Установити й створити ярлик»', 'В інших браузерах це «Додати на головний екран»'], [4, 'Натисни «Установити»', 'І підтвердь ще раз'], [5, 'Відкрий Rozdily зі значка', 'Він стоїть поруч з іншими застосунками']],
};
const MORE = {
  ios: [['Немає пункту «На Початковий екран»?', 'Унизу того самого списку натисни «Редагувати дії» і додай його.'], ['Адреса вгорі екрана?', 'Тоді «Поширити» — окрема кнопка: квадрат зі стрілкою вгору.']],
  and: [['Немає пункту «Установити»?', 'Відкрий Rozdily саме в Chrome, а не всередині іншого застосунку.'], ['Значок не з’явився?', 'Пошукай його в списку всіх застосунків і перетягни на екран.']],
};
const PARTS = [['line', 'arch', 'Хронологія', 'Усі дні однією стрічкою'], ['day', 'fold', 'День', 'Календар і один день цілком'], ['chap', 'chap', 'Розділи', 'Найкраще, зібране в гарну сторінку'], ['find', 'find', 'Пошук', 'За словом, місяцем або роком'], ['set', 'set', 'Налаштування', 'Де лежить архів і скільки місця'], ['icon', 'phone', 'Значок на екран', 'Для iPhone й Android']];
const FACTS = [['heart', 'Для чого це', 'Подорож, перший рік дитини, ремонт, навчання або просто звичайні дні, які шкода забути.'], ['lock', 'Хто це бачить', 'Записи бачиш лише ти. Розділ побачить кожен, у кого є посилання на нього.'], ['cloud', 'Де все зберігається', 'У твоєму власному Google Drive. Інших твоїх файлів Rozdily не бачить.']];

/* ---------- розмітка ---------- */
const ring = x => `<span class="g-ring"><svg class="pr" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" pathLength="100"/><circle cx="20" cy="20" r="19" pathLength="100"/></svg>${typeof x === 'number' ? `<em>${x}</em>` : ic(x, 1.8)}</span>`;
const points = list => list.map(([i, t, d, bt, bd], n) => `<li><button type="button" class="g-pt" data-pt="${n}">${ring(i)}<span><b>${big && bt || t}</b><small>${big && bd || d}</small></span></button></li>`).join('');
const about = () => `<p class="g-h3">Що є в застосунку</p><ul class="g-list">${PARTS.map(([p, i, t, d]) => `<li><button type="button" data-to-page="${p}">${ic(i)}<span><b>${t}</b><small>${d}</small></span>${ic('right', 2)}</button></li>`).join('')}</ul>
<p class="g-h3">Коротко про важливе</p><ul class="g-list g-facts">${FACTS.map(([i, t, d]) => `<li>${ic(i)}<span><b>${t}</b><small>${d}</small></span></li>`).join('')}</ul>`;
const pageHtml = p => `<section class="g-page" data-page="${p.id}" role="tabpanel" aria-label="${p.tab}"><div class="g-in">
<div class="g-stick"><div class="film"><button type="button" class="film-b" aria-label="Пауза"><i></i></button></div><p class="g-cap">На телефоні це виглядає так</p></div>
<div class="g-txt"><h2>${p.h}</h2><p class="g-lead">${p.lead}</p>
${p.id === 'icon' ? '<div class="g-os" role="group" aria-label="Твій телефон"><button type="button" data-os="ios">iPhone</button><button type="button" data-os="and">Android</button></div>' : ''}
<ol class="g-pts">${points(p.pts)}</ol>${p.id === 'main' ? about() : ''}${p.id === 'icon' ? '<div class="g-tail"></div>' : ''}${p.go ? `<button type="button" class="g-go" data-leave="${p.id}">${p.go}</button>` : ''}</div>
</div></section>`;

let root, veil, box, tabsBox, pagesBox, tabs, pages, thumb, ready = null, drawn = '', films = {};
// оболонка й вигляд: один раз. Поки вигляд не завантажився, нічого не показуємо
const build = () => ready || (ready = new Promise((ok, no) => {
  root = host.shadowRoot || host.attachShadow({ mode: 'open' });
  root.innerHTML = `<link rel="stylesheet" href="guide.css?v=88"><div class="veil"></div><div class="g" tabindex="-1" role="dialog" aria-modal="true" aria-label="Як це працює"><div class="g-top"><button type="button" class="g-logo" aria-label="Закрити інструкцію"><span>Rozdily</span></button><span class="g-sub">як це працює</span><button type="button" class="g-x" aria-label="Закрити">${ic('x', 2)}</button></div><div class="g-tabs" role="tablist" aria-label="Сторінки інструкції"></div><div class="g-pages"></div></div>`;
  const q = s => root.querySelector(s), css = q('link'); veil = q('.veil'); box = q('.g'); tabsBox = q('.g-tabs'); pagesBox = q('.g-pages'); drawn = ''; css.onload = ok; css.onerror = no;
  box.addEventListener('click', click); veil.addEventListener('click', () => shut());
  pagesBox.addEventListener('scroll', () => { slide(); clearTimeout(settle); settle = setTimeout(arrive, 110); }, { passive: true });
  pagesBox.addEventListener('pointerdown', grab);
  new ResizeObserver(() => { if (on && now >= 0) { pagesBox.scrollTo({ left: now * pagesBox.clientWidth, behavior: 'instant' }); slide(); } }).observe(pagesBox);
}).catch(e => { ready = null; throw e; }));
function draw() {
  const key = big ? 'big' : 'phone'; if (drawn === key) return; drawn = key;
  tabsBox.innerHTML = '<i class="g-thumb" aria-hidden="true"></i>' + PAGES.map(p => `<button type="button" role="tab" data-to-page="${p.id}" aria-selected="false">${p.tab}</button>`).join(''); pagesBox.innerHTML = PAGES.map(pageHtml).join('');
  thumb = tabsBox.firstChild; tabs = [...tabsBox.querySelectorAll('button')]; pages = [...pagesBox.children]; drawOs();
}
const index = id => PAGES.findIndex(p => p.id === id);
function drawOs() {
  const page = pages[index('icon')], q = s => page.querySelector(s); q('.g-os').classList.toggle('and', os === 'and'); for (const b of page.querySelectorAll('[data-os]')) b.setAttribute('aria-pressed', String(b.dataset.os === os));
  q('.g-pts').innerHTML = points(ICON[os]);
  q('.g-tail').innerHTML = `<div class="g-now" hidden><button type="button" class="g-go main" data-install>Установити одразу</button><p class="g-note">Без цих кроків: Chrome сам відкриє вікно встановлення</p></div><details class="g-help"><summary>Не виходить?${ic('down', 2)}</summary>${MORE[os].map(([t, d]) => `<p><b>${t}</b>${d}</p>`).join('')}</details>`; fresh();
}
// «Установити одразу» — лише коли Chrome на цьому телефоні справді готовий поставити значок; кнопки «Відкрити…» — лише після входу
function fresh() {
  if (!A || !pages) return; root.querySelector('.g-now').hidden = os !== 'and' || !A.canInstall(); for (const b of root.querySelectorAll('[data-leave]')) b.hidden = !A.inside();
}

/* ---------- живий телефон кожної сторінки ---------- */
const CAP = { play: ['pause', 'Пауза'], pause: ['play', 'Продовжити'], done: ['again', 'Показати ще раз'], idle: ['play', 'Показати'] };
function film(i) {
  const p = PAGES[i], key = p.id === 'icon' ? os : p.id; if (films[p.id] && films[p.id].key === key) return films[p.id];
  const page = pages[i], win = page.querySelector('.film'), btn = win.querySelector('.film-b'); if (films[p.id]) films[p.id].end();
  const f = films[p.id] = new Film(win, SCENES[key]); f.key = key; f.box.inert = true; f.box.setAttribute('aria-hidden', 'true'); let run = null;
  f.onstate = s => { btn.firstChild.innerHTML = ic(CAP[s][0], 2.2); btn.setAttribute('aria-label', CAP[s][1]); if (run) s === 'pause' ? run.pause() : s === 'play' && run.playState === 'paused' && run.play(); };
  f.onmark = (k, ms, soft) => {  // кільце довкола значка йде рівно стільки, скільки триває пункт
    const all = [...page.querySelectorAll('.g-pt')]; if (run) { run.cancel(); run = null; } all.forEach((e, n) => { e.classList.toggle('on', n === k); e.setAttribute('aria-pressed', String(n === k)); }); if (k < 0 || soft) return;
    const c = all[k] && all[k].querySelector('.pr circle:last-child'); if (c) run = c.animate([{ strokeDashoffset: 101.5 }, { strokeDashoffset: 0 }], { duration: ms || 1, fill: 'forwards' });
  };
  f.onstate('idle'); return f;
}
const playing = () => (on && now >= 0 && films[PAGES[now].id]) || null;
document.addEventListener('visibilitychange', () => { const f = playing(); if (f) f.pause(document.hidden); });

/* ---------- вкладки ---------- */
let now = -1, on = false, busy = false, settle = 0;
function slide() {  // підкладка їде разом із пальцем, активна назва тримається посередині
  const W = pagesBox.clientWidth; if (!W) return; const p = Math.max(0, Math.min(PAGES.length - 1, pagesBox.scrollLeft / W)), a = Math.floor(p), b = Math.min(a + 1, PAGES.length - 1), mix = (x, y) => x + (y - x) * (p - a), x = mix(tabs[a].offsetLeft, tabs[b].offsetLeft), w = mix(tabs[a].offsetWidth, tabs[b].offsetWidth), at = Math.round(p);
  thumb.style.transform = `translateX(${x}px)`; thumb.style.setProperty('--w', w + 'px'); tabsBox.scrollLeft = x + w / 2 - tabsBox.clientWidth / 2; tabs.forEach((t, i) => t.setAttribute('aria-selected', String(i === at)));
}
function arrive() {
  const i = Math.round(pagesBox.scrollLeft / Math.max(1, pagesBox.clientWidth)); if (!on || busy || i === now) return; const f = playing(); if (f) f.rest(); now = i; film(i).play(0);
  // у пам’яті телефона живуть лише ця сторінка й сусідні
  PAGES.forEach((p, j) => { if (films[p.id] && Math.abs(j - i) > 1) { films[p.id].end(); delete films[p.id]; } }); for (const j of [i + 1, i - 1]) if (PAGES[j]) (window.requestIdleCallback || setTimeout)(() => on && now >= 0 && Math.abs(j - now) < 2 && film(j));
}
function toPage(id, quick) { const i = index(id); if (i < 0) return; pages[i].scrollTop = 0; pagesBox.scrollTo({ left: i * pagesBox.clientWidth, behavior: quick || calm.matches ? 'instant' : 'smooth' }); }
function click(e) {
  const t = e.target, go = t.closest('[data-to-page]'), pt = t.closest('.g-pt'), b = t.closest('.film'), o = t.closest('[data-os]'), leave = t.closest('[data-leave]'); if (dragged || !on || now < 0) return;
  if (go) return toPage(go.dataset.toPage);
  if (pt) return void film(now).play(+pt.dataset.pt, true);
  if (b) { const f = film(now); return void (f.state === 'play' ? f.pause(true) : f.state === 'pause' ? f.pause(false) : f.play(0)); }
  if (o) { if (o.dataset.os !== os) { os = o.dataset.os; drawOs(); film(now).play(0); } return; }
  if (leave) return void shut(() => A.show(leave.dataset.leave));
  if (t.closest('[data-install]')) return void A.install();
  if (t.closest('.g-x') || t.closest('.g-logo')) shut();
}
// мишкою сторінки теж можна тягнути вбік
let drag = null, dragged = false;
function grab(e) { dragged = false; if (e.pointerType === 'mouse' && !e.button) drag = { x: e.clientX, s: pagesBox.scrollLeft }; }
addEventListener('pointermove', e => { if (!drag) return; const d = drag.x - e.clientX; if (!dragged && Math.abs(d) < 8) return; dragged = true; pagesBox.classList.add('grab'); pagesBox.scrollLeft = drag.s + d; });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => {
  if (!drag) return; const d = drag.x - e.clientX, W = pagesBox.clientWidth, i = Math.round(drag.s / W) + (Math.abs(d) > 50 ? Math.sign(d) : 0); drag = null; if (!dragged) return;
  pagesBox.scrollTo({ left: Math.max(0, Math.min(PAGES.length - 1, i)) * W, behavior: 'smooth' }); setTimeout(() => { pagesBox.classList.remove('grab'); dragged = false; }, 420);
});
// клавіші: поки інструкцію відкрито, вони лише для неї
addEventListener('keydown', e => {
  if (!on) return; const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (e.key !== 'Escape' && !d) return;
  e.preventDefault(); e.stopPropagation(); if (!d) shut(); else if (now >= 0 && PAGES[now + d]) toPage(PAGES[now + d].id);
}, true);

/* ---------- застосунок під інструкцією ---------- */
// натискань він не отримує; на комп’ютері цим, гортанням і кнопкою «Назад» браузера опікується wide.js (lock)
let quiet = [];
function still(v) {
  const w = A.wide(); if (w) w.lock();
  if (v && !w) { quiet = [...document.body.children].filter(n => n !== host && n.id !== 'toast' && !n.inert && !/^(SCRIPT|LINK|STYLE)$/.test(n.tagName)); for (const n of quiet) n.inert = true; }
  if (!v) { for (const n of quiet) n.inert = false; quiet = []; }
}
// на телефоні інструкція закриває його повністю: поки так, сторінка під нею не гортається і не малюється
const cover = v => { v = v && !A.wide(); for (const n of [html, document.body]) n.classList.toggle('sheet-open', v); html.classList.toggle('g-on', v); };

/* ---------- розкриття з логотипа й назад ---------- */
const spot = () => { const e = A.anchor(), r = e && e.getBoundingClientRect(); return r && r.width ? r : new DOMRect(20, 12, 82, 36); };
const inset = (r, R) => `inset(${r.top - R * .45}px ${innerWidth - r.right - R * .9}px ${innerHeight - r.bottom - R * .45}px ${r.left - R * .9}px round ${2.4 * R}px)`, FULL = 'inset(0px 0px 0px 0px round 0px)';
const small = r => { const b = box.getBoundingClientRect(); return `translate(${(r.left + r.width / 2 - b.left - b.width / 2) * .8}px,${(r.top + r.height / 2 - b.top - b.height / 2) * .8}px) scale(.32)`; };
const unit = () => parseFloat(getComputedStyle(host).fontSize);
// повертає true, коли інструкція справді відкрилася
async function open(id, app) {
  if (on) { toPage(id); return true; } if (busy) return false; busy = true; A = app;
  try { await Promise.race([build(), nap(9000).then(() => { throw new Error('guide.css'); })]); } catch (e) { busy = false; A.toast('Інструкція не відкрилася. Перевір інтернет і спробуй ще раз.'); return false; }
  const r = spot(), same = A.title() === 'Rozdily', o = { duration: 560, easing: CURVE, fill: 'backwards' }; big = !!A.wide(); back = document.activeElement;
  draw(); fresh(); host.hidden = false; on = true; now = -1; toPage(id, true); slide(); film(Math.max(0, index(id))); still(true);
  if (!calm.matches) {
    const R = unit(), all = [veil.animate([{ opacity: 0 }, { opacity: 1 }], o)];
    if (big) all.push(box.animate([{ opacity: 0, transform: small(r) }, { opacity: 1, offset: .45 }, { opacity: 1, transform: 'none' }], o));
    else {
      const up = (q, delay, y) => root.querySelectorAll(q).forEach(e => e.animate([{ opacity: 0, transform: `translateY(${y * R}px)` }, { opacity: 1, transform: 'none' }], { duration: 460, delay, easing: CURVE, fill: 'backwards' }));
      root.querySelector('.g-logo span').animate([{ opacity: same ? 1 : 0 }, { opacity: 1 }], { duration: 240 }); up('.g-sub', 130, 0); up('.g-x', 130, 0); up('.g-tabs', 90, .8); up('.g-pages', 130, 2.4);
      all.push(box.animate([{ clipPath: inset(r, R) }, { clipPath: FULL }], o));
    }
    await Promise.all(all.map(a => a.finished)).catch(() => {});
  }
  cover(true); busy = false; arrive(); box.focus({ preventScroll: true }); return true;
}
let back = null;
// then — куди перейти в застосунку: він стає на місце ще до того, як інструкція згорнеться
async function shut(then) {
  if (!on || busy) return; const f = playing(); busy = true; on = false; if (f) f.pause(true); cover(false); still(false); if (then) then();
  if (!calm.matches) {
    const r = spot(), R = unit(), o = { duration: big ? 300 : 440, easing: 'cubic-bezier(.4,.1,.1,1)', fill: 'forwards' }, a = [];
    if (big) a.push(box.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: small(r) }], o), veil.animate([{ opacity: 1 }, { opacity: 0 }], o));
    else a.push(box.animate([{ clipPath: FULL }, { clipPath: inset(r, R) }], o), box.animate([{ opacity: 1 }, { opacity: 1, offset: .8 }, { opacity: 0 }], o), veil.animate([{ opacity: .65 }, { opacity: 0 }], o), ...[...root.querySelectorAll('.g-pages,.g-tabs,.g-sub,.g-x')].map(e => e.animate([{ opacity: 1 }, { opacity: 0 }], { ...o, duration: 230 })));
    await a[0].finished.catch(() => {}); host.hidden = true; for (const x of a) x.cancel();
  }
  host.hidden = true; for (const k in films) films[k].end(); films = {}; now = -1; busy = false; const e = then || !back || !back.isConnected || back === document.body ? A.anchor() : back; if (e) e.focus({ preventScroll: true });
}
// вікно стало ширшим чи вужчим за межу: та сама сторінка в іншому вигляді
matchMedia('(min-width: 901px) and (min-height: 480px)').addEventListener('change', () => {
  if (!on || busy) return; const id = PAGES[Math.max(0, now)].id; still(false); cover(false); for (const k in films) films[k].end(); films = {}; now = -1; big = !!A.wide(); draw(); fresh(); still(true); cover(true); toPage(id, true); slide(); arrive();
});

window.CSGuide = {
  open, shut, fresh, warm: () => { build().catch(() => {}); }, get on() { return on; },
  state: () => { const f = playing(); return { on, busy, page: now < 0 ? '' : PAGES[now].id, os, big, film: f ? { state: f.state, cur: f.cur } : null }; }  // для перевірок
};
})();
