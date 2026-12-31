/* Rozdily: запис голосу просто в рядку кнопок (2.24.0). Кнопка мікрофона плавно розкривається в овал, обабіч виходять «прибрати» й «готово».
   В овалі п’ять рисок рухаються за голосом, по краю біжить коротка лінія. Дотик до овалу ставить запис на паузу, ще один — продовжує.
   Сам запис веде app.js, тут лише вигляд. Поки телефон дає мікрофон, овал сірий: червоним він стає тієї миті, коли запис справді пішов */
(() => {
'use strict';
const NS = 'http://www.w3.org/2000/svg';
const sv = (name, at, ...kids) => { const n = document.createElementNS(NS, name); for (const k in at) n.setAttribute(k, at[k]); n.append(...kids); return n; };
const el = (tag, cls, ...kids) => { const n = document.createElement(tag); n.className = cls; n.append(...kids); return n; };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const OUT = 'cubic-bezier(.32,.72,0,1)', IN = 'cubic-bezier(.4,0,.2,1)';
const CROSS = 'M20 20 34 34M34 20 20 34', CHECK = 'M19.300 28.200 24.700 34.200 34.700 20.200';
// п’ять рисок: яка заввишки, як швидко коливається й звідки починає — щоб сусідні не рухалися разом
const TALL = [.78, .42, 1, .36, .82], SPEED = [5.1, 7.4, 4.2, 6.6, 5.8], PHASE = [0, 1.9, 3.4, 4.6, 5.9];
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;

/* o: mic — кнопка мікрофона, foot — рядок, у якому вона стоїть; level() — гучність 0…1 (null — виміряти нічим), len() — скільки секунд записано;
   onNo, onOk, onPill — кнопки; onShut — овал уже згорнувся */
function open(o) {
  const { mic, foot } = o, from = mic.getBoundingClientRect(), key = document.activeElement === mic;
  const button = (cls, label, run, ...kids) => { const b = el('button', cls, ...kids); b.type = 'button'; b.setAttribute('aria-label', label); b.onclick = run; return b; };
  const icon = d => sv('svg', { viewBox: '0 0 54 54', 'aria-hidden': 'true' }, sv('path', { d }));
  const lines = TALL.map(() => sv('line', {})), wave = sv('svg', { class: 'vr-wave', 'aria-hidden': 'true' }, ...lines), path = sv('path', {}), run = sv('svg', { class: 'vr-run', 'aria-hidden': 'true' }, path);
  const pic = mic.querySelector('svg').cloneNode(true); pic.setAttribute('class', 'vr-mic');
  const time = el('span', 'vr-time'); time.setAttribute('role', 'timer');
  const no = button('vr-b', 'Прибрати голосове', o.onNo, icon(CROSS)), pill = button('vr-pill', 'Пауза', o.onPill, run, wave, pic), ok = button('vr-b', 'Готово', o.onOk, icon(CHECK));
  const row = el('div', 'vr-row', no, pill, ok), box = el('div', 'vr', time, row); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Запис голосу');
  let st = '', raf = 0, last = 0, vol = 0, said = '', lap = null, shutting = false, H = 54, MAX = 24;

  function state(s) {
    if (shutting || s === st) return; st = s; box.dataset.s = s; pill.setAttribute('aria-label', s === 'rest' ? 'Продовжити запис' : 'Пауза'); pill.disabled = s === 'wait';
    if (lap) s === 'on' ? lap.play() : lap.pause();
  }
  // лінія йде рівно по краю овалу: розміри беремо з екрана (у вікні комп’ютера овал менший)
  function measure() {
    const w = pill.offsetWidth || 104, h = H = pill.offsetHeight || 54, thick = h * .047, i = thick / 2, r = h / 2 - i, len = 2 * (w - h) + 2 * Math.PI * r, mid = w / 2, gap = h * .174;
    MAX = h * .45; for (const s of [wave, run]) s.setAttribute('viewBox', `0 0 ${w} ${h}`);
    path.setAttribute('d', `M${w - h / 2} ${i}A${r} ${r} 0 0 1 ${w - h / 2} ${h - i}H${h / 2}A${r} ${r} 0 0 1 ${h / 2} ${i}z`);
    path.style.strokeWidth = thick; path.style.strokeDasharray = `${len * .15} ${len * .85}`;
    lines.forEach((l, k) => { const x = mid + (k - 2) * gap; l.setAttribute('x1', x); l.setAttribute('x2', x); l.style.strokeWidth = h * .088; });
    if (!calm.matches && path.animate) { lap = path.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: -len }], { duration: 3200, iterations: Infinity }); lap.pause(); }
  }
  function frame(t) {
    raf = requestAnimationFrame(frame); const dt = Math.min(80, t - (last || t)), s = t / 1000, on = st === 'on'; last = t;
    let v = on ? o.level() : 0; if (v == null) v = .5 + .3 * Math.sin(s * 3.1) * Math.sin(s * 1.7);  // гучності не видно (старий браузер): рухаємося самі
    vol += (v - vol) * (1 - Math.exp(-dt / (v > vol ? 40 : 170)));
    lines.forEach((l, k) => {
      const quiet = on ? .06 * (1 + Math.sin(s * 2.6 - k * .9)) : 0, a = Math.min(1, quiet + vol * TALL[k] * (calm.matches ? 1 : .68 + .32 * Math.sin(s * SPEED[k] + PHASE[k]))), half = Math.max(.02, a * MAX / 2);
      l.setAttribute('y1', H / 2 - half); l.setAttribute('y2', H / 2 + half);
    });
    const x = (st === 'rest' ? 'Пауза · ' : '') + mmss(o.len()); if (x !== said) time.textContent = said = x;
  }
  // від чого овал відлітає й куди повертається: зсув між серединами. Рахуємо від одного екрана, тож вікно може тим часом рухатися
  const away = r => { const a = row.getBoundingClientRect(); return `translate(${r.left + r.width / 2 - a.left - a.width / 2}px,${r.top + r.height / 2 - a.top - a.height / 2}px)`; };
  const move = (n, a, b, ms, wait, ease) => n.animate([a, b], { duration: ms, delay: wait || 0, easing: ease || OUT, fill: 'both' });

  foot.append(box); foot.classList.add('vr-on', 'vr-keep'); state('wait'); time.textContent = said = '0:00';
  requestAnimationFrame(() => {  // форма вже стоїть на своєму місці (у вікні комп’ютера поле тієї ж миті розкривається)
    if (!box.isConnected) return; measure(); raf = requestAnimationFrame(frame);
    if (key) ok.focus({ preventScroll: true });
    if (calm.matches || !from.width || !row.animate) { if (box.animate) box.animate([{ opacity: 0 }, { opacity: 1 }], 160); return; }
    const w = pill.offsetWidth, h = pill.offsetHeight, side = h * .9, free = a => { a.onfinish = () => a.cancel(); };
    free(move(row, { transform: away(from) }, { transform: 'none' }, 540));
    free(move(pill, { width: from.width + 'px', height: from.height + 'px' }, { width: w + 'px', height: h + 'px' }, 540));
    free(move(no, { transform: `translateX(${side}px) scale(.3)`, opacity: 0 }, { transform: 'none', opacity: 1 }, 460, 90));
    free(move(ok, { transform: `translateX(${-side}px) scale(.3)`, opacity: 0 }, { transform: 'none', opacity: 1 }, 460, 90));
    free(move(time, { opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }, 360, 220));
  });

  // згортається назад у кнопку мікрофона
  function close() {
    if (shutting) return; const back = box.contains(document.activeElement); state('end'); shutting = true; if (lap) lap.pause(); box.inert = true; foot.classList.remove('vr-on');
    const done = () => { cancelAnimationFrame(raf); box.remove(); foot.classList.remove('vr-keep'); if (back) mic.focus({ preventScroll: true }); o.onShut(); };
    const to = mic.getBoundingClientRect(); if (calm.matches || document.hidden || !to.width || !row.animate) { done(); return; }
    const h = pill.offsetHeight, side = h * .9;
    move(row, { transform: 'none' }, { transform: away(to) }, 340, 0, IN);
    move(pill, {}, { width: to.width + 'px', height: to.height + 'px' }, 340, 0, IN);
    move(no, {}, { transform: `translateX(${side}px) scale(.3)`, opacity: 0 }, 220, 0, IN);
    move(ok, {}, { transform: `translateX(${-side}px) scale(.3)`, opacity: 0 }, 220, 0, IN);
    move(time, {}, { opacity: 0 }, 140, 0, IN);
    setTimeout(done, 340);
  }
  return { state, close };
}
window.CSVoice = { open };
})();
