/* Rozdily: своя обкладинка відео (2.27.0). Людина може поставити на відео будь-яке фото замість кадру, який зробив телефон чи комп’ютер.
   Обкладинка лежить у Google Drive окремо від записів, у папці covers/: <номер відео>.<мітка часу>.view.webp (до 1280 точок) і ….thumb.webp
   (360 точок). Самих записів, днів і розділів вона не міняє: кожен екран, перш ніж показати кадр, питає, чи є в цього відео своя обкладинка (of).
   Тому вона одразу стоїть і в «Хронології», і в усіх розділах, навіть створених раніше, а старша програма на комп’ютері папки просто не помічає.

   Обкладинок одного відео кілька — діє та, у якої мітка новіша. Прибрати обкладинку — прибрати її файли: відео знову показує свій кадр.
   Спершу все стає на місце тут: зміна чекає в пам’яті телефона (jobs) і йде в Google Drive, щойно є зв’язок. Поки не дійшла, список із
   Google Drive її не перекриває. Старі файли прибираємо в кошик Google Drive, але лише ті, яких уже не показує жодне посилання на розділ.
   Програма на комп’ютері (covers.py) обкладинку, яку там прибрали, а посилання ще показує, лише перейменовує на ….gone.webp: її вже немає,
   а файл піде в кошик, щойно телефон оновить посилання.
   Підключення: VideoCovers.create(k), k дає googleDriveProvider.js. Перевірка: tests/phone/covers_test.js */
(function (root) {
'use strict';
const DIR = 'covers', KEY = 'covers', MARKS = 'cs_covers', DAY = 86400000;
const NAME = /^([A-Za-z0-9-]{8,100})\.(\d{12,15})\.(view|thumb|gone)\.webp$/, KIND = { view: 'v', thumb: 't', gone: 'g' };
const isMid = s => typeof s === 'string' && /^[A-Za-z0-9-]{8,100}$/.test(s);
const nameOf = (mid, r, z) => `${mid}.${r}.${z === 't' ? 'thumb' : 'view'}.webp`;
const STOP = /^(offline|auth|rate|full|noroot|forbidden)$/;  // далі немає сенсу: зачекаємо зв’язку, входу чи місця

function create(k) {
  // cur: номер відео → { r: мітка, v, t: номери файлів у Google Drive }. Самі мітки лежать і в localStorage: обкладинка відома ще до того, як відкрилася база
  // seen: номер відео → номери всіх файлів його обкладинок, які лежали в Google Drive, коли туди дивилися востаннє
  let cur = {}, jobs = {}, seen = {}, got = null, going = null, more = false, era = 0; const told = new Set();
  try { for (const [mid, r] of Object.entries(JSON.parse(k.lsGet(MARKS)) || {})) if (isMid(mid) && r > 0) cur[mid] = { r }; } catch (e) {}
  const keep = () => Object.keys(cur).length ? k.lsSet(MARKS, JSON.stringify(Object.fromEntries(Object.entries(cur).map(([mid, x]) => [mid, x.r])))) : k.lsDel(MARKS);
  // черга змін: { r, view, thumb } — поставити, { r, off: 1 } — прибрати. Інше вікно застосунку міняє її теж, тож правимо по одній
  const edit = (mid, r, j) => k.tx('kv', 'readwrite', s => { const q = s.get(KEY); q.onsuccess = () => { const v = Object.assign({}, q.result); if (j) v[mid] = j; else if (v[mid] && v[mid].r === r) delete v[mid]; s.put(v, KEY); }; return q; }).catch(() => {});
  const load = () => got || (got = k.kvGet(KEY).then(v => { for (const [mid, j] of Object.entries(v || {})) if (!jobs[mid]) jobs[mid] = j; }, () => {}));
  const later = mid => Math.max(k.now(), ((cur[mid] || {}).r || 0) + 1, ((jobs[mid] || {}).r || 0) + 1);  // годинник іншого пристрою міг іти вперед

  // шлях обкладинки цього відео; z = 't' — маленька. '' — своєї обкладинки немає
  const of = (mid, z) => { const c = cur[mid]; return c ? `${DIR}/${nameOf(mid, c.r, z)}` : ''; };
  // обкладинка, яка ще не дійшла до Google Drive, лежить тут
  async function mine(path) {
    const m = NAME.exec(path.slice(DIR.length + 1)); if (!m) return null; await load();
    const j = jobs[m[1]]; return j && j.view && String(j.r) === m[2] ? (m[3] === 'view' ? j.view : j.thumb) : null;
  }
  async function put(mid, blob) {
    if (!isMid(mid)) throw new k.CloudError('error');
    let c = null; try { c = await k.copies(blob); } catch (e) {} if (!c) throw new k.CloudError('error', 'Це фото тут не відкривається. Вибери інше.');
    await load(); const j = { r: later(mid), view: c.view, thumb: c.thumb };
    jobs[mid] = j; cur[mid] = { r: j.r }; keep(); await edit(mid, j.r, j); k.changed([mid]); run();
  }
  async function drop(mid) {
    await load(); if (!cur[mid]) return;
    const j = { r: later(mid), off: 1 }; jobs[mid] = j; delete cur[mid]; keep(); await edit(mid, j.r, j); k.changed([mid]); run();
  }

  const read = files => files.map(f => ({ f, m: NAME.exec(f.name) })).filter(x => x.m).map(x => ({ id: x.f.id, mid: x.m[1], r: Number(x.m[2]), z: KIND[x.m[3]] }));
  const look = async () => { const l = read(await k.files()); seen = {}; for (const x of l) (seen[x.mid] = seen[x.mid] || []).push(x.id); return l; };
  // які файли має і яких не має показувати посилання на розділ із цим відео
  const filesOf = mid => { const now = (cur[mid] || {}).v || ''; return { now, old: (seen[mid] || []).filter(id => id !== now) }; };
  // у кошик Google Drive — крім тих, які ще показує чиєсь посилання. Повертає, чи прибрали всі
  async function wipe(list) {
    if (!list.length) return true; const used = await k.used(); let all = true;
    for (const x of list) if (used.has(x.id)) all = false; else { await k.bin(x.id); if (seen[x.mid]) seen[x.mid] = seen[x.mid].filter(id => id !== x.id); }
    return all;
  }
  // відправити все, що чекає. list — щойно прочитаний список папки, якщо він є
  function run(list) {
    if (going) { more = true; return going; }
    const my = era;
    going = (async () => {
      await load();
      do {
        more = false;
        for (const mid of Object.keys(jobs)) {
          const j = jobs[mid]; if (my !== era || !k.signedIn()) return; if (!j) continue;
          try {
            if (j.off) {
              list = list || await look(); const left = list.filter(x => x.mid === mid && x.r <= j.r);
              if (!await wipe(left)) { if (!told.has(mid + j.r)) { told.add(mid + j.r); k.sent(mid); } continue; }  // спершу обкладинку має відпустити посилання: його зараз оновлять
              if (my !== era) return; if (jobs[mid] === j) delete jobs[mid]; await edit(mid, j.r, null); list = list.filter(x => !left.includes(x)); k.sent(mid);
            } else {
              const ids = {}; for (const z of ['t', 'v']) ids[z] = await k.send(nameOf(mid, j.r, z), z === 't' ? j.thumb : j.view);  // велика — останньою: є вона, то є й маленька
              if (my !== era) return; for (const z of ['t', 'v']) { const p = `${DIR}/${nameOf(mid, j.r, z)}`; if (ids[z]) k.learn(p, ids[z]); await k.keepBlob(p, z === 't' ? j.thumb : j.view).catch(() => {}); }
              if (jobs[mid] === j) { delete jobs[mid]; cur[mid] = Object.assign({ r: j.r }, ids); } await edit(mid, j.r, null); list = null; k.sent(mid);
            }
          } catch (e) { if (STOP.test(e.code)) return; }  // інша біда з одним файлом решті не заважає
        }
      } while (more);
    })().catch(() => {}).finally(() => { going = null; });
    return going;
  }

  // що лежить у Google Drive: обкладинку могли поставити чи прибрати на іншому пристрої
  async function refresh() {
    const my = era; await load(); const list = await look(); if (my !== era) return; const next = {};
    for (const x of list) if (x.z === 'v' && !(next[x.mid] && next[x.mid].r > x.r)) next[x.mid] = { r: x.r, v: x.id };
    for (const x of list) { const c = next[x.mid]; if (c && c.r === x.r && x.z !== 'g') { if (x.z === 't') c.t = x.id; k.learn(`${DIR}/${nameOf(x.mid, x.r, x.z)}`, x.id); } }
    for (const [mid, j] of Object.entries(jobs)) {  // своє, що ще не дійшло, головніше — якщо інший пристрій не змінив цю обкладинку пізніше
      if (next[mid] && next[mid].r > j.r) { delete jobs[mid]; edit(mid, j.r, null); } else if (j.off) delete next[mid]; else if (!next[mid] || next[mid].r < j.r) next[mid] = { r: j.r };
    }
    const moved = [...new Set([...Object.keys(cur), ...Object.keys(next)])].filter(mid => (cur[mid] || {}).r !== (next[mid] || {}).r);
    cur = next; if (moved.length) { keep(); k.changed(moved); for (const mid of moved) if (!jobs[mid]) k.sent(mid); }  // змінили деінде: посилання з цього телефона теж час оновити
    if (Object.keys(jobs).length) await run(list);
    // попередні обкладинки й недовантажені за добу файли
    const old = list.filter(x => x.z === 'g' ? !jobs[x.mid] : !jobs[x.mid] && cur[x.mid] !== undefined ? x.r < cur[x.mid].r || (x.r > cur[x.mid].r && k.now() - x.r > DAY) : !jobs[x.mid] && k.now() - x.r > DAY);
    if (old.length && my === era) await wipe(old);
  }
  // вийшли з Google. Записи, які ще не надіслано, чекають наступного входу — разом із ними чекають і їхні обкладинки (spare дає їх до очищення бази)
  const spare = async ids => { await load(); return Object.fromEntries(Object.entries(jobs).filter(([mid, j]) => j.view && ids.has(mid))); };
  async function clear(left) { era++; jobs = Object.assign({}, left); cur = Object.fromEntries(Object.entries(jobs).map(([mid, j]) => [mid, { r: j.r }])); seen = {}; got = Promise.resolve(); told.clear(); keep(); if (Object.keys(jobs).length) await k.tx('kv', 'readwrite', s => s.put(Object.assign({}, jobs), KEY)).catch(() => {}); }
  return { of, filesOf, mine, put, drop, run: () => load().then(() => Object.keys(jobs).length ? run() : null), refresh, spare, clear };
}
const api = { create, NAME };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.VideoCovers = api;
})(typeof window !== 'undefined' ? window : globalThis);
