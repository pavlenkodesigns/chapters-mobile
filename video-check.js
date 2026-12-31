/* Проба відео (30.12.2026): чи може цей телефон сам зробити копію довгого відео. Робить усе модуль lite-video.js, той самий, що й у застосунку.
   Версія 3 — хороша копія (Full HD) замість завеликого оригіналу: пишемо її на диск телефона й показуємо поруч з оригіналом, кадр у кадр.
   Адреса з #lite робить легку копію, як версія 2. #all — перевірити всі способи відкрити копію.
   Спершу проби по 3 секунди: кадр іде в кодувальник «напряму» або через полотно, і ще HEVC — новіший, легший запис. Яка краща, тою робимо все відео.
   Нічого не надсилає. У пам’яті телефона лежить один запис KEY: де зупинилися (якщо iPhone закриє сторінку посеред роботи,
   наступного разу це буде видно) або підсумок останньої проби. Копію FILE на диску прибираємо, щойно сторінку закрили чи відкрили знову */
(() => {
'use strict';
const flags = location.hash.slice(1).split(','), LITE = flags.includes('lite'), ALL = flags.includes('all'), FILE = 'rz-video-check.mp4', KIND = LITE ? {} : LiteVideo.GOOD, LOOK = LITE ? {} : { ...KIND, fine: true };
const NAME = LITE ? 'Легка копія' : 'Хороша копія', DOING = LITE ? 'Роблю легку копію' : 'Роблю хорошу копію';
const $ = id => document.getElementById(id), KEY = 'rz_video_check', HOW = { direct: 'напряму', canvas: 'полотно', hevc: 'HEVC' }, TRY = { direct: { how: 'direct' }, canvas: { how: 'canvas' }, ...(LITE ? {} : { hevc: { how: 'direct', codec: 'hevc' } }) }, SHOT = 'Зроби знімок цього екрана й надішли його в чат.';
const one = x => (+x).toFixed(1).replace('.', ','), mb = n => one(n / 1e6) + ' МБ', clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const long = s => { const n = Math.max(1, Math.round(s)), a = n % 10, b = n % 100; return n > 90 ? `${Math.floor(n / 60)} хв ${n % 60} с` : n + (a === 1 && b !== 11 ? ' секунду' : a > 1 && a < 5 && (b < 12 || b > 14) ? ' секунди' : ' секунд'); };
const put = o => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} };
let last = (() => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } })();

let busy = false, stage = '', pct = 0, now = {}, urls = [], hides = [], hidAt = 0, saved = 0, lock = null, lit = '';
const line = (name, text) => { const d = document.createElement('div'), b = document.createElement('b'); b.textContent = name + ': '; d.append(b, text); $('tech').append(d); $('tech').hidden = false; };
const broken = () => `сторінка закрилася на ${last.pct}% (${last.stage}), ${last.when}, ${last.size ? mb(last.size) : ''} ${last.info || ''}`;
function device() { const ua = navigator.userAgent, v = (/(?:CriOS|FxiOS|EdgA?|Chrome|Version)\/[\d.]+/.exec(ua) || [''])[0], os = (/(?:iPhone OS|CPU OS|Android|Windows NT|Mac OS X) [\d._]+/.exec(ua) || [''])[0]; return [os, v, `${screen.width}×${screen.height}@${devicePixelRatio}`, (navigator.hardwareConcurrency || '?') + ' ядер', lit].filter(Boolean).join(' · '); }
const near = l => l.bad ? 'не порівнялося (' + l.bad + ')' : `різниця ${l.diff}%, світло ${l.light > 0 ? '+' : ''}${l.light}%${l.psnr ? ', деталі ' + l.psnr : ''}`;
const about = r => `${one(r.sec)} с за ${one(r.ms / 1000)} с · ${mb(r.blob.size)} · ${one(r.blob.size * 8 / r.sec / 1e6)} Мбіт/с · ${r.w}×${r.h} · ${r.fps} к/с · ${near(r.look)} · кадрів ${r.frames} з ${r.want}, опорних ${r.keys}${r.lag[0] || r.lag[1] ? ', запас ' + r.lag.join('/') : ''}${r.idle ? ', пауз ' + r.idle : ''}${r.turned ? ', переставлені' : ''}`;
const hue = k => 'колір ' + (k ? [k.primaries, k.transfer, k.matrix, k.fullRange ? 'повний' : 'вузький'].join('/') : 'не сказав');
const fell = e => `${e.code || e.name || ''} ${e.message}`;

const step = s => { stage = s; saved = Date.now(); put({ stage, pct, when: new Date().toLocaleString('uk-UA'), ...now }); };
function show(p, text) { pct = Math.min(99, Math.round(p * 100)); $('pct').textContent = pct + '%'; document.querySelector('#bar i').style.transform = `scaleX(${p})`; $('left').textContent = text; if (Date.now() - saved > 1000) step(stage); }
// поки працюємо, екран не має гаснути: заблокований телефон зупиняє відеочип. Safari дозволяє це лише в мить дотику, зате потім пам’ятає дозвіл
async function awake() { if (document.hidden) return; try { const x = await navigator.wakeLock.request('screen'); if (lock) lock.release().catch(() => {}); lock = x; lit = 'екран не гасне'; } catch (e) { if (busy) lit = 'екран може згаснути: ' + e.name; } }
document.addEventListener('visibilitychange', () => { if (document.hidden) hidAt = Date.now(); else { if (busy && hidAt) hides.push(`на ${pct}% (${stage}), ${long((Date.now() - hidAt) / 1000)}`); if (busy) awake(); } });

/* ---------- чи відкриє файл сам програвач ---------- */
const opens = (blob, mark = '') => new Promise(done => {
  const v = document.createElement('video'), u = URL.createObjectURL(blob), end = x => { clearTimeout(t); v.onloadedmetadata = v.onerror = null; v.removeAttribute('src'); v.load(); v.remove(); URL.revokeObjectURL(u); done(x); }, t = setTimeout(() => end('мовчить'), 6000);
  v.muted = v.playsInline = true; v.preload = 'metadata'; v.className = 'try'; v.onloadedmetadata = () => end('так'); v.onerror = () => end('ні'); document.body.append(v); v.src = u + mark;
});
// заголовок копії: усе, що стоїть перед кадрами
async function headOf(blob) { const n = async p => new DataView(await blob.slice(p, p + 8).arrayBuffer()).getUint32(0), a = await n(0), b = await n(a); return new Uint8Array(await blob.slice(0, a + b).arrayBuffer()); }
const IN = { moov: 8, trak: 8, mdia: 8, minf: 8, stbl: 8, edts: 8, stsd: 16, avc1: 86, hvc1: 86, mp4a: 36 };
function each(u, hit) { const d = new DataView(u.buffer); let track = 0; (function walk(a, b) { for (let p = a; p + 8 <= b;) { const n = d.getUint32(p), t = String.fromCharCode(...u.subarray(p + 4, p + 8)); if (n < 8) return; if (t === 'trak') track++; hit(t, p, track, d, n); if (IN[t]) walk(p + IN[t], p + n); p += n; } })(0, u.length); }
// той самий файл, у якому змінено одну частину заголовка. Розміри не міняються, тож кадри лишаються на своїх місцях
const CHANGE = {
  'без кольору': (u, t, p) => t === 'colr' && u.set([102, 114, 101, 101], p + 4),
  'інший колір': (u, t, p, k, d) => { if (t === 'colr') { d.setUint16(p + 14, 1); u[p + 18] = 0; } },
  'без звуку': (u, t, p, k) => t === 'trak' && k === 2 && u.set([102, 114, 101, 101], p + 4),
  'без зсуву звуку': (u, t, p, k) => t === 'edts' && k === 2 && u.set([102, 114, 101, 101], p + 4),
  'без повороту': (u, t, p, k, d) => { if (t === 'tkhd' && k === 1) [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].forEach((x, i) => d.setUint32(p + 48 + i * 4, x)); },
  'без пропорцій': (u, t, p) => t === 'pasp' && u.set([102, 114, 101, 101], p + 4)
};
async function changed(blob, names) { const u = await headOf(blob); each(u, (...a) => names.forEach(n => CHANGE[n](u, ...a))); return new Blob([u, blob.slice(u.length)], { type: 'video/mp4' }); }
async function tryOpen(blob, file, tries, tell) {
  const told = [], MARK = '#t=0.10'; let best = null; const one = async (name, b, mark) => { const x = await opens(b, mark); told.push(name + ' — ' + x); if (x === 'так' && !best && !mark && b !== file && !/проба/.test(name)) { best = b; } return x; };
  await one('просто', blob); await one('з міткою часу', blob, MARK); if (blob.disk) await one('файл з диска як є (' + (blob.raw.type || 'без типу') + ')', blob.raw);
  if (!best || ALL) { if (blob.size < 3e8) await one('з пам’яті сторінки', new Blob([await blob.arrayBuffer()], { type: 'video/mp4' })); for (const n of Object.keys(CHANGE)) await one(n, await changed(blob, [n])); await one('без усього цього', await changed(blob, Object.keys(CHANGE))); }
  for (const h of Object.keys(TRY)) if (tries[h]) await one('проба ' + HOW[h], tries[h].blob);
  await one('оригінал просто', file); await one('оригінал з міткою', file, MARK); tell('Чи відкриває програвач', told.join('; ')); if (best && !LITE && !ALL) return best;
  const hex = a => [...a].map(x => x.toString(16).padStart(2, '0')).join(''), u = await headOf(blob), h = []; each(u, (t, p, k, d, n) => { if (t === 'mvhd') h.push('годинник ' + d.getUint32(p + 20)); else if (/^(avcC|esds|elst)$/.test(t)) h.push(t + ' ' + hex(u.subarray(p + 8, p + n))); else if (t === 'tkhd' && k === 1) h.push('поворот ' + [0, 1, 3, 4, 6, 7].map(i => d.getInt32(p + 48 + i * 4) / 65536).join(' ')); }); tell('Заголовок копії', h.join(' · ') + ' · кадр ' + hex(new Uint8Array(await blob.slice(u.length + 8, u.length + 28).arrayBuffer())));
  return best;
}

async function work(lv, file, tell, tries) {
  step('читаю файл'); show(0, 'Читаю відео…'); const f = await lv.info(file); now.info = `${f.w}×${f.h} ${f.codec}`;
  tell('Файл', `${(file.type || 'без типу').replace('video/', '')} ${mb(file.size)} · ${clock(f.sec)} · ${f.w}×${f.h} · ${f.fps} к/с · ${f.codec} · ${f.bits} біт${f.hdr ? ' HDR' : ''} · колір ${f.trc} · поворот ${f.turn} · кадри через ${f.depth} · ${one(f.rate / 1e6)} Мбіт/с · звук ${f.sound || 'немає'}`);
  const look = (r, o) => lv.compare(file, r.blob, { ...LOOK, ...o }).catch(e => ({ bad: e.code })); let trouble = null, i = 0;
  for (const how of Object.keys(TRY)) {
    const name = 'проба ' + HOW[how]; if (last && last.stage === name) { tell('Проба ' + HOW[how], 'пропущена: минулого разу на ній сторінка закрилася'); continue; }
    show(0.01 + 0.03 * i++, 'Пробую на перших секундах…'); step(name);
    try { const r = await lv.make(file, { ...KIND, ...TRY[how], limit: 3, mute: true, stuck: 8 }); r.look = await look(r, { limit: 3 }); tries[how] = r; tell('Проба ' + HOW[how], `${one(r.sec)} с за ${one(r.ms / 1000)} с · ${one(r.blob.size * 8 / r.sec / 1e6)} Мбіт/с · ${near(r.look)} · кадрів ${r.frames} з ${r.want} · ${hue(r.col)}` + (r.stops.length ? ' · обриви: ' + r.stops.map(s => s.code).join(', ') : '')); }
    catch (e) { tell('Проба ' + HOW[how], 'не вийшло: ' + fell(e)); if (how !== 'hevc') trouble = e; }
  }
  // напряму кольори не перераховуються, тож цей спосіб кращий, якщо працює правильно й не набагато повільніший. HDR — лише через полотно
  const d = tries.direct, c = tries.canvas, fine = r => r && !r.look.bad && r.look.diff < 6, order = fine(d) && !f.hdr && f.bits === 8 && (!fine(c) || d.ms < c.ms * 1.5) ? ['direct', 'canvas'] : ['canvas', 'direct'];
  if (last && last.stage === 'копія ' + HOW[order[0]]) order.reverse();  // минулого разу на цьому способі сторінка закрилася
  // хорошу копію пишемо на диск; не вийшло з самого початку (приватний режим) — пробуємо в пам’ять
  const ways = order.filter(x => tries[x]).flatMap(x => LITE ? [[x, '']] : [[x, FILE], [x, '']]); let skip = '';
  for (const [how, disk] of ways) if (skip !== how) try {
    show(0.1, 'Рахую, скільки це триватиме…'); step('копія ' + HOW[how]); const t0 = performance.now();
    const t3 = tries[how], rate = !LITE && t3.look.psnr ? LiteVideo._test.ask(t3, t3.look, /Apple/.test(navigator.vendor)) : 0;  // скільки просити, рахуємо так само, як застосунок (2.25.0)
    const r = await lv.make(file, { ...KIND, how, disk, ...(rate ? { rate } : {}), onProgress: p => { const t = (performance.now() - t0) / 1000; show(0.1 + p * 0.86, t > 2 && p > 0.02 ? 'Лишилося приблизно ' + long(t / p * (1 - p)) : 'Рахую, скільки це триватиме…'); } });
    show(0.97, 'Порівнюю з оригіналом…'); step('порівняння'); r.look = await look(r);
    if (disk) { r.blob.disk = true; r.blob.raw = await (await (await navigator.storage.getDirectory()).getFileHandle(FILE)).getFile(); }
    tell('Копія ' + HOW[how] + (LITE ? '' : disk ? ', на диск' : ', у пам’ять'), about(r) + ` · у файлі ${r.from} · ${hue(r.col)}`);
    if (r.stops.length) tell('Обриви', r.stops.map(s => `${s.at}% ${s.code} ${s.msg}${s.away ? ' (згорнуто)' : ''}`).join('; ')); return r;
  } catch (e) { tell('Копія ' + HOW[how] + (disk ? ', на диск' : ''), `не вийшла на ${pct}%: ${fell(e)}`); trouble = e; if (pct > 10 || /full|Quota/.test(e.code)) skip = how; }
  throw trouble || new Error('жодна проба не вдалася');
}

async function go(file) {
  busy = true; hides = []; now = { size: file.size }; if (!lock || lock.released) awake(); for (const v of V) { v.pause(); v.onerror = v.onloadedmetadata = v.onseeked = null; v.removeAttribute('src'); v.load(); } urls.forEach(u => URL.revokeObjectURL(u)); urls = [];
  $('head').textContent = DOING; $('say').textContent = 'Не закривай цю сторінку й не блокуй телефон.'; $('pick').hidden = $('see').hidden = $('tech').hidden = true; $('work').hidden = false; scrollTo(0, 0);
  const told = [], tell = (a, b) => told.push([a, b]), tries = {}; let lv = null, r = null, best = null; if (last && last.stage) tell('Минулого разу', broken());
  try { lv = LiteVideo.open(); r = await work(lv, file, tell, tries); show(0.98, 'Відкриваю копію…'); step('відкриття'); best = await tryOpen(r.blob, file, tries, tell); } catch (e) { tell('Помилка', `${stage}, ${pct}%: ${fell(e)}`); }
  if (hides.length) tell('Згортали', hides.join('; ')); told.unshift(['Пристрій', device() + await room() + ' · сторінка 4']); if (lv) lv.close(); busy = false; last = null; put({ told }); if (lock) lock.release().catch(() => {}); lock = null;
  $('tech').replaceChildren(); for (const x of told) line(...x);
  $('work').hidden = true; $('pick').hidden = false; $('pickname').textContent = 'Спробувати інше відео'; document.querySelector('main').append($('pick'));
  $('head').textContent = !r ? 'Не вийшло' : best ? 'Вийшло!' : 'Копія є, але не відкрилася'; $('say').textContent = r ? `Було ${mb(file.size)}, стало ${mb(r.blob.size)}. Відео на ${clock(r.sec)} телефон обробив за ${long(r.ms / 1000)}. ${SHOT}${best ? ' Нижче можна порівняти копію з оригіналом.' : ''}` : 'Це теж відповідь. ' + SHOT;
  if (r) { urls = [URL.createObjectURL(best || r.blob), URL.createObjectURL(file)]; $('see').hidden = false; pair(); }
  scrollTo(0, 0);
}

/* Копія й оригінал лежать один на одному, видно одне з двох. Зупинилися — друге відео стає на той самий кадр заздалегідь,
   тож перемикається миттєво й різницю видно. Звук і рух — лише в того, яке показуємо: двох одразу iPhone не грає */
const V = [$('v0'), $('v1')], other = () => V[1 - cur]; let cur = 0, pull = false, swap = false;
const playing = () => !V[cur].paused && !V[cur].ended, face = () => { $('play').textContent = playing() ? '❚❚' : '▶'; $('play').setAttribute('aria-label', playing() ? 'Пауза' : 'Грати'); };
const time = () => { const v = V[cur], d = v.duration || 0; if (!pull) $('seek').value = d ? Math.round(v.currentTime / d * 1000) : 0; $('time').textContent = clock(v.currentTime) + ' / ' + clock(d); };
const follow = () => { if (!swap && !playing() && Math.abs(other().currentTime - V[cur].currentTime) > 0.001) other().currentTime = V[cur].currentTime; };
function pair() {
  cur = 0; mark(); V.forEach((v, i) => { v.onerror = () => line(i ? 'Плеєр, оригінал' : 'Плеєр, копія', 'не відкрив: ' + (v.error ? v.error.code + ' ' + v.error.message : ''));
    v.onloadedmetadata = () => { line(i ? 'Плеєр, оригінал' : 'Плеєр, копія', `${v.videoWidth}×${v.videoHeight}, ${one(v.duration)} с`); v.currentTime = 0.1; time(); };
    v.onplay = v.onpause = v.onended = () => { if (v === V[cur]) { face(); follow(); } }; v.onseeked = () => { if (v === V[cur]) follow(); }; v.ontimeupdate = () => { if (v === V[cur]) time(); }; v.src = urls[i]; });
}
const mark = () => { $('copy').setAttribute('aria-pressed', String(!cur)); $('orig').setAttribute('aria-pressed', String(!!cur)); V.forEach((v, i) => v.classList.toggle('on', i === cur)); face(); time(); };
function view(i) {
  if (i === cur) return; const a = V[cur], b = V[i]; if (!playing()) { if (Math.abs(b.currentTime - a.currentTime) > 0.001) b.currentTime = a.currentTime; cur = i; mark(); return; }
  swap = true; b.currentTime = a.currentTime; b.play().catch(() => {}).then(() => { a.pause(); cur = i; swap = false; mark(); });
}
$('copy').onclick = () => view(0); $('orig').onclick = () => view(1);
const flip = () => { if (playing()) V[cur].pause(); else V[cur].play().catch(() => {}); }; $('play').onclick = flip; $('box').onclick = flip;
$('seek').oninput = () => { pull = true; const v = V[cur]; if (playing()) v.pause(); if (v.duration) v.currentTime = $('seek').value / 1000 * v.duration; time(); }; $('seek').onchange = () => { pull = false; };
// копія важить сотні мегабайтів: на диску телефона її не лишаємо
const tidy = async () => { try { await (await navigator.storage.getDirectory()).removeEntry(FILE); } catch (e) {} };
const room = async () => { try { const x = await navigator.storage.estimate(); return ` · місця для сайту ${one(x.quota / 1e9)} ГБ`; } catch (e) { return ''; } };
addEventListener('pagehide', tidy); tidy(); $('copy').textContent = $('named').textContent = NAME;
if (LITE) { $('say').textContent = $('say').textContent.replace('хорошу копію, приблизно втричі легшу', 'легку копію'); }
$('pickname').addEventListener('click', awake); $('file').onchange = e => { const f = e.target.files[0]; if (f) go(f).finally(() => { e.target.value = ''; }); };

if (last && last.stage) { $('say').textContent = 'Минулого разу сторінка закрилася посеред роботи. ' + SHOT + ' А потім спробуй ще раз.'; line('Минулого разу', broken()); line('Пристрій', device()); }
else if (last && last.told) { line('Минула проба', ''); for (const x of last.told) line(...x); }
})();
