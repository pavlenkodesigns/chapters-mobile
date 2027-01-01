/* Rozdily: архів у Google Drive людини збирає сам застосунок (2.18.0).
   Новий запис телефон або браузер кладе в inbox/ (сам запис) і в transit/ (його файли). Розкладати записи по днях раніше вміла лише програма
   на комп’ютері (cloudsync.py). Тут те саме робить застосунок, якщо програми немає: переносить оригінали в media/, дописує день (days/),
   календар і пошук у тому самому вигляді, що й програма, і тоді прибирає запис з inbox/ у кошик Google Drive.

   Як не загубити жодного запису:
   1. Працюємо лише там, де програми на ПК немає. Є manifest.json — нічого не чіпаємо. Архів, який збираємо ми, позначає файл keeper.json;
      є дні чи календар, а keeper.json немає — архів не наш, теж не чіпаємо.
   2. Запис іде з inbox/ лише тоді, коли він уже лежить у своєму дні. Обірвалося будь-де — наступного разу робимо те саме ще раз, і виходить
      той самий результат (applyDay). Поки запис в inbox/, застосунок показує його звідти, тож на екрані він є завжди.
   3. Дні, календар і пошук записуємо «з умовою»: якщо файл тим часом змінив інший пристрій, Google відмовляє (412), і ми читаємо його знову.
      Так уміє лише Drive API v2 (If-Match), у v3 цього немає. Перестане працювати v2 — записи просто лишаться в inbox/, як було досі.
   4. Прочитаний вміст звіряємо з контрольною сумою, яку Google дає разом із міткою версії: старий чи обірваний вміст не візьмемо за нинішній.
   5. Щоб два пристрої не робили те саме одночасно, чия зараз черга, записано в описі keeper.json. Черга діє дві хвилини.
   6. Видалене йде в кошик Google Drive, де лежить 30 днів, а не зникає одразу.
   Підключення: ArchiveKeeper.create(k), k дає googleDriveProvider.js (див. там). Перевірка: tests/phone/keeper_test.js */
(function (root) {
'use strict';
const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3/files';
const API2 = 'https://www.googleapis.com/drive/v2', UP2 = 'https://www.googleapis.com/upload/drive/v2';
const FOLDER = 'application/vnd.google-apps.folder', JSON_T = 'application/json';
const VERSION = 1;          // вигляд архіву; новіший за цей не чіпаємо: його збирає новіша версія застосунку
const LEASE = 120000;       // стільки діє черга
const LATER = 15000;        // чергу зайняв інший пристрій: зазираємо знову десь за стільки (він міг і скінчити раніше)
const PART = 24;            // скільки записів і файлів розкладаємо за один раз; після кожного разу дні вже в порядку
const MINUTE = 60000, DAY = 86400000;
const LOST = 3 * DAY;       // стільки чекаємо на файл, якого немає в transit/, а далі зберігаємо запис без нього
const AGED = 45 * DAY;      // правка запису, якого ніде немає: стільки чекаємо, чи він з’явиться
const PULL_MAX = 60e6;      // комп’ютер бере з Google Drive оригінал фото до цього розміру, щоб зробити чітку копію
const SEARCH_MAX = 4e6;     // пошук за рік не більший за це (Google приймає одним запитом до 5 МБ)
const KINDS = ['note', 'post', 'image', 'video', 'audio', 'file'], FILES = KINDS.slice(2);

/* ---------- дрібне ---------- */
const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const isId = s => typeof s === 'string' && /^[A-Za-z0-9-]{8,80}$/.test(s);
const isAt = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/.test(s) && Number.isFinite(Date.parse(s));
const isPath = s => typeof s === 'string' && /^media\/\d{4}\/\d{2}\/\d{2}\/[^/\\]{1,200}$/.test(s);
const isFile = s => typeof s === 'string' && /^[\w-]{3,120}$/.test(s);  // номер файлу в Google Drive
const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const num = v => typeof v === 'number' && v > 0 && v < 1e6 ? v : 0;
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const iso = t => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
const qs = p => new URLSearchParams(p).toString();
const dayPath = d => `days/${d.slice(0, 4)}/${d}.json`;
const place = d => ['media', d.slice(0, 4), d.slice(5, 7), d.slice(8, 10)];  // папка файлів цього дня
const live = doc => ((doc && doc.entries) || []).filter(e => !e.deleted);
const inDoc = (doc, id) => ((doc && doc.entries) || []).find(e => e.id === id);
// кілька справ одночасно; одна не вдалася — нових не починаємо, але дочікуємося тих, що вже йдуть
async function pool(items, n, fn) {
  let i = 0, bad = null;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (!bad && i < items.length) { const k = i++; try { await fn(items[k], k); } catch (e) { bad = bad || { e }; } } }));
  if (bad) throw bad.e;
}

/* ---------- запис ---------- */
// дія з inbox/ потрібного вигляду; усе інше не чіпаємо: файл лишається, де лежить
function okOp(p, opid) {
  if (!p || typeof p !== 'object' || p.opid !== opid || !['add', 'edit', 'delete', 'move'].includes(p.op) || !isId(p.id) || !isDay(p.date) || !isAt(p.updated_at)) return null;
  if (p.op === 'move' && !isDay(p.to)) return null;
  if (p.op === 'add' && (!KINDS.includes(p.kind) || (FILES.includes(p.kind) && !(Array.isArray(p.media) && p.media.length)))) return null;
  return p;
}
const linksOf = l => (Array.isArray(l) ? l : []).filter(x => x && /^https?:\/\//.test(x.url)).slice(0, 30).map(x => ({ url: str(x.url, 2000), title: str(x.title, 200) }));
// запис у дні: ті самі поля, що пише програма на ПК (scan і _fill у cloudsync.py)
function entryOf(p, media, up) {
  const time = /^\d{2}:\d{2}:\d{2}$/.test(p.time) ? p.time : '00:00:00';
  const e = { id: p.id, date: p.date, time, created_at: `${p.date}T${time}`, kind: p.kind, private: !!p.private, deleted: false, device: str(p.device, 60), updated_at: up, media,
    hasOriginalOnDesktop: false, cloudPreviewOnly: media.some(m => !m.full) };
  if (!FILES.includes(p.kind)) e.text = str(p.text, 20000);
  if (p.kind === 'post') e.links = linksOf(p.links);
  if (FILES.includes(p.kind)) { const c = str(p.caption, 20000).trim(); if (c) e.caption = c; if (p.style === 'note') e.style = 'note'; }
  return e;
}
// слід видаленого запису. moved — запис не видалено, а перенесено на інший день: туди йдуть правки, які ще називають старий день
const tombOf = (e, date, up, device, moved) => Object.assign({ id: e.id, date, kind: e.kind, deleted: true, created_at: e.created_at || `${date}T00:00:00`, updated_at: up, device: str(device, 60) }, moved ? { moved } : {});
function edited(e, p, up) {
  const n = Object.assign({}, e, { updated_at: up, device: str(p.device, 60) || e.device });
  if (FILES.includes(e.kind)) {
    const c = typeof p.caption === 'string' ? p.caption : typeof p.text === 'string' ? p.text : null;
    if (c != null) { if (c.trim()) n.caption = str(c.trim(), 20000); else delete n.caption; }
  } else if (typeof p.text === 'string') n.text = str(p.text.trim(), 20000);
  if ('private' in p) n.private = !!p.private;
  return n;
}
// день у звичному порядку: записи за часом, під ними сліди видалених
const dayOf = (date, list, was) => Object.assign({}, was, { v: 1, date,
  entries: list.filter(e => !e.deleted).sort((a, b) => cmp(a.time, b.time) || cmp(a.id, b.id)).concat(list.filter(e => e.deleted)) });
/* Застосувати дії до дня. items: [{ p: дія, up: її час, entry: готовий запис для «додати» }] за часом.
   Повертає { doc, left }: doc — новий день або null, якщо міняти нічого; left — дії, які сюди не лягли: opid → день, куди запис перенесли,
   або '' — запису тут ще немає. Ті самі дії вдруге нічого не міняють, тож обірвану роботу можна спокійно починати знову */
function applyDay(doc, date, items) {
  const by = new Map(((doc && doc.entries) || []).map(e => [e.id, e])), left = new Map(); let changed = false;
  const put = e => { by.set(e.id, e); changed = true; };
  for (const { p, up, entry } of items) {
    const e = by.get(p.id);
    if (p.op === 'add') { if (!e && entry) put(entry); continue; }  // запис уже є або його вже видалили
    if (e && e.deleted && e.moved) { left.set(p.opid, e.moved); continue; }
    if (p.op === 'delete') { if (!e || !e.deleted) put(tombOf(e || p, date, up, p.device)); continue; }
    if (!e) { left.set(p.opid, ''); continue; }
    if (e.deleted || up < e.updated_at) continue;  // видаленому правка не потрібна; стару правку вже перекрила новіша
    const n = edited(e, p, up); if (JSON.stringify(n) !== JSON.stringify(e)) put(n);
  }
  return { doc: changed ? dayOf(date, [...by.values()], doc) : null, left };
}
// перенесення: спершу запис з’являється на новому дні (arrive), і лише тоді зникає зі старого (leave)
function arrive(doc, date, e) {
  const list = (doc && doc.entries) || [], was = inDoc(doc, e.id);
  if (was && !was.deleted && was.updated_at >= e.updated_at && (was.mv || '') >= e.mv) return null;
  return dayOf(date, list.filter(x => x.id !== e.id).concat(e), doc);
}
function leave(doc, date, id, to, up) {
  const was = inDoc(doc, id); if (!was || was.deleted) return null;
  return dayOf(date, doc.entries.map(x => x.id === id ? tombOf(x, date, up, x.device, to) : x), doc);
}
// два файли того самого дня (таке можливо, якщо два пристрої створили його в ту саму мить): нічого не губимо, з двох однакових записів беремо новіший
function joinDays(docs, date) {
  const by = new Map();
  for (const d of docs) for (const e of (d && d.entries) || []) {
    const was = by.get(e.id);
    if (!was || (was.deleted && was.moved && !e.deleted) || (!was.deleted && e.deleted && !e.moved) || (!!was.deleted === !!e.deleted && e.updated_at > was.updated_at)) by.set(e.id, e);
  }
  return dayOf(date, [...by.values()], docs[0]);
}
const wordsOf = e => [e.text, e.caption].concat((e.media || []).map(m => m.title), (e.links || []).map(l => l.title)).filter(Boolean).join(' ');
const itemsOf = doc => live(doc).map(e => ({ id: e.id, d: e.date, t: wordsOf(e).slice(0, 2000) })).filter(x => x.t.trim());

/* ---------- сама робота ---------- */
/* k — що дає googleDriveProvider.js:
   gfetch, send, upload, dirId, rootId, dropDirs — запити до Google Drive; doc, keepDoc, keepBlob, kvGet, kvSet — пам’ять телефона;
   ops, light — черга цього телефона й список дій з інших пристроїв; dirty(дія) — з її файлів ще прибираємо службові дані;
   settle(opid[]) — ці дії вже розкладено; copies(фото) — чітка й маленька копії; blobOf(файл із черги); strong() — цей пристрій може брати
   з Drive оригінали фото (комп’ютер); inChapters(id) — фото стоїть у якомусь розділі; elsewhere — шукати чужий архів у всьому Drive;
   gen, signedIn, me, progress, changed, pcCame — стан застосунку */
function create(k) {
  const err = (code, msg) => new k.CloudError(code, msg || code);
  /* Телефон могли заблокувати посеред роботи, і на якийсь запит відповіді вже не буде. Не чекаємо її вічно: перериваємо прохід, а наступний
     почне з того самого місця */
  const WAIT = 2 * (k.wait || 75000), within = (p, n) => new Promise((res, rej) => {
    const t = setTimeout(() => rej(err('offline')), WAIT * (n || 1)); if (t.unref) t.unref();
    Promise.resolve(p).then(x => { clearTimeout(t); res(x); }, e => { clearTimeout(t); rej(e); });
  });
  // коротко, що сталося: код і те, що назвав Google. Людина бачить це в «Налаштуваннях», коли щось не вийшло (app.js, tidyLine)
  const short = e => String((e && (e.code === 'error' ? e.message : e.code ? [e.code, e.reason].filter(Boolean).join(' ') : e.message)) || e).slice(0, 80);
  const app = k; k = Object.assign({}, app);
  for (const n of ['gfetch', 'send', 'upload', 'dirId', 'rootId', 'inChapters', 'settle', 'copies']) k[n] = (...a) => within(app[n](...a), 2);
  // з такою помилкою далі не йдемо: її дасть і кожен наступний запит. З іншими пропускаємо лише один запис
  const fatal = e => ['offline', 'auth', 'rate', 'full', 'noroot', 'forbidden', 'gone', 'lost', 'newer'].includes(e && e.code);
  let gen = null, skew = 0, me = '';
  const clock = () => k.now() + skew;  // час Google: годинники пристроїв можуть розходитися на хвилини
  const alive = () => { if (gen !== k.gen() || !k.signedIn()) throw err('gone'); };  // людина вийшла з Google: далі ні запиту
  async function rq(url, init) {
    alive(); const r = await k.gfetch(url, init);
    const d = Date.parse((r.headers && r.headers.get('date')) || ''); if (d && Math.abs(d - k.now() - skew) > 2000) skew = d - k.now();
    return r;
  }
  const got = (kind, url, init) => within(rq(url, init).then(r => r[kind]()), kind === 'blob' ? 4 : 1), json = (url, init) => got('json', url, init);
  const patch = (body, more) => ({ method: 'PATCH', headers: Object.assign({ 'Content-Type': JSON_T }, more), body: JSON.stringify(body) });
  const hex = async buf => Array.from(new Uint8Array(await k.crypto.subtle.digest('SHA-256', buf)), b => b.toString(16).padStart(2, '0')).join('');

  /* --- черга: хто зараз розкладає --- */
  const lock = { id: '', etag: '', until: 0 };
  async function sign(h, u) {
    const r = await json(`${API2}/files/${lock.id}?fields=etag`, patch({ description: JSON.stringify({ v: VERSION, h, u }) }, { 'If-Match': lock.etag }));
    lock.etag = r.etag; lock.until = u;
  }
  async function take(id) {  // 0 — черга наша; інакше за скільки мілісекунд спробувати ще
    const m = await json(`${API2}/files/${id}?fields=etag,description,labels(trashed)`), now = clock(); if (m.labels && m.labels.trashed) throw err('notfound');
    let d = {}; try { d = JSON.parse(m.description) || {}; } catch (e) {}
    if (d.v > VERSION) throw err('newer');
    if (d.h && d.h !== me && d.u > now && d.u < now + 5 * LEASE) return d.u - now;
    lock.id = id; lock.etag = m.etag; lock.until = 0;
    try { await sign(me, now + LEASE); return 0; } catch (e) { if (e.code === 'changed') return LEASE / 4; throw e; }
  }
  let holding = null;
  async function hold() {  // перед кожним записом у Drive: черга ще наша, і до кінця її часу не близько
    alive(); if (lock.until - clock() > LEASE / 2) return;
    holding = holding || sign(me, clock() + LEASE).catch(e => { throw e.code === 'changed' ? err('lost') : e; }).finally(() => { holding = null; });
    await holding; alive();
  }

  /* --- файли й папки. Кожну папку за прохід переглядаємо раз; назва → файли з нею, найстарший перший --- */
  let seen = new Map();
  async function files(q) {
    let out = [], tok;
    do {
      const j = await json(`${API}/files?` + qs(Object.assign({ q: q + ' and trashed=false', fields: 'nextPageToken,files(id,name,size,mimeType,parents,createdTime,sha256Checksum)', orderBy: 'createdTime', pageSize: 1000 }, tok ? { pageToken: tok } : {})));
      out = out.concat(j.files || []); tok = j.nextPageToken;
    } while (tok);
    return out;
  }
  const byName = list => { const m = new Map(); for (const f of list) { if (!m.has(f.name)) m.set(f.name, []); m.get(f.name).push(f); } return m; };
  function folder(parts, again) {
    const key = parts.join('/'); if (!again && seen.has(key)) return seen.get(key);
    const p = (async () => { alive(); const id = await k.dirId(parts, false); return byName(id ? await files(`'${id}' in parents`) : []); })();
    seen.set(key, p); p.catch(() => { if (seen.get(key) === p) seen.delete(key); }); return p;
  }
  const oldest = async (parts, name) => ((await folder(parts)).get(name) || [])[0] || null;
  const noted = (parts, f) => { const p = seen.get(parts.join('/')); if (p) p.then(m => m.set(f.name, [f]), () => {}); };
  // у кошик Google Drive: там файл лежить 30 днів. Його вже немає — то й добре
  async function toss(id) { try { await rq(`${API}/files/${id}?fields=id`, patch({ trashed: true })); } catch (e) { if (e.code !== 'notfound') throw e; } }
  async function bin(id) { await hold(); await toss(id); }
  // завжди новий файл, без пошуку «чи є вже такий»: чужого так не перезапишемо
  async function make(parts, name, data) {
    await hold(); const dir = await k.dirId(parts, true);
    return (await within((await k.send(async () => ({ method: 'POST', url: UP, meta: { name, parents: [dir] } }), new Blob([data], { type: JSON_T }), JSON_T)).json())).id;
  }

  /* --- день, календар, пошук: прочитати разом із міткою версії, змінити, записати з умовою --- */
  let known = new Map();  // номер файлу → { etag, data }, прочитане за цей прохід. Змінив його хтось інший — запис «з умовою» не пройде, і читаємо знову
  function read(path, id, again) {  // data: null — файл не читається
    if (!again && known.has(id)) return known.get(id);
    const p = fetched(path, id); known.set(id, p); p.catch(() => { if (known.get(id) === p) known.delete(id); }); return p;
  }
  async function fetched(path, id) {
    for (let n = 0; n < 4; n++) {
      const m = await json(`${API2}/files/${id}?fields=etag,sha256Checksum,labels(trashed)`); if (m.labels && m.labels.trashed) throw err('notfound');
      const c = path ? await k.doc(path) : null;
      if (c && c.data && c.sha && c.sha === m.sha256Checksum && c.fileId === id) return { etag: m.etag, data: c.data };  // у телефоні вже лежить саме це
      const buf = await got('arrayBuffer', `${API}/files/${id}?alt=media`);
      if (m.sha256Checksum && await hex(buf) !== m.sha256Checksum) { await k.sleep(300 * 2 ** n); continue; }  // вміст тим часом змінився або прийшов не весь
      let data = null; try { data = JSON.parse(new TextDecoder().decode(buf)); } catch (e) {}
      return { etag: m.etag, data: data && typeof data === 'object' ? data : null };
    }
    throw err('rate');
  }
  const spoiled = path => err('broken', 'Файл архіву не читається: ' + path);
  /* change(нинішній вміст або null) → новий вміст або null, якщо міняти нічого. date — це день (його вміст ні з чого не відновити, тож
     зіпсований не чіпаємо); без date — календар чи пошук: їх change(null) складає заново з днів. Повертає те, що тепер лежить у Drive */
  async function update(path, change, date) {
    const parts = path.split('/'), name = parts.pop();
    for (let n = 0; n < 6; n++) {
      const list = (await folder(parts, n > 0)).get(name) || [], f = list[0], more = list.slice(1);
      let cur = null, was = null;
      if (f) {
        const all = [];
        try { for (const x of list) all.push(await read(x === f ? path : '', x.id, n > 0)); } catch (e) { if (e.code === 'notfound') continue; throw e; }
        if (date && all.some(x => !x.data)) throw spoiled(path);
        cur = all[0]; was = !more.length ? cur.data : date ? joinDays(all.map(x => x.data), date) : null;
      }
      const next = await change(was) || (more.length ? was : null); if (!next) return was;
      if (date && was && was.entries.some(e => !inDoc(next, e.id))) throw err('broken', 'Запис зник би з дня: ' + path);
      const body = new TextEncoder().encode(JSON.stringify(next)), sha = await hex(body); let id = f && f.id;
      if (!f) {
        id = await make(parts, name, body);
        const now = (await folder(parts, true)).get(name) || []; if (!now.length) await k.dropDirs();  // папку викинули в кошик, і файл ліг туди ж
        // такий самий файл устиг створити інший пристрій. Його старший — свій прибираємо і дописуємо в той; наш старший — зводимо їх в один
        if (now.length && now[0].id !== id) await toss(id); if (now.length !== 1 || now[0].id !== id) continue;
      } else {
        await hold();
        try {
          const r = await json(`${UP2}/files/${id}?uploadType=media&fields=etag,sha256Checksum`, { method: 'PUT', headers: { 'Content-Type': JSON_T, 'If-Match': cur.etag }, body });
          if (r.sha256Checksum && r.sha256Checksum !== sha) { known.delete(id); throw err('rate'); } if (r.etag) known.set(id, Promise.resolve({ etag: r.etag, data: next })); else known.delete(id);
        } catch (e) { known.delete(id); if (e.code === 'changed' || e.code === 'notfound') continue; throw e; }
        for (const x of more) await bin(x.id);
      }
      await k.keepDoc(path, { data: next, fileId: id, sha }); return next;
    }
    throw err('rate');
  }
  async function peek(date) {
    const p = dayPath(date), f = await oldest(['days', date.slice(0, 4)], date + '.json'); if (!f) return null;
    let r; try { r = await read(p, f.id); } catch (e) { if (e.code === 'notfound') return null; throw e; }
    if (!r.data) throw spoiled(p); return r.data;
  }
  // де запис лежить зараз: від дня, який називає дія, ідемо слідом перенесень. e: null — запис видалено; null — про нього нічого не відомо
  async function locate(id, date) {
    for (let n = 0, d = date; n < 12; n++) {
      const e = inDoc(await peek(d), id); if (!e) return null;
      if (!e.deleted) return { date: d, e }; if (!e.moved) return { date: d, e: null }; d = e.moved;
    }
    return null;
  }
  // усі дні архіву (year — лише цього року), щоб скласти календар чи пошук заново. fresh — дні, вміст яких уже знаємо
  async function everyDay(year, fresh) {
    const out = new Map();
    for (const [y, l] of await folder(['days'], true)) {
      if (!/^\d{4}$/.test(y) || (year && y !== year) || !l.some(f => f.mimeType === FOLDER)) continue;
      await pool([...await folder(['days', y])].filter(([n]) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n) && !fresh.has(n.slice(0, 10))), 4, async ([n, [f]]) => {
        const d = n.slice(0, 10); try { out.set(d, (await read(dayPath(d), f.id)).data); } catch (e) { if (fatal(e)) throw e; }
      });
    }
    for (const [d, doc] of fresh) if (!year || d.startsWith(year)) out.set(d, doc);
    return new Map([...out].sort((a, b) => cmp(a[0], b[0])));
  }
  // календар і пошук за тими днями, які щойно змінилися. days: день → його вміст
  async function totals(days) {
    const jobs = [update('calendar.json', async c => {
      const n = c ? Object.assign({}, c) : {};
      for (const [d, doc] of c ? days : await everyDay('', days)) if (live(doc).length) n[d] = live(doc).length; else delete n[d];
      const s = Object.fromEntries(Object.keys(n).sort().map(d => [d, n[d]])); return c && JSON.stringify(s) === JSON.stringify(c) ? null : s;
    })];
    for (const y of new Set([...days.keys()].map(d => d.slice(0, 4)))) jobs.push(update(`search/${y}.json`, async s => {
      const ok = s && Array.isArray(s.items); let items = ok ? s.items.filter(x => !days.has(x.d)) : [];
      for (const [d, doc] of ok ? days : await everyDay(y, days)) if (d.startsWith(y)) items.push(...itemsOf(doc));
      items.sort((a, b) => cmp(a.d, b.d));
      for (const most of [800, 300, 100]) if (JSON.stringify(items).length > SEARCH_MAX) items = items.map(x => Object.assign({}, x, { t: x.t.slice(0, most) }));
      return ok && JSON.stringify(items) === JSON.stringify(s.items) ? null : { v: 1, year: y, items };
    }));
    for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') throw r.reason;
  }

  /* --- файли запису --- */
  let box = null, raw = new Map();  // що зараз лежить в inbox/ і transit/; дії, які за цей прохід уже прочитали
  const kindOf = (p, m) => p.kind !== 'post' ? p.kind : FILES.includes(m.kind) ? m.kind : k.classify(str(m.name, 300));
  const fullName = (id, m) => id + '.full' + (k.extOf(str(m.name, 300)) || '.bin');
  const inTransit = m => typeof m.transit === 'string' ? box.transit.get(m.transit.slice(8)) || null : null;
  const mediaIn = p => (p.media || []).slice(0, 100).filter(m => m && typeof m === 'object').map(m => [isId(m.id) ? m.id : FILES.includes(p.kind) ? p.id : '', m]).filter(x => x[0]);
  const age = o => clock() - (o.at || Date.parse(o.p.updated_at) || 0);
  function fromDataUrl(u) {
    const s = root.atob(u.slice(u.indexOf(',') + 1)), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return new Blob([b], { type: (/^data:([^;,]+)/.exec(u) || [])[1] || 'image/jpeg' });
  }
  // оригінал переїжджає з transit/ на своє місце: це той самий файл, тож його номер і доступ за посиланням лишаються
  async function original(o, id, m, r) {
    const parts = place(o.p.date), name = fullName(id, m); let f = inTransit(m);
    if (f) {
      const other = !!m.sha && !!f.sha256Checksum && f.sha256Checksum !== m.sha; if (other && age(o) < LOST) throw err('odd', 'Файл у transit/ не такий, як у записі.');
      await hold(); const dir = await k.dirId(parts, true);
      await rq(`${API}/files/${f.id}?` + qs({ addParents: dir, removeParents: box.dir, fields: 'id' }), patch({ name }));
      box.transit.delete(m.transit.slice(8)); noted(parts, Object.assign({}, f, { name })); if (other) { r.sha = f.sha256Checksum; r.size = +f.size || r.size; }
    } else f = await oldest(parts, name);  // переїхав ще минулого разу
    if (f) { r.full = parts.concat(name).join('/'); r.ids.f = f.id; } else if (m.transit && age(o) < LOST) throw err('odd', 'Файлу запису ще немає.');
    return f;
  }
  // з чого зробити копії: файл у цьому телефоні; на комп’ютері — оригінал із Drive; а як немає — маленька копія із самого запису (lq: 1)
  function* sources(o, m, kind, f) {
    const own = o.x && (o.x.files || []).find(z => z.mid === m.id);
    if (own && own.cover) yield { get: () => own.cover };
    if (own && own.blob && kind === 'image') yield { get: () => k.blobOf(own) };
    if (f && kind === 'image' && k.strong() && (+f.size || 0) <= PULL_MAX) yield { get: () => got('blob', `${API}/files/${f.id}?alt=media`) };
    if (k.okPoster(m.poster)) yield { get: () => fromDataUrl(m.poster), lq: 1 };
  }
  async function putCopies(parts, list, ids) {  // копії — у Drive і в пам’ять телефона; ids — сюди їхні номери
    await pool(list, 2, async ([z, name, blob]) => { const n = (await within((await k.upload(parts, name, blob, blob.type || 'image/jpeg')).json())).id; if (isFile(n)) ids[z] = n; await k.keepBlob(parts.concat(name).join('/'), blob); });
  }
  async function copies(o, id, m, r, f) {  // чітка копія для екрана й маленька для календаря. lq: 1 — чіткої поки немає, зробимо, коли оригінал буде в руках
    const parts = place(o.p.date), base = parts.join('/') + '/';
    if (isPath(m.view)) {  // їх уже зробив і поклав у Drive той пристрій, який надсилав
      r.view = m.view; if (isPath(m.thumb)) r.thumb = m.thumb; for (const z of ['v', 't']) if (m.ids && isFile(m.ids[z])) r.ids[z] = m.ids[z];
      if (num(m.w) && num(m.h)) { r.w = m.w; r.h = m.h; } return;
    }
    for (const s of sources(o, m, r.kind, f)) {
      let c = null; try { const b = await s.get(); c = b && await k.copies(b); } catch (e) { if (fatal(e)) throw e; }  // цей файл прочитати не вийшло: беремо наступний
      if (!c) continue;
      await hold(); await putCopies(parts, [['v', id + '.view.webp', c.view], ['t', id + '.thumb.webp', c.thumb]], r.ids);
      r.view = base + id + '.view.webp'; r.thumb = base + id + '.thumb.webp'; if (num(c.w) && num(c.h)) { r.w = c.w; r.h = c.h; } if (s.lq) r.lq = 1; return;
    }
    if (r.kind === 'image') r.lq = 1;
  }
  const blank = (o, id, m) => ({ id, name: str(m.name, 300), kind: kindOf(o.p, m), size: Math.max(0, +m.size || 0), sha: str(m.sha, 64), thumb: null, view: null, full: null, ids: {} });
  // у чого є картинка: фото, відео й документ PDF (обкладинка — його перша сторінка, 2.23.0)
  const pictured = r => r.kind === 'image' || r.kind === 'video' || (r.kind === 'file' && /\.pdf$/i.test(r.name));
  async function mediaOf(o) {
    const out = [];
    for (const [id, m] of mediaIn(o.p)) {
      const g = m.geo, r = blank(o, id, m);
      if (str(m.title, 200)) r.title = str(m.title, 200); if (num(m.duration)) r.duration = m.duration; if (num(m.pages)) r.pages = m.pages;
      if (g && Number.isFinite(g.lat) && Number.isFinite(g.lon)) r.geo = Object.assign({ lat: g.lat, lon: g.lon }, Number.isFinite(g.alt) ? { alt: g.alt } : {});
      const f = await original(o, id, m, r); if (pictured(r)) await copies(o, id, m, r, f);
      if (r.kind === 'video' && isPath(m.lite)) { r.lite = m.lite; if (m.ids && isFile(m.ids.l)) r.ids.l = m.ids.l; }  // легка копія довгого відео вже на місці: її поклав той, хто надсилав (2.19.0)
      if (!Object.keys(r.ids).length) delete r.ids; out.push(r);
    }
    if (!out.length && FILES.includes(o.p.kind)) throw err('odd', 'У записі немає файлу.');
    return out;
  }
  /* Чітка й маленька копії з оригіналу (m.full) — на свої місця. blob — оригінал, якщо він уже є. null — оригіналу немає або цей пристрій
     такого файлу не читає; обірвався зв’язок — помилка, щоб спробувати ще раз */
  async function crisp(m, blob) {
    const at = m.full.split('/'), name = at.pop(), ids = {}; let c = null;
    if (!blob) {
      const id = (m.ids && m.ids.f) || ((await oldest(at, name)) || {}).id; if (!id) return null;
      try { blob = await got('blob', `${API}/files/${id}?alt=media`); } catch (e) { if (e.code === 'notfound') return null; throw e; }
    }
    try { c = await k.copies(blob); } catch (e) { if (fatal(e)) throw e; }
    if (!c) return null;
    await hold(); await putCopies(at, [['v', m.id + '.view.webp', c.view], ['t', m.id + '.thumb.webp', c.thumb]], ids);
    return Object.assign({ view: at.concat(m.id + '.view.webp').join('/'), thumb: at.concat(m.id + '.thumb.webp').join('/'), ids }, num(c.w) && num(c.h) ? { w: c.w, h: c.h } : {});
  }
  async function binPath(path, id) {
    if (isFile(id)) return bin(id);
    const p = path.split('/'), name = p.pop(); for (const f of (await folder(p)).get(name) || []) await bin(f.id);
  }
  /* Запис видаляють: спершу в кошик ідуть його файли, а текст і відомості — окремим файлом (<id>.deleted.json), щоб протягом 30 днів запис
     можна було повернути. Тільки потім прибираємо його з дня: обірветься посередині — день ще пам’ятає, що саме прибирати.
     Файли, які стоять у якомусь розділі, лишаємо всі: їх показує і розділ, і посилання на нього, надіслане раніше */
  async function retire(e) {
    await bin(await make(['inbox'], e.id + '.deleted.json', JSON.stringify({ v: 1, deleted: iso(clock()), entry: e })));
    for (const m of e.media || []) {
      const ids = m.ids || {};
      if (await k.inChapters(m.id)) { if (m.lq && m.full && m.kind === 'image' && !(m.size > PULL_MAX)) await crisp(m); continue; }  // запису не буде, і зробити чітку копію пізніше вже не вийде
      for (const [z, path] of [['f', m.full], ['l', m.lite], ['a', m.voice], ['v', m.view], ['t', m.thumb]]) if (path) await binPath(path, ids[z]);
    }
  }
  async function dropFiles(o) {  // запис видалили раніше, ніж ми його розклали: його файли могли лишитися і в transit/, і вже на місці
    const p = o.p, parts = place(p.date);
    for (const [id, m] of mediaIn(p)) {
      if (await k.inChapters(id)) {  // стоїть у розділі: файл — на його місце в media/, де розділ його знайде, і копії поруч
        const r = blank(o, id, m); let f = null; try { f = await original(o, id, m, r); } catch (e) { if (e.code !== 'odd') throw e; }  // файлу немає — то й нічого не вдієш
        if (!pictured(r) || isPath(m.view) || (await oldest(parts, id + '.view.webp') && await oldest(parts, id + '.thumb.webp'))) continue;
        // файл у цьому телефоні або оригінал із Drive; маленька копія із запису — лише тоді, коли інакше ніяк
        const own = o.x && (o.x.files || []).some(z => z.mid === id && (z.blob || z.cover));
        if (own || !f || r.kind !== 'image' || +f.size > PULL_MAX || !(await crisp(r))) await copies(o, id, m, r, f); continue;
      }
      const f = inTransit(m), ids = m.ids || {}; if (f) { await bin(f.id); box.transit.delete(m.transit.slice(8)); }
      await binPath(parts.concat(fullName(id, m)).join('/'));
      if (isPath(m.view)) { await binPath(m.view, ids.v); if (isPath(m.thumb)) await binPath(m.thumb, ids.t); }
      if (isPath(m.lite)) await binPath(m.lite, ids.l);
    }
  }

  /* --- що чекає: дії з inbox/, зібрані за записами, найновіші дні перші --- */
  async function look() {
    alive(); const inbox = await k.dirId(['inbox'], false); if (!inbox) return null;
    const dir = await k.dirId(['transit'], false), b = { ops: new Map(), transit: new Map(), junk: [], dir };
    for (const f of await files(dir ? `('${inbox}' in parents or '${dir}' in parents)` : `'${inbox}' in parents`)) {
      if (!(f.parents || []).includes(inbox)) { b.transit.set(f.name, f); continue; }
      if (/\.deleted\.json$/.test(f.name)) { b.junk.push(f.id); continue; }  // минулого разу не встигли покласти в кошик
      if (!/^[\w-]{6,80}\.json$/.test(f.name)) continue;
      const opid = f.name.slice(0, -5), o = b.ops.get(opid); if (o) o.fids.push(f.id); else b.ops.set(opid, { opid, fids: [f.id], at: Date.parse(f.createdTime) || 0 });
    }
    return b;
  }
  async function full(o) {  // дія повністю: своя — з телефона, чужа — з Drive. null — не того вигляду
    if (o.x && !k.dirty(o.x.op)) return o.p = okOp(o.x.op, o.opid);
    if (!raw.has(o.opid)) { const t = await got('text', `${API}/files/${o.fids[0]}?alt=media`); let p = null; try { p = JSON.parse(t); } catch (e) {} raw.set(o.opid, okOp(p, o.opid)); }
    return o.p = raw.get(o.opid);
  }
  async function plan() {
    const own = new Map((await k.ops()).map(x => [x.opid, x])), light = await k.light(), tries = (await k.kvGet('kptries')) || {}, by = new Map(), out = [], now = clock();
    await pool([...box.ops.values()], 4, async o => {
      const l = light.get(o.opid); o.x = own.get(o.opid) || null; o.l = o.x ? o.x.op : l && isAt(l.updated_at) ? l : null;
      o.wait = !!o.x && !o.x.sentAt;  // цей телефон саме надсилає її або надішле ще раз
      if (!o.l && !(l && l.op === 'bad')) try { o.l = await full(o); } catch (e) { if (fatal(e)) throw e; }  // цю дію бачимо вперше
    });
    for (const o of box.ops.values()) { if (!o.l) continue; if (!by.has(o.l.id)) by.set(o.l.id, { id: o.l.id, ops: [] }); by.get(o.l.id).ops.push(o); }
    for (const g of by.values()) {
      const t = g.ops.map(o => tries[o.opid]).sort((a, b) => (b ? b.t : 0) - (a ? a.t : 0));
      // службові дані зі старого запису ще прибирає сам застосунок (cleanSent); або щойно не вийшло — тоді пробуємо пізніше, щоразу рідше
      if (g.ops.some(o => o.wait || (o.l.op === 'add' && k.dirty(o.l))) || (t.every(Boolean) && now - t[0].t < Math.min(DAY, 5 * MINUTE * 2 ** t[0].n))) continue;
      g.ops.sort((a, b) => cmp(a.l.updated_at, b.l.updated_at) || a.at - b.at || cmp(a.opid, b.opid));
      const a = g.ops.find(o => o.l.op === 'add') || g.ops[0]; g.key = a.l.date + (a.l.time || ''); g.w = 1 + (a.l.media || []).length; out.push(g);
    }
    return out.sort((a, b) => cmp(b.key, a.key));
  }

  /* --- розкласти кілька записів --- */
  // час дії з телефона, у якого годинник поспішає, не беремо «з майбутнього»: інакше пізніші правки з інших пристроїв програвали б їй
  const stamp = s => { const top = iso(clock() + MINUTE); s = s.replace(/\.\d+Z$/, 'Z'); return s > top ? top : s; };
  async function readyAdd(o) {  // файли нового запису — на місце. Запис уже є в дні (минулого разу обірвалося далі) — нічого не робимо
    const was = inDoc(await peek(o.p.date), o.p.id);
    if (!was) o.entry = entryOf(o.p, await mediaOf(o), o.up); else if (was.deleted && !was.moved) await dropFiles(o);
  }
  async function readyDelete(g, del) {  // видалення перемагає: інші дії з цим записом уже нічого не важать
    let at = null; for (const d of new Set([del.p.date].concat(g.ops.map(o => o.p.date)))) { const x = await locate(g.id, d); at = x && (x.e || !at) ? x : at; if (at && at.e) break; }
    if (at && at.e) await retire(at.e); for (const o of g.ops) if (o.p.op === 'add') await dropFiles(o);
    return [{ o: del, date: at ? at.date : del.p.date }];
  }
  async function toDays(items, days) {  // items: [{ o: дія, date }]; days — сюди складаємо нинішній вміст змінених днів
    for (let hop = 0, list = items; list.length && hop < 12; hop++) {
      const by = new Map(), next = []; for (const i of list) { if (!by.has(i.date)) by.set(i.date, []); by.get(i.date).push(i); }
      await pool([...by.keys()].sort().reverse(), 3, async date => {
        const its = by.get(date); let left = null;
        try {
          const doc = await update(dayPath(date), d => { const r = applyDay(d, date, its.map(i => ({ p: i.o.p, up: i.o.up, entry: i.o.entry }))); left = r.left; return r.doc; }, date);
          days.set(date, doc);
          for (const { o } of its) {
            const to = left.get(o.opid);
            if (to) next.push({ o, date: to });                    // запис перенесли: дія йде за ним
            else if (to === '') o.done = age(o) > AGED;            // правка запису, якого ще немає: чекає в inbox/
            else { if (o.p.op === 'add' && !inDoc(doc, o.p.id)) throw err('broken', 'Запису немає в дні.'); o.done = true; }
          }
        } catch (e) { if (fatal(e)) throw e; its.forEach(i => { i.o.bad = e; }); }
      });
      list = next;
    }
  }
  async function carry(o, days) {  // перенести запис на інший день
    const at = await locate(o.p.id, o.p.date), to = o.p.to; if (!at) { o.done = age(o) > AGED; return; }
    if (at.e && !(at.e.mv > o.up) && at.date !== to) {
      const e = Object.assign({}, at.e, { date: to, created_at: `${to}T${at.e.time}`, mv: o.up });
      days.set(to, await update(dayPath(to), d => arrive(d, to, e), to)); days.set(at.date, await update(dayPath(at.date), d => leave(d, at.date, e.id, to, o.up), at.date));
    } else for (const d of new Set([at.date, o.p.date])) days.set(d, await peek(d));  // уже перенесено: ще раз звіримо лише календар
    o.done = true;
  }
  async function failed(g, e) {
    const t = (await k.kvGet('kptries')) || {}, why = short(e);
    for (const o of g.ops) t[o.opid] = { n: Math.min(8, ((t[o.opid] || {}).n || 0) + 1), t: clock(), e: why };
    for (const id of Object.keys(t)) if (!box.ops.has(id)) delete t[id];  // цих дій в inbox/ уже немає
    await k.kvSet('kptries', t);
  }
  async function work(part, step) {  // step — файли ще одного запису вже на місці
    const days = new Map(), now = [], done = [], each = f => async g => { try { await f(g); } catch (e) { if (fatal(e)) throw e; g.bad = e; } step(); };
    await pool(part.flatMap(g => g.ops).filter(o => !o.p), 4, async o => { try { await full(o); } catch (e) { if (fatal(e)) throw e; } });
    const ready = part.filter(g => { if (!g.ops.every(o => o.p)) { g.bad = err('form', 'Дію не прочитати.'); return false; } for (const o of g.ops) o.up = stamp(o.p.updated_at); g.del = g.ops.find(o => o.p.op === 'delete'); g.go = g.ops.some(o => o.p.op === 'move'); return true; });
    // папки, яких ще немає, — усі разом, а не по одній: у кожного нового дня своя
    const adds = ready.filter(g => !g.del).flatMap(g => g.ops).filter(o => o.p.op === 'add').map(o => o.p);
    if (adds.length) { await hold(); await Promise.all([...new Set(adds.flatMap(p => [`days/${p.date.slice(0, 4)}`, 'search'].concat((p.media || []).length ? place(p.date).join('/') : [])))].map(p => k.dirId(p.split('/'), true))); }
    // нові записи й правки — по кілька одразу; видалення й перенесення — по одному
    await pool(ready.filter(g => !g.del && !g.go), 3, each(async g => { for (const o of g.ops) if (o.p.op === 'add') await readyAdd(o); now.push(...g.ops.map(o => ({ o, date: o.p.date }))); }));
    for (const g of ready.filter(x => x.del)) await each(async () => { now.push(...await readyDelete(g, g.del)); })(g);
    for (const g of ready.filter(x => !x.del && x.go)) await each(async () => {
      for (const o of g.ops) {  // є перенесення: дії йдуть по одній, у тому порядку, як їх робила людина
        if (o.p.op === 'move') await carry(o, days); else { if (o.p.op === 'add') await readyAdd(o); await toDays([{ o, date: o.p.date }], days); }
        if (o.bad) throw o.bad; if (!o.done) break;
      }
    })(g);
    await toDays(now, days); if (days.size) await totals(days);
    await pool(part, 4, async g => {
      const e = g.bad || (g.ops.find(o => o.bad) || {}).bad; if (g.del && g.del.done) g.ops.forEach(o => { o.done = true; });
      // з inbox/ — у тому ж порядку, від найстарішої дії: якщо обірветься, лишаться саме найновіші
      if (!e) for (const o of g.ops) { if (!o.done) break; for (const id of o.fids) await bin(id); done.push(o.opid); box.ops.delete(o.opid); }
    });
    if (done.length) { await k.settle(done); const t = await k.kvGet('kptries'); if (t && done.some(id => t[id])) { done.forEach(id => delete t[id]); await k.kvSet('kptries', t); } }
    for (const g of part) { const e = g.bad || (g.ops.find(o => o.bad) || {}).bad; if (e || !g.ops.every(o => o.done)) await failed(g, e || { code: 'wait' }); }
    return done.length;
  }

  /* --- фото, у якого є лише маленька копія із самого запису або й тієї немає (lq): старі записи, а телефона, що їх надсилав, під рукою вже
     немає. Чітку копію робимо, коли оригінал однаково в руках: на телефоні — людина відкрила фото на весь екран або розділ із ним, на
     комп’ютері — день із ним на екрані --- */
  const wishes = new Map();  // id фото → { date, id, mid, blob }
  async function better(w) {
    const at = await locate(w.id, w.date), e = at && at.e, m = e && (e.media || []).find(x => x.id === w.mid); if (!m || !m.lq || !m.full || (!w.blob && m.size > PULL_MAX)) return false;
    const c = await crisp(m, w.blob);
    if (!c) { const no = (await k.kvGet('kpraw')) || {}; no[w.mid] = 1; await k.kvSet('kpraw', no); return false; }  // цей браузер такого формату не читає: більше тут не пробуємо
    await update(dayPath(at.date), d => {
      const now = inDoc(d, w.id), was = now && !now.deleted && (now.media || []).find(x => x.id === w.mid); if (!was || !was.lq) return null;
      const n = Object.assign({}, was, c, { ids: Object.assign({}, was.ids, c.ids) }); delete n.lq;
      return dayOf(at.date, d.entries.map(x => x.id === w.id ? Object.assign({}, x, { media: x.media.map(y => y.id === w.mid ? n : y) }) : x), d);
    }, at.date);
    return true;
  }
  async function sharpen() {
    let n = 0; while (wishes.size) { const [mid, w] = wishes.entries().next().value; wishes.delete(mid); try { if (await better(w)) n++; } catch (e) { if (fatal(e)) throw e; } }
    return n;
  }

  /* --- чи наш це архів. Повертає номер keeper.json або '' --- */
  async function ours() {
    const r = await k.rootId(), top = await files(`'${r}' in parents`), has = n => top.filter(f => f.name === n); seen.set('', Promise.resolve(byName(top)));
    if (has('manifest.json').length) { k.pcCame(); return ''; }
    let mine = has('keeper.json');
    if (!mine.length) {
      if (['calendar.json', 'days', 'search'].some(n => has(n).length)) return '';
      if (k.elsewhere) {  // архів тестової версії (config.js, 2.29.0) чужим не вважаємо: основна версія складає поруч свій
        const far = await files("(name='manifest.json' or name='calendar.json')"), test = far.length ? await files("name='Rozdily тест'") : [];
        if (far.some(f => !test.some(t => (f.parents || []).includes(t.id)))) return '';
      }
      const body = JSON.stringify({ v: VERSION, app: 'rozdily', by: 'web', since: iso(clock()) }); alive();
      await k.send(async () => ({ method: 'POST', url: UP, meta: { name: 'keeper.json', parents: [r] } }), new Blob([body], { type: JSON_T }), JSON_T);
      mine = await files(`'${r}' in parents and name='keeper.json'`); if (!mine.length) return '';
    }
    for (const f of mine.slice(1)) await toss(f.id);  // два пристрої створили його в ту саму мить: лишається старший
    return mine[0].id;
  }

  /* --- один прохід --- */
  async function pass() {
    if (gen !== k.gen()) { gen = k.gen(); lock.id = ''; } alive(); me = me || await k.me(); seen = new Map(); known = new Map(); raw = new Map();
    const rest = more => Object.assign({ done, left: box ? box.ops.size : 0 }, more); let done = 0, n = 0, mine = false;
    // щойно надіслали своє — робота точно є; інакше спершу дивимося, чи щось чекає, і без потреби в чергу не стаємо
    const tries = (await k.kvGet('kptries')) || {}, sure = (await k.ops()).some(x => x.sentAt && k.now() - x.sentAt < MINUTE && !tries[x.opid]);
    if (!sure) { box = await look(); if (!box || !((await plan()).length || box.junk.length || wishes.size)) return rest(); }
    try {
      // є що робити: стаємо в чергу і вже тоді, коли вона наша, дивимося, чи архів наш і що саме чекає
      for (const id of new Set([lock.id, ''])) {
        const kid = id || await ours(); if (!kid) return rest({ off: true });
        let busy; try { busy = await take(kid); } catch (e) { if (e.code === 'notfound' && id) continue; throw e; } if (busy) return rest({ busy });
        mine = true; seen = new Map(); known = new Map(); const [still, now] = await Promise.all([ours(), look()]);
        if (still !== kid) { await sign('', 0).catch(() => {}); mine = false; lock.id = ''; return rest({ off: true }); } box = now; break;
      }
      if (!box) return rest(); const all = await plan(), m = all.length; for (const f of box.junk) await bin(f);
      while (all.length) {
        const part = [all.shift()]; let w = part[0].w; while (all.length && w + all[0].w <= PART) { w += all[0].w; part.push(all.shift()); }
        if (n && await ours() !== lock.id) return rest({ off: true });  // робота довга: програма на ПК могла з’явитися посеред неї
        let at = 0; k.progress({ n, m }); done += await work(part, () => { if (++at < part.length) k.progress({ n: n + at, m }); }); n += part.length;
      }
      if (await sharpen()) done = done || 1; return rest();
    } finally { if (mine && gen === k.gen() && k.signedIn()) await sign('', 0).catch(() => {}); lock.until = 0; known = new Map(); raw = new Map(); if (done) k.changed(); }
  }

  let running = null, again = false, timer = 0, told = '', news = false;
  /* Коли й чим скінчився прохід — спершу в пам’ять телефона і лише потім на екран: рядок у «Налаштуваннях» читає це звідти (2.18.1). news — скінчився
     не так, як минулого разу, або щось розкладено */
  async function ended(r) {
    if (!r || r.off || gen !== k.gen()) return;
    if (r.left) { const t = (await k.kvGet('kptries').catch(() => null)) || {}, why = [...new Set(Object.values(t).map(x => x.e))].filter(x => x && x !== 'wait').slice(0, 2).join(', '); if (why) r = Object.assign({ why }, r); }  // чому не вийшло
    await k.kvSet('kplast', Object.assign({ t: k.now() }, r)).catch(() => {});
    const how = [gen, r.e || '', r.busy ? 1 : 0, r.left || 0].join(); if (how !== told || r.done) news = true; told = how;
  }
  /* Розкласти все, що чекає. Викликати можна будь-коли: виклик під час роботи — це «потім глянь ще раз» */
  function run() {
    if (running) { again = true; return running; }
    clearTimeout(timer); timer = 0; let r = null;
    running = (async () => {
      do {
        again = false;
        // дві вкладки в одному браузері: працює лише одна
        try { r = await (k.locks && k.locks.request ? k.locks.request('rozdily-keeper', { ifAvailable: true }, l => l ? pass() : { busy: LEASE / 4 }) : pass()); }
        catch (e) { r = { e: short(e) }; await ended(r); throw e; }
        await ended(r);
      } while (again && !r.busy && !r.off);
      return r;
    })().finally(() => {
      running = null; const n = news; news = false; k.progress(null, n);
      if (r && r.busy) { timer = setTimeout(() => { timer = 0; run().catch(() => {}); }, Math.min(r.busy + 1000, LATER) * (0.6 + Math.random() * 0.4)); if (timer.unref) timer.unref(); }
    });
    return running;
  }
  // wish({ date, id, mid, blob }) — хочемо чітку копію цього фото; зробимо під час найближчого проходу
  async function wish(w) { if (wishes.has(w.mid) || (!w.blob && ((await k.kvGet('kpraw')) || {})[w.mid])) return false; wishes.set(w.mid, w); return true; }
  return { run, wish, stop: () => { clearTimeout(timer); timer = 0; again = false; wishes.clear(); }, busy: () => !!running };
}

const api = { create, applyDay, arrive, leave, joinDays, entryOf, okOp, itemsOf };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ArchiveKeeper = api;
})(typeof window !== 'undefined' ? window : globalThis);
