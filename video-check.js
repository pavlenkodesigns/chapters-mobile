/* Проба відео (30.12.2026): чи може цей телефон сам зробити легку копію довгого відео. Робить усе модуль lite-video.js.
   Спершу дві проби по 3 секунди: кадр зменшує сам кодувальник («напряму») або полотно. Яка краща, тою робимо все відео.
   Нічого не надсилає. У пам’яті телефона лежить один запис KEY: де зупинилися (якщо iPhone закриє сторінку посеред роботи,
   наступного разу це буде видно) або підсумок останньої проби */
(() => {
'use strict';
const $ = id => document.getElementById(id), KEY = 'rz_video_check', HOW = { direct: 'напряму', canvas: 'полотно' }, SHOT = 'Зроби знімок цього екрана й надішли його в чат.';
const one = x => (+x).toFixed(1).replace('.', ','), mb = n => one(n / 1e6) + ' МБ', clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const long = s => { const n = Math.max(1, Math.round(s)), a = n % 10, b = n % 100; return n > 90 ? `${Math.floor(n / 60)} хв ${n % 60} с` : n + (a === 1 && b !== 11 ? ' секунду' : a > 1 && a < 5 && (b < 12 || b > 14) ? ' секунди' : ' секунд'); };
const put = o => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} };
let last = (() => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } })();

let busy = false, stage = '', pct = 0, now = {}, urls = [], hides = [], hidAt = 0, saved = 0, lock = null, lit = '';
const line = (name, text) => { const d = document.createElement('div'), b = document.createElement('b'); b.textContent = name + ': '; d.append(b, text); $('tech').append(d); $('tech').hidden = false; };
const broken = () => `сторінка закрилася на ${last.pct}% (${last.stage}), ${last.when}, ${last.size ? mb(last.size) : ''} ${last.info || ''}`;
function device() { const ua = navigator.userAgent, v = (/(?:CriOS|FxiOS|EdgA?|Chrome|Version)\/[\d.]+/.exec(ua) || [''])[0], os = (/(?:iPhone OS|CPU OS|Android|Windows NT|Mac OS X) [\d._]+/.exec(ua) || [''])[0]; return [os, v, `${screen.width}×${screen.height}@${devicePixelRatio}`, (navigator.hardwareConcurrency || '?') + ' ядер', lit].filter(Boolean).join(' · '); }
const near = l => l.bad ? 'не порівнялося (' + l.bad + ')' : `різниця ${l.diff}%, світло ${l.light > 0 ? '+' : ''}${l.light}%`;
const about = r => `${one(r.sec)} с за ${one(r.ms / 1000)} с · ${mb(r.blob.size)} · ${one(r.blob.size * 8 / r.sec / 1e6)} Мбіт/с · ${r.w}×${r.h} · ${near(r.look)} · кадрів ${r.frames} з ${r.want}, опорних ${r.keys}${r.lag[0] || r.lag[1] ? ', запас ' + r.lag.join('/') : ''}${r.idle ? ', пауз ' + r.idle : ''}${r.turned ? ', переставлені' : ''}`;
const fell = e => `${e.code || e.name || ''} ${e.message}`;

const step = s => { stage = s; saved = Date.now(); put({ stage, pct, when: new Date().toLocaleString('uk-UA'), ...now }); };
function show(p, text) { pct = Math.min(99, Math.round(p * 100)); $('pct').textContent = pct + '%'; document.querySelector('#bar i').style.transform = `scaleX(${p})`; $('left').textContent = text; if (Date.now() - saved > 1000) step(stage); }
// поки працюємо, екран не має гаснути: заблокований телефон зупиняє відеочип
async function awake() { if (!busy || document.hidden) return; try { lock = await navigator.wakeLock.request('screen'); lit = 'екран не гасне'; } catch (e) { lit = 'екран може згаснути: ' + e.name; } }
document.addEventListener('visibilitychange', () => { if (document.hidden) hidAt = Date.now(); else { if (busy && hidAt) hides.push(`на ${pct}% (${stage}), ${long((Date.now() - hidAt) / 1000)}`); awake(); } });

async function work(lv, file, tell) {
  step('читаю файл'); show(0, 'Читаю відео…'); const f = await lv.info(file); now.info = `${f.w}×${f.h} ${f.codec}`;
  tell('Файл', `${(file.type || 'без типу').replace('video/', '')} ${mb(file.size)} · ${clock(f.sec)} · ${f.w}×${f.h} · ${f.fps} к/с · ${f.codec} · ${f.bits} біт${f.hdr ? ' HDR' : ''} · колір ${f.trc} · поворот ${f.turn} · кадри через ${f.depth} · ${one(f.rate / 1e6)} Мбіт/с · звук ${f.sound || 'немає'}`);
  const tries = {}, look = (r, o) => lv.compare(file, r.blob, o).catch(e => ({ bad: e.code })); let trouble = null, i = 0;
  for (const how of ['direct', 'canvas']) {
    const name = 'проба ' + HOW[how]; if (last && last.stage === name) { tell('Проба ' + HOW[how], 'пропущена: минулого разу на ній сторінка закрилася'); continue; }
    show(0.02 + 0.04 * i++, 'Пробую на перших секундах…'); step(name);
    try { const r = await lv.make(file, { how, limit: 3, mute: true, stuck: 8 }); r.look = await look(r, { limit: 3 }); tries[how] = r; tell('Проба ' + HOW[how], about(r) + (r.stops.length ? ' · обриви: ' + r.stops.map(s => s.code).join(', ') : '')); }
    catch (e) { tell('Проба ' + HOW[how], 'не вийшло: ' + fell(e)); trouble = e; }
  }
  // напряму кольори не перераховуються, тож цей спосіб кращий, якщо працює правильно й не набагато повільніший. HDR — лише через полотно
  const d = tries.direct, c = tries.canvas, fine = r => r && !r.look.bad && r.look.diff < 6, order = fine(d) && !f.hdr && f.bits === 8 && (!fine(c) || d.ms < c.ms * 1.5) ? ['direct', 'canvas'] : ['canvas', 'direct'];
  if (last && last.stage === 'копія ' + HOW[order[0]]) order.reverse();  // минулого разу на цьому способі сторінка закрилася
  for (const how of order.filter(x => tries[x])) try {
    show(0.1, 'Рахую, скільки це триватиме…'); step('копія ' + HOW[how]); const t0 = performance.now();
    const r = await lv.make(file, { how, onProgress: p => { const t = (performance.now() - t0) / 1000; show(0.1 + p * 0.86, t > 2 && p > 0.02 ? 'Лишилося приблизно ' + long(t / p * (1 - p)) : 'Рахую, скільки це триватиме…'); } });
    show(0.97, 'Порівнюю з оригіналом…'); step('порівняння'); r.look = await look(r); const k = r.col;
    tell('Копія ' + HOW[how], about(r) + ` · у файлі ${r.from} · колір ${k ? [k.primaries, k.transfer, k.matrix, k.fullRange ? 'повний' : 'вузький'].join('/') : 'не сказав'}`);
    if (r.stops.length) tell('Обриви', r.stops.map(s => `${s.at}% ${s.code} ${s.msg}${s.away ? ' (згорнуто)' : ''}`).join('; ')); return r;
  } catch (e) { tell('Копія ' + HOW[how], `не вийшла на ${pct}%: ${fell(e)}`); trouble = e; }
  throw trouble || new Error('жодна проба не вдалася');
}

async function go(file) {
  const v = $('v'); busy = true; hides = []; now = { size: file.size }; awake(); v.pause(); v.onerror = v.onloadedmetadata = null; v.removeAttribute('src'); v.load(); urls.forEach(u => URL.revokeObjectURL(u)); urls = [];
  $('head').textContent = 'Роблю легку копію'; $('say').textContent = 'Не закривай цю сторінку й не блокуй телефон.'; $('pick').hidden = $('see').hidden = $('tech').hidden = true; $('work').hidden = false; scrollTo(0, 0);
  const told = [], tell = (a, b) => told.push([a, b]); let lv = null, r = null; if (last && last.stage) tell('Минулого разу', broken());
  try { lv = LiteVideo.open(); r = await work(lv, file, tell); } catch (e) { tell('Помилка', `${stage}, ${pct}%: ${fell(e)}`); }
  if (hides.length) tell('Згортали', hides.join('; ')); told.unshift(['Пристрій', device()]); if (lv) lv.close(); busy = false; last = null; put({ told }); if (lock) lock.release().catch(() => {}); lock = null;
  $('tech').replaceChildren(); for (const x of told) line(...x);
  $('work').hidden = true; $('pick').hidden = false; $('pickname').textContent = 'Спробувати інше відео'; document.querySelector('main').append($('pick'));
  $('head').textContent = r ? 'Вийшло!' : 'Не вийшло'; $('say').textContent = r ? `Було ${mb(file.size)}, стало ${mb(r.blob.size)}. Відео на ${clock(r.sec)} телефон обробив за ${long(r.ms / 1000)}. ${SHOT} Нижче можна подивитися саму копію.` : 'Це теж відповідь. ' + SHOT;
  if (r) { urls = [URL.createObjectURL(r.blob), URL.createObjectURL(file)]; $('see').hidden = false; seen = {}; view(0); }
  scrollTo(0, 0);
}

// перемикаєш, а момент лишається той самий: так видно різницю
let seen = {};
function view(i) {
  const v = $('v'), t = v.currentTime || 0.1, on = !v.paused, say = text => { if (!seen[i]) { seen[i] = 1; line(i ? 'Плеєр, оригінал' : 'Плеєр, копія', text); } };
  $('copy').setAttribute('aria-pressed', String(!i)); $('orig').setAttribute('aria-pressed', String(!!i));
  v.onloadedmetadata = () => say(`${v.videoWidth}×${v.videoHeight}, ${one(v.duration)} с`); v.onerror = () => say('не відкрив: ' + (v.error ? v.error.code + ' ' + v.error.message : ''));
  v.src = urls[i] + '#t=' + t.toFixed(2); if (on) v.play().catch(() => {});
}
$('copy').onclick = () => view(0); $('orig').onclick = () => view(1);
$('file').onchange = e => { const f = e.target.files[0]; if (f) go(f).finally(() => { e.target.value = ''; }); };

if (last && last.stage) { $('say').textContent = 'Минулого разу сторінка закрилася посеред роботи. ' + SHOT + ' А потім спробуй ще раз.'; line('Минулого разу', broken()); line('Пристрій', device()); }
else if (last && last.told) { line('Минула проба', ''); for (const x of last.told) line(...x); }
})();
