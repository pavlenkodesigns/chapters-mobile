/* Rozdily (мобільний): провайдер Google Drive.
   Читає легке хмарне дзеркало, яке будує ПК (manifest.json, calendar.json, days/…, search/…, media/…),
   і надсилає нові записи та зміни в inbox/ (оригінали фото й файлів у transit/). Там, де є програма на ПК, у days/, search/ і calendar.json
   телефон НІКОЛИ не пише: їх збирає лише ПК, тож гонок запису немає. Де програми немає, їх збирає сам застосунок (2.18.0, keeper.js).
   Записи з inbox/, яких ще не зібрано, телефон теж читає (2.5.0): так їх видно на будь-якому пристрої. Доступ: scope drive.file. Без власного сервера.
   Перед відправкою фото й відео очищаються від службових даних (2.13.0, clean-media.js), а місце зйомки їде окремо, у самому записі (geo).
   Підключення: window.GoogleDriveProvider.create({clientId, redirectUri}) -> об’єкт провайдера (див. return у кінці). */
(function (root) {
'use strict';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
const ROOT_NAME = 'Rozdily', ROOT_OLD = 'Chapters';  // папка архіву; до 2.12.0 застосунок звався Chapters, і такі папки він знаходить і далі
const MAX_FILE = 200e6;            // стільки приймає ПК з transit/ (програма від 3.25 — більше, і сама про це каже: manifest.json, max)
const MAX_VIDEO = 4e9;             // найбільше відео. Важче за MAX_FILE йде хорошою копією, а за бажанням людини — оригіналом (2.25.0)
const SIMPLE_MAX = 4 * 1024 * 1024; // більше цього вантажимо через resumable
const CHUNK_SIZE = 4 * 1024 * 1024; // розмір першого фрагмента (кратний 256 КБ)
const CHUNK_MIN = 1024 * 1024, CHUNK_MAX = 32 * 1024 * 1024; // далі фрагмент росте чи меншає разом зі швидкістю зв’язку (2.13.1)
const DAY = 86400000;
const MSG = {
  auth: 'Google просить увійти ще раз: кнопка «Увійти» у вкладці «Архів».',
  offline: 'Немає зв’язку. Показую збережене, нові записи підуть, коли з’явиться інтернет.',
  noroot: 'Не вдалося створити папку «Rozdily» у Google Drive. Вийди з Google і увійди знову: під час входу дозволь доступ до Google Drive.',
  full: 'У Google Drive закінчилося місце.',
  rate: 'Google тимчасово обмежив запити. Спробуй за хвилину.',
  forbidden: 'Google не дав доступу. Увійди знову й підтверди доступ до файлів.',
  scope: 'Не надано доступ до файлів Drive. Увійди ще раз і залиши позначку дозволу.',
  denied: 'Вхід скасовано.',
  gis: 'Не вдалося завантажити вхід Google. Перевір інтернет.',
  popup: 'Вікно входу не відкрилося. Натисни «Спробувати інакше».',
  closed: 'Вікно входу закрито.',
  config: 'Не вказано Google Client ID. Відкрий config.js і встав його.',
  toobig: 'Файл завеликий (максимум 200 МБ).',
  error: 'Щось пішло не так із Google Drive.'
};
class CloudError extends Error { constructor(code, msg) { super(msg || MSG[code] || MSG.error); this.code = code; } }

const pad = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hmsOf = d => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const isoZ = t => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const qs = p => new URLSearchParams(p).toString();
const qesc = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const extOf = n => (String(n).includes('.') ? '.' + String(n).split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) : '');
const IMG = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif'], VID = ['mp4', 'mov', 'webm', 'm4v'], AUD = ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac', 'opus'];
function classify(name, type) {
  const e = extOf(name).slice(1), t = String(type || '').toLowerCase();
  if (t.startsWith('image/') || IMG.includes(e) || ['heic', 'heif'].includes(e)) return 'image';
  if (t.startsWith('video/') || VID.includes(e)) return 'video';
  if (t.startsWith('audio/') || AUD.includes(e)) return 'audio';
  return 'file';
}
const uuid = c => (c && c.randomUUID ? c.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => { const r = Math.random() * 16 | 0; return (ch === 'x' ? r : (r & 3 | 8)).toString(16); }));

/* ---------- SHA-256 для великих файлів без завантаження всього в памʼять ---------- */
const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
const sha = { init: () => ({ h: new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]), b: new Uint8Array(64), n: 0, len: 0, w: new Uint32Array(64) }) };
function shaBlock(s, p, o) {
  const w = s.w, h = s.h;
  for (let i = 0; i < 16; i++) { const j = o + i * 4; w[i] = (p[j] << 24 | p[j + 1] << 16 | p[j + 2] << 8 | p[j + 3]) >>> 0; }
  for (let i = 16; i < 64; i++) {
    const x = w[i - 15], y = w[i - 2];
    const s0 = ((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ (x >>> 3)) >>> 0, s1 = ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ (y >>> 10)) >>> 0;
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
  }
  let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
  for (let i = 0; i < 64; i++) {
    const S1 = ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) >>> 0, ch = ((e & f) ^ (~e & g)) >>> 0;
    const t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0, S0 = ((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) >>> 0;
    const mj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0, t2 = (S0 + mj) >>> 0;
    hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
  }
  h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
  h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
}
function shaUpdate(s, d) {
  s.len += d.length; let i = 0;
  if (s.n) { while (i < d.length && s.n < 64) s.b[s.n++] = d[i++]; if (s.n === 64) { shaBlock(s, s.b, 0); s.n = 0; } }
  for (; i + 64 <= d.length; i += 64) shaBlock(s, d, i);
  while (i < d.length) s.b[s.n++] = d[i++];
}
function shaEnd(s) {
  const bits = s.len * 8, hi = Math.floor(bits / 4294967296), lo = bits >>> 0;
  s.b[s.n++] = 0x80;
  if (s.n > 56) { while (s.n < 64) s.b[s.n++] = 0; shaBlock(s, s.b, 0); s.n = 0; }
  while (s.n < 56) s.b[s.n++] = 0;
  for (let i = 0; i < 4; i++) { s.b[56 + i] = hi >>> (24 - 8 * i) & 255; s.b[60 + i] = lo >>> (24 - 8 * i) & 255; }
  shaBlock(s, s.b, 0);
  return Array.from(s.h, x => x.toString(16).padStart(8, '0')).join('');
}
async function sha256Blob(blob, cr) {
  if (blob.size <= 32 * 1024 * 1024 && cr && cr.subtle) {
    return Array.from(new Uint8Array(await cr.subtle.digest('SHA-256', await blob.arrayBuffer())), b => b.toString(16).padStart(2, '0')).join('');
  }
  const s = sha.init(), CH = 4 * 1024 * 1024;
  for (let p = 0; p < blob.size; p += CH) shaUpdate(s, new Uint8Array(await blob.slice(p, p + CH).arrayBuffer()));
  return shaEnd(s);
}

/* ---------- провайдер ---------- */
function create(opts) {
  const o = Object.assign({ fetch: root.fetch && root.fetch.bind(root), idb: root.indexedDB, ls: root.localStorage, loc: root.location,
    hist: root.history, doc: root.document, crypto: root.crypto, now: () => Date.now(), redirectUri: '',
    cleaner: root.CleanMedia, cleanDelay: 5000, wait: 75000,  // wait — скільки чекати на відповідь Google (gfetch)
    // (2.18.0) keeper: true — там, де програми на ПК немає, архів збирає сам застосунок; strong() — комп’ютер: можна брати з Drive оригінали фото;
    // rootName — інша назва папки архіву (лише для перевірок); liteWait — скільки чекати на легку копію відео, коли оригінал уже надіслано (2.19.0)
    // makeGood і disk — хороша копія завеликого відео і місце на диску телефона, де вона лежить до відправки (2.25.0; у перевірках — підставні);
    // diskKeep — скільки вона лежить там ще й після: її саме можуть дивитися чи складати з неї розділ
    Covers: root.VideoCovers, Keeper: root.ArchiveKeeper, keeper: false, strong: () => false, sharpDelay: 1500, liteWait: 120000, diskKeep: 600000, locks: root.navigator && root.navigator.locks, rootName: '' }, opts || {});

  /* --- IndexedDB: kv, docs (кеш JSON), blobs (кеш превʼю), ops (черга й надіслане) --- */
  let dbp;
  const db = () => dbp || (dbp = new Promise((res, rej) => {
    const r = o.idb.open('chapters-cloud', 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      ['kv', 'docs', 'blobs'].forEach(n => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); });
      if (!d.objectStoreNames.contains('ops')) d.createObjectStore('ops', { keyPath: 'opid' });
      if (!d.objectStoreNames.contains('chapters')) d.createObjectStore('chapters', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = (store, mode, fn) => db().then(d => new Promise((res, rej) => {
    const t = d.transaction(store, mode), rq = fn(t.objectStore(store));
    t.oncomplete = () => res(rq && rq.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  }));
  const kvGet = k => tx('kv', 'readonly', s => s.get(k)), kvSet = (k, v) => tx('kv', 'readwrite', s => s.put(v, k));
  /* Хороша копія відео (2.25.0) важить сотні мегабайтів, тож у базу її не кладемо: вона лежить на диску телефона, у теці самого сайту (OPFS),
     куди її одразу й пише lite-video.js. У записі — лише назва (f.disk), а сам файл додаємо, коли читаємо чергу */
  const store = root.navigator && root.navigator.storage, disk = 'disk' in o ? o.disk : store && store.getDirectory && root.LiteVideo ? {
    file: root.LiteVideo.fileOf,
    // файл, який ще хтось тримає (роботу щойно зупинили), прибираємо за секунду
    drop: async name => { const d = await store.getDirectory(); await d.removeEntry(name).catch(async e => { if (e.name !== 'NotFoundError') { await sleep(1000); await d.removeEntry(name); } }); },
    names: async () => { const a = []; for await (const n of (await store.getDirectory()).keys()) a.push(n); return a; }
  } : null;
  const goodName = f => 'good-' + f.mid + '.mp4', dropFile = n => { if (disk) disk.drop(n).catch(() => {}); }, dropGood = f => { if (f.disk || f.good) dropFile(goodName(f)); };
  const bare = x => (x.files || []).some(f => f.disk) ? Object.assign({}, x, { files: x.files.map(f => f.disk ? Object.assign({}, f, { blob: null }) : f) }) : x;
  const putOp = x => tx('ops', 'readwrite', s => s.put(bare(x))), delOp = id => tx('ops', 'readwrite', s => s.delete(id));
  /* Хід відправки (2.13.1). Запис у черзі лежить у базі разом зі своїми файлами. Раніше після кожного фрагмента (4 МБ) ми записували
     його туди заново, і телефон щоразу переписував на диск усі файли: відео на 109 МБ — 27 разів. Відправка тривала в рази довше.
     Тепер те, що під час відправки змінюється (стан, помилка, які файли вже в Google Drive, адреса завантаження), лежить окремо,
     кількома рядками: kv 'up' = { [opid]: {…} }. Сам запис переписуємо один раз, коли його надіслано: з цієї миті 'up' для нього не діє */
  const setUp = (id, v) => tx('kv', 'readwrite', s => {
    const rq = s.get('up');
    rq.onsuccess = () => { const all = rq.result || {}; if (v) all[id] = v; else if (all[id]) delete all[id]; else return; s.put(all, 'up'); };
    return rq;
  });
  const saveUp = x => setUp(x.opid, { state: x.state, error: x.error || '', tries: x.tries || 0,
    files: Object.fromEntries((x.files || []).map(f => [f.mid, Object.assign({ done: !!f.done, url: f.uploadUrl || null, id: f.id || '' }, f.lite ? { lite: f.lite } : {})])) });
  const withUp = (x, u) => {
    if (!u || x.sentAt) return x;
    x.state = u.state; x.error = u.error; x.tries = u.tries;
    for (const f of x.files || []) { const v = u.files[f.mid]; if (v) { f.done = v.done; f.uploadUrl = v.url; f.id = v.id || ''; f.lite = v.lite || ''; } }
    return x;
  };
  const allOps = () => Promise.all([kvGet('up'), tx('ops', 'readonly', s => s.getAll())])
    .then(async ([up, a]) => {
      const all = (a || []).map(x => withUp(x, up && up[x.opid])).sort((x, y) => x.created - y.created);
      for (const x of all) for (const f of x.files || []) if (f.disk && disk) f.blob = await disk.file(f.disk).catch(() => null);
      return all;
    });

  /* --- щойно додані відео й голосові (2.13.2) ---
     Після відправки телефон їх у базі не тримає, а програма на комп’ютері забирає відео й ще хвилину-дві робить легку копію.
     Поки застосунок відкритий, показуємо їх просто з файлу, який дала людина: грають одразу, і качати нічого не треба.
     Лише для показу на цьому телефоні: у Google Drive, у файл розділу й за посиланням іде очищений файл */
  const near = new Map(), NEAR_MAX = 500e6;
  function keepNear(mid, file) {
    near.set(mid, file);
    let sum = 0;
    for (const [id, f] of [...near].reverse()) { sum += f.size || 0; if (sum > NEAR_MAX && id !== mid) near.delete(id); }
  }

  /* --- сесія й стан --- */
  const SKEY = 'cs_gd';
  const lsGet = k => { try { return o.ls.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { o.ls.setItem(k, v); } catch (e) {} };
  const lsDel = k => { try { o.ls.removeItem(k); } catch (e) {} };
  let sess = (() => { try { return JSON.parse(lsGet(SKEY)) || {}; } catch (e) { return {}; } })();
  const saveSess = () => lsSet(SKEY, JSON.stringify(sess));
  const PCKEY = 'cs_pc';  // чи підключалась уже програма на ПК до цього Drive: '1' так, '0' ще ні (немає manifest.json)
  const PMKEY = 'cs_pcmax';  // який найважчий файл бере програма на ПК (manifest.json, max; 2.25.0)
  const PDKEY = 'cs_pcd';  // (2.10.2) програма на ПК зберігає оригінали в Google Drive (manifest.json, originals: 'drive'): '1' так
  const st = { status: 'signed_out', email: '', online: true, error: null, folder: 'unknown', syncedAt: 0, pending: 0, failed: 0, busy: false, quota: null,
    pc: lsGet(PCKEY) === '1' ? true : lsGet(PCKEY) === '0' ? false : null, pcDrive: lsGet(PDKEY) === '1', pcMax: +lsGet(PMKEY) || MAX_FILE,
    cleaning: 0,  // скільки надісланих раніше записів ще треба очистити від службових даних (2.13.0)
    sending: null,  // який запис із файлами надсилається просто зараз: { opid, id, sent, total } у байтах (2.13.1); lite: 0…1 — файли вже в
                    // Google Drive, а легка копія відео ще готується (2.19.0); make: 0…1 — ще нічого не надсилаємо, телефон робить хорошу
                    // копію завеликого відео; whole: 1 — копія не вийшла, тож іде оригінал (2.25.0)
    renewing: false,  // вхід закінчився, але саме продовжується сам, без людини: «Увійти» поки не просимо (2.17.0)
    tidy: null,  // застосунок саме розкладає записи по днях: { n: скільки вже, m: усього } (2.18.0)
    trev: 0,     // зростає, коли розкладання скінчилося і tidied() каже щось нове (2.18.1)
    rrev: 0 };  // rrev росте, коли змінився список записів з inbox/ від інших пристроїв: тоді екран оновлюється
  const subs = new Set();
  const snapshot = () => Object.assign({}, st);
  const emit = () => subs.forEach(f => { try { f(snapshot()); } catch (e) {} });
  const set = p => { Object.assign(st, p); emit(); };
  const sessionStatus = () => !sess.token ? 'signed_out' : sess.exp - o.now() > 60000 ? 'ok' : 'expired';
  const setErr = e => set({ error: e ? { code: e.code || 'error', msg: e.message } : null });
  async function countOps() { const a = await allOps(); set({ pending: a.filter(x => x.state === 'queued' || x.state === 'sending').length, failed: a.filter(x => x.state === 'failed').length }); return a; }

  /* --- вхід: Google Identity Services (вікно) або перенаправлення (implicit) --- */
  let gisP = null;
  function loadGis() {
    if (root.google && root.google.accounts && root.google.accounts.oauth2) return Promise.resolve();
    if (gisP) return gisP;
    gisP = new Promise((res, rej) => {
      if (!o.doc) return rej(new CloudError('gis'));
      const s = o.doc.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      const t = setTimeout(() => { gisP = null; rej(new CloudError('gis')); }, 10000);
      s.onload = () => { clearTimeout(t); res(); }; s.onerror = () => { clearTimeout(t); gisP = null; rej(new CloudError('gis')); };
      o.doc.head.appendChild(s);
    });
    return gisP;
  }
  function gisToken(prompt) {
    return loadGis().then(() => new Promise((res, rej) => {
      const g = root.google.accounts.oauth2;
      const tc = g.initTokenClient({
        client_id: o.clientId, scope: SCOPE, hint: sess.email || undefined,
        callback: r => r.error ? rej(new CloudError(r.error === 'access_denied' ? 'denied' : 'error')) : !g.hasGrantedAllScopes(r, SCOPE) ? rej(new CloudError('scope')) : res(r),
        error_callback: e => rej(new CloudError(e && e.type === 'popup_failed_to_open' ? 'popup' : e && e.type === 'popup_closed' ? 'closed' : 'error'))
      });
      tc.requestAccessToken({ prompt });
    }));
  }
  const redirectUri = () => o.redirectUri || (o.loc.origin + o.loc.pathname.replace(/index\.html$/, ''));
  function authUrl(state, prompt) {
    const p = { client_id: o.clientId, redirect_uri: redirectUri(), response_type: 'token', scope: SCOPE, state, include_granted_scopes: 'true' };
    if (sess.email) p.login_hint = sess.email; if (prompt) p.prompt = prompt;
    return 'https://accounts.google.com/o/oauth2/v2/auth?' + qs(p);
  }
  function redirectLogin(prompt) { const state = uuid(o.crypto); lsSet('cs_gd_state', state); o.loc.assign(authUrl(state, prompt)); }
  function takeRedirect() {
    const h = String(o.loc.hash || '').replace(/^#/, ''); if (!h) return;
    const p = new URLSearchParams(h); if (!p.has('access_token') && !p.has('error')) return;
    const want = lsGet('cs_gd_state'); lsDel('cs_gd_state');
    if (o.hist) o.hist.replaceState(null, '', o.loc.pathname + (o.loc.search || ''));
    if (!want || p.get('state') !== want) return setErr(new CloudError('error', 'Вхід не завершено: невірний стан. Спробуй ще раз.'));
    if (p.has('error')) return setErr(new CloudError(p.get('error') === 'access_denied' ? 'denied' : 'error'));
    if (!String(p.get('scope') || '').includes('drive.file')) return setErr(new CloudError('scope'));
    setToken({ access_token: p.get('access_token'), expires_in: +p.get('expires_in') || 3600 }, 'redirect');
  }
  function setToken(r, mode) { refused = false; sess = Object.assign({}, sess, { token: r.access_token, exp: o.now() + (+r.expires_in || 3600) * 1000, mode: mode || sess.mode || 'popup' }); saveSess(); }

  /* Продовження входу без вікон і натискань (2.17.0). Ключ Google діє годину. Новий беремо в невидимій рамці: якщо людина в цьому
     браузері вже входила в Google, він одразу повертає ключ на нашу адресу, а open.js у рамці віддає його сюди. Працює там, де браузер
     пускає в рамку файли cookie Google (Chrome, Edge та їхня рідня). У Safari і Firefox не пускає, там лишається кнопка «Увійти».
     Google зважає на login_hint не завжди: якщо в браузері відкрито інший акаунт, він мовчки дає ключ від того. Тому кожен ключ,
     отриманий без людини, перевіряємо (own): чужий не беремо, інакше записи пішли б у чужий Google Drive */
  let refused = false;  // Google відповів, що без людини не вийде: до наступного входу більше не питаємо
  const knownClient = () => !!o.clientId && !/ВСТАВ|YOUR|<.*>/i.test(o.clientId);
  const canFrame = () => {
    const nav = root.navigator || {}, ua = nav.userAgentData;
    return !!(ua && (ua.brands || []).some(b => b.brand === 'Chromium') && !refused && nav.onLine !== false && sess.token && sess.email && o.doc && o.doc.body && knownClient());
  };
  const frameToken = () => new Promise((res, rej) => {
    const f = o.doc.createElement('iframe'), state = uuid(o.crypto);
    const end = (e, r) => { clearTimeout(t); root.removeEventListener('message', got); f.remove(); if (e) rej(e); else res(r); };
    const got = m => {
      if (m.source !== f.contentWindow || m.origin !== o.loc.origin || !m.data || typeof m.data.gd !== 'string') return;
      const p = new URLSearchParams(m.data.gd); if (p.get('state') !== state) return;
      if (!p.get('access_token')) { refused = true; return end(new CloudError('auth')); }
      if (!String(p.get('scope') || '').includes('drive.file')) return end(new CloudError('scope'));
      end(null, { access_token: p.get('access_token'), expires_in: p.get('expires_in') });
    };
    const t = setTimeout(() => end(new CloudError('closed')), 8000);
    root.addEventListener('message', got);
    f.hidden = true; f.tabIndex = -1; f.setAttribute('aria-hidden', 'true'); f.src = authUrl(state, 'none'); o.doc.body.append(f);
  });
  const popupToken = () => Promise.race([gisToken('none'), sleep(5000).then(() => { throw new CloudError('closed'); })]);
  async function own(r) {
    if (!sess.email) return r;
    const j = await (await o.fetch(`${API}/about?` + qs({ fields: 'user(emailAddress)' }), { headers: { Authorization: 'Bearer ' + r.access_token } })).json();
    const who = j && j.user && j.user.emailAddress;
    if (!who || String(who).toLowerCase() !== String(sess.email).toLowerCase()) { if (who) refused = true; throw new CloudError('auth'); }
    return r;
  }

  let tokenP = null, lastSilent = 0;
  async function ensureToken(ahead) {
    if (sess.token && sess.exp - o.now() > (ahead || 120000)) return sess.token;
    if (!sess.token) throw new CloudError('auth');
    if (tokenP) return tokenP;
    tokenP = (async () => {
      const frame = canFrame(), visible = !o.doc || !o.doc.hidden;
      if ((frame || visible) && o.now() - lastSilent > 60000 && knownClient()) {
        lastSilent = o.now();  // тихі спроби, без людини (prompt: 'none'): рамка, потім віконце; якщо не вдасться — покажемо штатний банер
        for (const way of [frame && frameToken, visible && !ahead && popupToken]) {
          if (!way || !sess.token) continue;
          try {
            const r = await own(await way());
            if (!sess.token) break;  // поки чекали, людина вийшла
            setToken(r, sess.mode || 'popup');
            set({ status: 'ok', error: null, renewing: false });
            return sess.token;
          } catch (e) {}
        }
      }
      if (sessionStatus() === 'ok') return sess.token;  // новий узяти не вдалося, але й старий ще діє
      set(sess.token ? { status: 'expired', error: { code: 'auth', msg: MSG.auth }, renewing: false } : { renewing: false });
      throw new CloudError('auth');
    })().finally(() => { tokenP = null; });
    return tokenP;
  }

  // Вкладку на комп’ютері тримають відкритою днями. Поки вона відкрита, ключ міняємо завчасно, за 5 хвилин до кінця: тоді ніщо в
  // застосунку не чекає на вхід. Комп’ютер прокинувся або вкладка довго була схована — міняємо одразу. Де рамка не працює, нічого не робимо
  async function keep() {
    if (!canFrame() || sess.exp - o.now() > 300000) return;
    const asked = st.status === 'expired';
    try { await ensureToken(300000); if (asked && st.status === 'ok') await afterAuth(); } catch (e) {}
  }

  async function signIn(a) {
    a = a || {};
    if (!knownClient()) { const e = new CloudError('config'); setErr(e); throw e; }
    set({ status: 'signing_in', error: null });
    try {
      if (a.mode === 'redirect') { redirectLogin(a.prompt); return; }
      setToken(await gisToken(a.prompt || ''), 'popup');
      await afterAuth();
    } catch (e) { set({ status: sessionStatus() === 'ok' ? 'ok' : (sess.token ? 'expired' : 'signed_out') }); setErr(e); throw e; }
  }
  const resume = () => signIn({ mode: sess.mode || 'popup', prompt: '' });
  function parseQuota(q) {
    if (!q) return null;
    const limit = q.limit != null ? +q.limit : null;
    const usage = q.usage != null ? +q.usage : null;
    const available = limit != null && usage != null ? Math.max(0, limit - usage) : null;
    return { limit, usage, available };
  }
  async function refreshQuota() {
    if (sessionStatus() !== 'ok') return null;
    try {
      const j = await (await gfetch(`${API}/about?` + qs({ fields: 'user(emailAddress),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)' }))).json();
      if (!sess.token) return null;
      if (!sess.email && j.user && j.user.emailAddress) { sess.email = j.user.emailAddress; saveSess(); set({ email: sess.email }); }
      const quota = parseQuota(j.storageQuota);
      set({ quota });
      return quota;
    } catch (e) { return st.quota; }
  }
  async function afterAuth() {
    set({ status: 'ok', error: null });
    await refreshQuota();
    if (!sess.token) return;  // користувач встиг вийти, поки йшов запит
    set({ email: sess.email || '' });
    refresh().catch(() => {}); flush().catch(() => {});
  }
  async function signOut(a) {
    a = a || {}; const films = covers && await covers.spare(new Set((await allOps().catch(() => [])).filter(x => x.op.op === 'add').flatMap(x => (x.files || []).map(f => f.mid)))).catch(() => null);
    if (a.revoke && sess.token) { try { await o.fetch('https://oauth2.googleapis.com/revoke?' + qs({ token: sess.token }), { method: 'POST' }); } catch (e) {} }
    sess = {}; saveSess(); lsDel('cs_gd_state'); lsDel(PCKEY); lsDel(PDKEY); lsDel(PMKEY); dirs = {}; rootP = null; rIdxP = null; rGen++; near.clear(); idOf.clear(); blurs.clear(); freshDirs.clear(); dropLites(); if (keeper) keeper.stop();
    await Promise.all([tx('docs', 'readwrite', s => s.clear()), tx('blobs', 'readwrite', s => s.clear()), tx('kv', 'readwrite', s => s.clear())]).catch(() => {}); if (covers) await covers.clear(films);
    rIdxP = null;  // ще раз: поки чистили базу, хтось міг прочитати старий список
    set({ status: 'signed_out', email: '', error: null, folder: 'unknown', syncedAt: 0, quota: null, pc: null, pcDrive: false, pcMax: MAX_FILE, cleaning: 0, sending: null, tidy: null });
  }

  /* --- HTTP до Drive: токен, повтори, зрозумілі помилки --- */
  async function httpErr(r) {
    let reason = '', j = {}; try { j = await r.json(); } catch (e) {}
    const er = j && j.error; reason = er && er.errors && er.errors[0] ? er.errors[0].reason : '';
    const e = (() => {
      if (r.status === 401) return new CloudError('auth');
      if (reason === 'storageQuotaExceeded') return new CloudError('full');
      if (r.status === 404) return new CloudError('notfound', 'Файл або папку не знайдено в Google Drive.');
      if (r.status === 412) return new CloudError('changed', 'Файл тим часом змінив інший пристрій.');  // запис «з умовою» (keeper.js)
      // sharingRateLimitExceeded — Google просить повільніше відкривати доступ до файлів (посилання на розділ)
      if (r.status === 429 || ['rateLimitExceeded', 'userRateLimitExceeded', 'sharingRateLimitExceeded', 'backendError'].includes(reason) || r.status >= 500) return new CloudError('rate');
      if (r.status === 403) return new CloudError('forbidden');
      return new CloudError('error', `Google Drive повернув помилку ${r.status}.`);
    })();
    e.reason = reason || '';
    return e;
  }
  // (2.18.1) iPhone присипає застосунок разом із його запитами, і на деякі відповіді вже не буде. Мовчить понад хвилину — вважаємо, що зв’язку
  // немає, інакше все, що чекає на відповідь, зависло б до наступного запуску. Надсилання файлів сюди не входить: воно буває довгим
  const answered = (url, p) => /\/upload\//.test(url) ? p : new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('no answer')), o.wait); if (t.unref) t.unref();
    p.then(r => { clearTimeout(t); res(r); }, e => { clearTimeout(t); rej(e); });
  });
  async function gfetch(url, init) {
    for (let n = 0; ; n++) {
      const tok = await ensureToken();
      let r;
      try { r = await answered(url, o.fetch(url, Object.assign({}, init, { headers: Object.assign({}, init && init.headers, { Authorization: 'Bearer ' + tok }) }))); }
      catch (e) { if (init && init.signal && init.signal.aborted) throw e; set({ online: false }); throw new CloudError('offline'); }  // запит спинили ми самі (2.23.2): зв’язок є
      if (!st.online) set({ online: true });
      if (r.ok) return r;
      const e = await httpErr(r);
      if (e.code === 'auth') { sess.exp = 0; saveSess(); set({ status: 'expired', error: { code: 'auth', msg: MSG.auth } }); throw e; }
      if (e.code === 'rate' && n < 3) { await sleep(700 * 2 ** n); continue; }
      throw e;
    }
  }

  /* --- папки й файли за шляхами --- */
  let dirs = {};
  const persistDirs = () => kvSet('dirs', dirs).catch(() => {});
  async function list(parentId, extra, more) {
    let out = [], tok;
    do {
      const r = await gfetch(`${API}/files?` + qs(Object.assign({ q: `'${parentId}' in parents and trashed=false${extra || ''}`, fields: 'nextPageToken,files(id,name,size,modifiedTime,mimeType)', pageSize: 1000 }, more, tok ? { pageToken: tok } : {})));
      const j = await r.json(); out = out.concat(j.files || []); tok = j.nextPageToken;
    } while (tok);
    return out;
  }
  // двох файлів чи папок з однією назвою бути не повинно, але якщо так вийшло, усі пристрої беруть старшу (2.18.0)
  const named = (parentId, name, folder) => list(parentId, ` and name='${qesc(name)}' and mimeType${folder ? '=' : '!='}'${FOLDER}'`, { orderBy: 'createdTime' });
  const child = async (parentId, name, folder) => (await named(parentId, name, folder))[0] || null;
  let rootP = null;
  async function rootId() {
    if (dirs['']) return dirs[''];
    if (rootP) return rootP;
    rootP = (async () => {
      const find = async name => ((await (await gfetch(`${API}/files?` + qs({ q: `name='${name}' and 'root' in parents and mimeType='${FOLDER}' and trashed=false`, fields: 'files(id)', orderBy: 'createdTime', pageSize: 5 }))).json()).files || [])[0];
      // нової назви немає — шукаємо стару; третій запит — на випадок, якщо саме в цю мить папку перейменували: другої не створюємо
      const f = o.rootName ? await find(o.rootName) : await find(ROOT_NAME) || await find(ROOT_OLD) || await find(ROOT_NAME);
      if (f) {
        dirs[''] = f.id; persistDirs(); set({ folder: 'ok' }); return dirs[''];
      }
      const cr = await gfetch(`${API}/files?fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: o.rootName || ROOT_NAME, mimeType: FOLDER, parents: ['root'] })
      });
      const created = await cr.json();
      if (!created || !created.id) { set({ folder: 'missing' }); throw new CloudError('noroot'); }
      // (2.18.0) людина вперше відкрила застосунок на двох пристроях в ту саму мить, і папку створив кожен: лишається старша, інакше записи
      // розійшлися б по двох архівах
      const first = await find(o.rootName || ROOT_NAME); if (first && first.id !== created.id) await spare(created.id);
      dirs[''] = first ? first.id : created.id; persistDirs(); set({ folder: 'ok' }); return dirs[''];
    })().finally(() => { rootP = null; });
    return rootP;
  }
  // зайва папка, яку ми щойно створили: поки порожня — у кошик
  const spare = async id => { try { if (!(await list(id)).length) await gfetch(`${API}/files/${id}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' }); } catch (e) {} };
  const dirP = new Map(), freshDirs = new Set();  // папки, які саме шукаємо чи створюємо: ту саму папку двічі не створюємо; щойно створені — порожні (2.18.0)
  function dirId(parts, create) {
    const key = parts.join('/'); if (dirs[key]) return Promise.resolve(dirs[key]);
    const k = `${rGen}${create ? '+' : '-'}${key}`;
    if (!dirP.has(k)) dirP.set(k, findDir(parts, create, key).finally(() => dirP.delete(k)));
    return dirP.get(k);
  }
  async function findDir(parts, create, key) {
    const parent = parts.length ? await dirId(parts.slice(0, -1), create) : await rootId();
    if (!parent) return null;
    if (!parts.length) return parent;
    const name = parts[parts.length - 1]; let f = create && freshDirs.delete(parent) ? null : await child(parent, name, true);
    if (!f && create) {
      const r = await gfetch(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] }) });
      f = await r.json();
      // таку саму папку в ту саму мить міг створити й інший пристрій: беремо старшу, а свою, поки вона порожня, прибираємо
      const first = await child(parent, name, true);
      if (first && first.id !== f.id) { await spare(f.id); f = first; } else freshDirs.add(f.id);
    }
    if (!f) return null;
    dirs[key] = f.id; persistDirs(); return f.id;
  }
  async function viaDirs(fn) {  // якщо збережений id папки застарів (404), забуваємо їх і пробуємо один раз ще
    try { return await fn(); } catch (e) { if (e.code !== 'notfound') throw e; dirs = {}; await persistDirs(); return fn(); }
  }
  const split = path => { const p = path.split('/'); return [p.slice(0, -1), p[p.length - 1]]; };
  const findFile = path => viaDirs(async () => { const [d, name] = split(path), id = await dirId(d, false); return id ? child(id, name, false) : null; });

  /* --- читання JSON із кешем (offline: віддаємо збережене) --- */
  // (2.18.0) w — коли цей файл записали ми самі (keeper.js). Читання, яке почалося раніше, старого вмісту назад не повертає
  const putDoc = async (path, v, t0) => {
    const c = await tx('docs', 'readwrite', s => { const rq = s.get(path); rq.onsuccess = () => { if (!(rq.result && rq.result.w >= t0)) s.put(v, path); }; return rq; });
    return c && c.w >= t0 ? c.data : v.data;
  };
  async function readJson(path, a) {
    a = a || {}; const ttl = a.ttl == null ? 30000 : a.ttl, t0 = o.now();
    const c = await tx('docs', 'readonly', s => s.get(path));
    if (c && !a.force && o.now() - c.t < ttl) return { data: c.data, cached: true };
    try {
      let r = null, id = c && c.fileId;
      if (id) { try { r = await gfetch(`${API}/files/${id}?alt=media`); } catch (e) { if (e.code !== 'notfound') throw e; id = null; } }
      if (!r) {
        const f = await findFile(path);
        if (!f) return { data: await putDoc(path, { data: null, fileId: null, t: o.now() }, t0) };
        id = f.id; r = await gfetch(`${API}/files/${id}?alt=media`);
      }
      return { data: await putDoc(path, { data: await r.json(), fileId: id, t: o.now() }, t0) };
    } catch (e) {
      if (c && ['offline', 'auth', 'rate', 'noroot'].includes(e.code)) return { data: c.data, stale: true, cached: true, error: e };
      throw e;
    }
  }

  /* --- медіа: превʼю з кешем (LRU). opt.noCache — великий файл (оригінал фото, відео): не кладемо в кеш, щоб він не витіснив превʼю;
     opt.onProgress(отримано, усього) — для відсотків під час завантаження --- */
  const idOf = new Map();  // шлях → номер файлу (2.18.0): номер відомий — беремо файл одним запитом, без пошуку за назвою
  const learn = m => { for (const [z, p] of [['v', m.view], ['t', m.thumb], ['l', m.lite], ['f', m.full], ['f', m.transit]]) if (p && m.ids && m.ids[z]) idOf.set(p, m.ids[z]); };
  async function getMedia(path, opt) {
    opt = opt || {}; if (covers && /^covers\//.test(path)) { const own = await covers.mine(path); if (own) return own; }  // своя обкладинка, яка ще чекає відправки (covers.js)
    const c = opt.noCache ? null : await tx('blobs', 'readonly', s => s.get(path));
    if (c) { const idx = (await kvGet('blobidx')) || {}; idx[path] = { t: o.now(), s: c.size }; kvSet('blobidx', idx); return c.blob; }
    let r = null, f = null; const id = opt.maxSize == null && idOf.get(path);
    if (id) { try { r = await gfetch(`${API}/files/${id}?alt=media`); } catch (e) { if (e.code !== 'notfound') throw e; idOf.delete(path); } }
    if (!r) {
      f = await findFile(path); if (!f) throw new CloudError('notfound', 'Файл превʼю не знайдено в хмарі.');
      // (2.10.3) opt.maxSize: більший файл не качаємо (у файл глави він однаково не вміститься) — розмір Google називає заздалегідь
      if (opt.maxSize != null && Number(f.size) > opt.maxSize) throw new CloudError('toobig', 'Файл завеликий.');
      r = await gfetch(`${API}/files/${f.id}?alt=media`);
    }
    // (2.25.0) оригінал відео без легкої копії може важити гігабайти: цілим у пам’ять такого не беремо, бо iPhone закрив би застосунок
    if (Number(r.headers.get('content-length')) > (o.strong() ? 15e8 : 3e8)) { if (r.body && r.body.cancel) r.body.cancel().catch(() => {}); throw new CloudError('toobig', 'Це відео завелике, щоб відкрити його тут. Воно лежить у твоєму Google Drive.'); }
    let blob;
    if (opt.onProgress && r.body && r.body.getReader) {
      const total = Number(f && f.size) || Number(r.headers.get('content-length')) || 0, rd = r.body.getReader(), parts = [];
      let got = 0;
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        parts.push(value); got += value.length;
        try { opt.onProgress(got, total); } catch (e) {}
      }
      blob = new Blob(parts, { type: r.headers.get('content-type') || '' });
    } else blob = await r.blob();
    if (opt.noCache) { const w = blurs.get(path); if (w) sharpen(Object.assign({ blob }, w)); return blob; }
    await keepBlob(path, blob).catch(() => {}); return blob;  // (2.26.0) пам’ять телефона повна або закрита (приватне вікно Safari): фото однаково показуємо
  }
  /* (2.23.0) файл у Google Drive, який можна читати частинами: { size, all(хід) → увесь файл, read(від, до) → шматок }. Так великий PDF
     відкривається, не завантажений цілим. Невеликий беремо цілим і пам’ятаємо в телефоні: удруге він відкриється одразу.
     (2.23.2) pour(від, put, signal) — увесь файл одним потоком (pdf-doc.js); keep(файл) — потік дійшов до кінця: великий документ теж
     пам’ятаємо. here: 1 — файл уже в телефоні. Документ могли замінити новим із тією самою назвою, тож розмір має збігатися */
  const PART_MIN = 8e6, KEEP_MAX = 4e7;
  async function fileAt(path, size) {
    const had = size > PART_MIN ? await tx('blobs', 'readonly', s => s.get(path)).catch(() => null) : null, own = had && had.blob;
    if (own && own.size === size && await own.slice(0, 4).arrayBuffer().then(() => true, () => false)) {
      const idx = (await kvGet('blobidx')) || {}; idx[path] = { t: o.now(), s: size }; kvSet('blobidx', idx); return { size, here: 1, all: async () => own, read: (a, b) => own.slice(a, b).arrayBuffer() };
    }
    let id = idOf.get(path) || '', n = id && size > 0 && size <= PART_MIN ? size : 0;  // великий читатимемо частинами: його розмір має бути точним, тож питаємо в самого Google
    if (!n) {
      let f = null; if (id) try { f = await (await gfetch(`${API}/files/${id}?fields=id,size`)).json(); } catch (e) { if (e.code !== 'notfound') throw e; idOf.delete(path); }
      if (!f) f = await findFile(path); if (!f) throw new CloudError('notfound', 'Файлу немає в Google Drive.');
      id = f.id; n = Number(f.size) || 0;
    }
    return { size: n, all: onProgress => getMedia(path, { noCache: n > PART_MIN, onProgress }), read: async (a, b) => {
      const r = await gfetch(`${API}/files/${id}?alt=media`, { headers: { Range: `bytes=${a}-${b - 1}` }, cache: 'no-store' }), u = await r.arrayBuffer(); return r.status === 206 ? u : u.slice(a, b);  // no-store: інакше Chrome ставить запити до того самого файлу в чергу
    }, pour: async (a, put, signal) => {
      const r = await gfetch(`${API}/files/${id}?alt=media`, { headers: a ? { Range: `bytes=${a}-` } : {}, cache: 'no-store', signal }); await window.PdfDoc.drain(r, a, put);
    }, keep: n > PART_MIN && n <= KEEP_MAX && !/^transit\//.test(path) ? blob => blob.size === n ? keepBlob(path, blob).catch(() => {}) : null : null };
  }
  /* (2.23.0) обкладинка документа, якої в Google Drive немає: її зробив сам телефон (docs.js). Лежить поруч із копіями фото й так само зникає,
     коли на неї давно не дивилися. doc — { pages, w, h } або { none: 'password' }: у цього файлу обкладинки не буде */
  const docSeen = id => tx('blobs', 'readonly', s => s.get('pdf:' + id)).then(c => c && c.doc ? Object.assign({ blob: c.blob }, c.doc) : null, () => null);
  const keepDoc = (id, blob, doc) => keepBlob('pdf:' + id, blob || new Blob([]), { doc }).catch(() => {});
  async function keepBlob(path, blob, more) {  // покласти в пам’ять телефона, а найдавніші, які давно не дивилися, прибрати
    await tx('blobs', 'readwrite', s => s.put(Object.assign({ blob, size: blob.size }, more), path));
    const idx = (await kvGet('blobidx')) || {}; idx[path] = { t: o.now(), s: blob.size };
    let total = 0; const keys = Object.keys(idx).sort((a, b) => idx[a].t - idx[b].t); keys.forEach(k => total += idx[k].s);
    while (keys.length > 1 && (total > 150e6 || keys.length > 500)) { const k = keys.shift(); total -= idx[k].s; delete idx[k]; await tx('blobs', 'readwrite', s => s.delete(k)); }
    await kvSet('blobidx', idx);
  }

  /* --- завантаження файлів (inbox/, transit/): знайти за імʼям і оновити, щоб повтор не створював дублів --- */
  function parseRangeEnd(h) {
    const m = /bytes=\d+-(\d+)/i.exec(String(h || ''));
    return m ? Number(m[1]) + 1 : null;
  }
  async function probeResumable(loc, total) {
    let p;
    try { p = await o.fetch(loc, { method: 'PUT', headers: { 'Content-Range': `bytes */${total}` } }); }
    catch (e) { set({ online: false }); throw new CloudError('offline'); }
    if (p.status === 200 || p.status === 201) return { done: true, res: p };
    if (p.status === 308) {
      const off = parseRangeEnd(p.headers && p.headers.get('Range'));
      return { done: false, offset: off !== null ? off : 0 };
    }
    if (p.status === 404 || p.status === 410) return { expired: true };
    throw await httpErr(p);
  }
  // extra — ще якісь відомості про файл для Google Drive (опис сторінки розділу за посиланням, 2.11.0)
  // onStep(байтів) — скільки цього файлу вже в Google Drive; може перервати відправку помилкою (2.13.1)
  const upload = (dirParts, name, blob, mime, stateObj, saveState, extra, onStep) => viaDirs(() => send(async () => {
    const dir = await dirId(dirParts, true), old = await child(dir, name, false);
    return { method: old ? 'PATCH' : 'POST', url: old ? `${UP}/${old.id}` : UP, meta: Object.assign(old ? { name } : { name, parents: [dir] }, extra) };
  }, blob, mime, stateObj, saveState, onStep));
  // новий вміст того самого файлу (2.13.0): номер, а з ним і посилання, лишається. Файлу вже немає — помилка notfound, нового не створюємо
  const replaceFile = (id, name, blob, mime) => send(async () => ({ method: 'PATCH', url: `${UP}/${id}`, meta: { name } }), blob, mime);
  // target() → куди вантажимо: { method, url, meta }
  async function send(target, blob, mime, stateObj, saveState, onStep) {
    if (blob.size <= SIMPLE_MAX) {
      const { method, url, meta } = await target();
      const bd = 'cs' + uuid(o.crypto).replace(/-/g, '');
      const body = new Blob([`--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${bd}\r\nContent-Type: ${mime}\r\n\r\n`, blob, `\r\n--${bd}--`]);
      return gfetch(url + '?uploadType=multipart&fields=id', { method, headers: { 'Content-Type': 'multipart/related; boundary=' + bd }, body });
    }
    // запамʼятовуємо лише адресу завантаження: скільки байтів уже прийнято, після перерви питаємо в самого Google (probeResumable)
    const stObj = stateObj || {}, persist = saveState || (() => Promise.resolve()), step = onStep || (() => {});
    let part = CHUNK_SIZE;
    for (let attempt = 0; attempt < 2; attempt++) {
      let offset = 0;
      if (stObj.uploadUrl) {
        const pr = await probeResumable(stObj.uploadUrl, blob.size);
        if (pr.done) { stObj.uploadUrl = null; return pr.res; }
        if (pr.expired) { stObj.uploadUrl = null; await persist(); }
        else offset = pr.offset;
      }
      if (!stObj.uploadUrl) {
        const { method, url, meta } = await target();
        const r = await gfetch(url + '?uploadType=resumable&fields=id', { method, headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(blob.size) }, body: JSON.stringify(meta) });
        const loc = r.headers.get('Location'); if (!loc) throw new CloudError('error', 'Google не повернув адресу завантаження.');
        stObj.uploadUrl = loc; await persist();
      }
      let restart = false;
      while (offset < blob.size) {
        step(offset);
        const chunk = blob.slice(offset, Math.min(offset + part, blob.size)), end = offset + chunk.size - 1;
        // файл на диску телефона (2.25.0) спершу читаємо самі: не прочитався — це не «немає зв’язку»
        const body = stObj.disk ? await chunk.arrayBuffer().catch(() => { throw new CloudError('error', 'Не вдалося прочитати копію відео з пам’яті пристрою.'); }) : chunk, t0 = o.now();
        let p;
        try {
          p = await o.fetch(stObj.uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': mime, 'Content-Range': `bytes ${offset}-${end}/${blob.size}` },
            body
          });
        } catch (e) { set({ online: false }); throw new CloudError('offline'); }
        if (!st.online) set({ online: true });
        if (p.status === 308) {
          let next = parseRangeEnd(p.headers && p.headers.get('Range'));
          if (next === null) {
            const pr = await probeResumable(stObj.uploadUrl, blob.size);
            if (pr.done) { stObj.uploadUrl = null; return pr.res; }
            if (pr.expired) { stObj.uploadUrl = null; await persist(); restart = true; break; }
            next = pr.offset;
          }
          if (next <= offset) throw new CloudError('rate', 'Сервер не підтвердив прийом фрагмента.');
          offset = next;
          // фрагмент пішов швидко — наступний удвічі більший (менше зупинок), повільно — удвічі менший (частіше видно, що справа рухається)
          const ms = o.now() - t0; if (ms < 3000) part = Math.min(part * 2, CHUNK_MAX); else if (ms > 12000) part = Math.max(part / 2, CHUNK_MIN);
          continue;
        }
        if (p.ok) { stObj.uploadUrl = null; return p; }
        if (p.status === 404 || p.status === 410) { stObj.uploadUrl = null; await persist(); restart = true; break; }
        throw await httpErr(p);
      }
      if (!restart) break;
    }
    throw new CloudError('error', 'Не вдалося завершити завантаження файлу.');
  }

  /* --- нормалізація записів --- */
  function normRemote(e) {
    return { id: e.id, date: e.date, time: e.time || '00:00:00', kind: e.kind, text: e.text || '', caption: e.caption || '', style: e.style === 'note' ? 'note' : '', links: e.links || [], private: !!e.private,
      updated_at: e.updated_at, hasOriginalOnDesktop: !!e.hasOriginalOnDesktop, cloudPreviewOnly: !!e.cloudPreviewOnly, pending: null,
      // місце зйомки (geo) — лише в самому записі в Google Drive: на екрани, а з ними й у розділи та посилання, не передаємо
      // і номери файлів (ids) теж: їх знає лише цей модуль, у розділ і за посиланням вони не йдуть (2.18.0)
      media: (e.media || []).map(m => { const c = Object.assign({}, m); if (c.ids) learn(c); if (c.lq && c.kind === 'image' && c.full) blurred(e, c); delete c.geo; delete c.ids; return c; }) };
  }
  /* (2.13.0) У базі телефона лежить сам файл, як його дала людина, і поруч — parts: що з нього лишити. Чистий файл складаємо щоразу, коли
     він потрібен (відправка, показ, розділ). Складений файл у базу не кладемо: Safari зберіг би його зіпсованим (див. clean-media.js) */
  const cleanBlob = f => f.blob && f.parts && o.cleaner ? o.cleaner.build(f.blob, f.parts) : f.blob || null;
  function fromAdd(x) {
    const p = x.op, sent = id => (p.media || []).find(m => m.id === id) || {};
    return { id: p.id, date: p.date, time: p.time, kind: p.kind, text: p.kind === 'note' || p.kind === 'post' ? p.text || '' : '', caption: p.caption || '', style: p.style === 'note' ? 'note' : '', links: [], private: !!p.private,
      updated_at: p.updated_at, sentAt: x.sentAt || 0, hasOriginalOnDesktop: false, cloudPreviewOnly: false, pending: x.state,
      media: (x.files || []).map(f => [f, sent(f.mid)]).map(([f, m]) => (learn(m), { id: f.mid, name: f.name, kind: f.kind, size: f.size, title: f.title || '', blob: cleanBlob(f),
        // (2.18.0) чіткі копії, які поклав у Drive той, хто надсилав, форма фото й довжина голосового
        thumb: m.thumb || null, view: m.view || null, full: null, ...(m.lite ? { lite: m.lite } : {}), ...(m.w && m.h ? { w: m.w, h: m.h } : {}), ...(m.duration ? { duration: m.duration } : {}), ...(m.pages ? { pages: m.pages } : {}),
        // копії в телефоні вже немає (або в телефоні лише зменшена копія фото), а сам файл лежить у Google Drive (transit/):
        // звідти його й відкриваємо, поки ПК не обробив запис
        transit: (!f.blob || f.small) && f.done && f.transitName ? 'transit/' + f.transitName : null,
        sent: f.done && f.transitName ? 'transit/' + f.transitName : null,  // файл уже в Google Drive, хоч копія є і в телефоні (2.10.4: обкладинка розділу за посиланням)
        small: !!(f.small && f.blob),  // фото: у телефоні копія для показу, оригінал — у transit/
        // обкладинка відео, яку зробив сам телефон (data:image/jpeg), поки ПК не зробив свою
        poster: m.poster || null })) };
  }
  function overlay(remote, ops, date) {
    const by = new Map(remote.map(e => [e.id, e]));
    for (const x of ops) {
      const p = x.op;
      if (p.op === 'add' && p.date === date && !by.has(p.id)) by.set(p.id, fromAdd(x));
      else if (p.op === 'edit' && by.has(p.id)) { const e = by.get(p.id); if (p.text != null) e.text = p.text; if (p.caption != null) e.caption = p.caption; if ('private' in p) e.private = !!p.private; e.pending = x.state; }
      else if (p.op === 'delete' || (p.op === 'move' && p.to !== date)) by.delete(p.id);
      else if (p.op === 'move' && p.to === date && !by.has(p.id) && x.snap) by.set(p.id, Object.assign({}, x.snap, { date, pending: x.state }));
    }
    return [...by.values()].sort((a, b) => (a.time + a.id).localeCompare(b.time + b.id));
  }

  /* --- записи з inbox/ у Google Drive, яких ще не зібрав ПК (2.5.0) ---
     Раніше телефон показував лише власну чергу (ops). На другому телефоні, планшеті чи після очищення Safari записи,
     які ПК ще не забрав, зникали з екрана, хоча в Google Drive вони цілі. Тепер телефон читає й самі дії з inbox/.
     Кожен файл inbox/<opid>.json — одна дія. Після відправки вона не змінюється, тож качаємо її один раз.
     Легкий список (без картинок) лежить у kv 'rops', повна дія з обкладинками й копіями фото — у docs під ключем 'rop:<opid>'.
     Свої дії не качаємо: вони є в черзі телефона. Коли ПК обробив дію, він прибирає файл з inbox/, а запис з'являється
     в days/: тоді забуваємо дію й ми. Збій тут не заважає решті оновлення. */
  const OPS = ['add', 'edit', 'delete', 'move'], KINDS = ['note', 'post', 'image', 'video', 'audio', 'file'];
  const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const okPoster = u => typeof u === 'string' && u.length <= 300000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u);
  const okId = v => typeof v === 'string' && v.length > 0 && v.length <= 120;
  const okPath = v => typeof v === 'string' && /^media\/\d{4}\/\d{2}\/\d{2}\/[^/\\]{1,200}$/.test(v), okNum = (v, max) => typeof v === 'number' && v > 0 && v <= max;
  // дія з Drive: беремо лише відомі поля потрібного вигляду (файл міг зіпсуватися або бути не нашим)
  function cleanRemote(p, opid) {
    if (!p || typeof p !== 'object' || p.opid !== opid || !OPS.includes(p.op) || !okId(p.id) || !isDay(p.date)) return null;
    if (p.op === 'move' && !isDay(p.to)) return null;
    if (p.op === 'add' && !KINDS.includes(p.kind)) return null;
    const s = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
    const c = { op: p.op, opid, id: p.id, date: p.date, updated_at: s(p.updated_at, 40), device: s(p.device, 60) };
    if (KINDS.includes(p.kind)) c.kind = p.kind;
    if (typeof p.text === 'string') c.text = p.text.slice(0, 20000);
    if (typeof p.caption === 'string') c.caption = p.caption.slice(0, 20000);
    if (p.style === 'note') c.style = 'note';  // «Замітка» (2.6.0): на іншому телефоні теж показуємо як замітку
    if ('private' in p) c.private = !!p.private;
    if (p.op === 'move') c.to = p.to;
    if (p.op === 'add') {
      c.time = /^\d{2}:\d{2}:\d{2}$/.test(p.time) ? p.time : '00:00:00';
      c.media = (Array.isArray(p.media) ? p.media : []).filter(m => m && typeof m === 'object' && okId(m.id)).slice(0, 100).map(m => {
        const x = { id: m.id, name: s(m.name, 300), size: Math.max(0, +m.size || 0), title: s(m.title, 200) };
        if (typeof m.transit === 'string' && /^transit\/[^/\\]+$/.test(m.transit)) x.transit = m.transit;
        if (okPoster(m.poster)) x.poster = m.poster;
        if (m.cl) x.cl = 1;  // файл уже без службових даних (2.13.0)
        // (2.18.0) чіткі копії, тип і форма файлу, довжина голосового, номери файлів у Drive
        if (KINDS.indexOf(m.kind) > 1) x.kind = m.kind;
        if (okPath(m.view)) { x.view = m.view; if (okPath(m.thumb)) x.thumb = m.thumb; }
        if (okPath(m.lite)) x.lite = m.lite;  // легка копія довгого відео (2.19.0)
        if (okNum(m.w, 1e5) && okNum(m.h, 1e5)) { x.w = m.w; x.h = m.h; }
        if (okNum(m.duration, 1e5)) x.duration = m.duration;
        if (okNum(m.pages, 1e5)) x.pages = Math.round(m.pages);  // скільки сторінок у документі PDF (2.23.0)
        for (const z of ['v', 't', 'l', 'f']) if (m.ids && typeof m.ids[z] === 'string' && /^[\w-]{3,120}$/.test(m.ids[z])) (x.ids = x.ids || {})[z] = m.ids[z];
        return x;
      });
    }
    return c;
  }
  // легка копія дії для списку: без картинок (pv — картинка є в повній дії)
  const lightOp = p => p.op !== 'add' || !p.media.some(m => m.poster) ? p
    : Object.assign({}, p, { media: p.media.map(m => { if (!m.poster) return m; const c = Object.assign({}, m); delete c.poster; c.pv = true; return c; }) });
  // дія з inbox/ у тому ж вигляді, що й своя з черги: файли вже в transit/, копій у телефоні немає
  const remoteX = p => ({ opid: p.opid, op: p, state: 'sent', created: Date.parse(p.updated_at) || 0, remote: true,
    files: (p.media || []).map(m => ({ mid: m.id, name: m.name, kind: p.kind === 'post' ? m.kind || classify(m.name) : p.kind, size: m.size, title: m.title, blob: null,
      done: !!m.transit, transitName: m.transit ? m.transit.slice(8) : '' })) });
  let rIdxP = null, rSync = null, rGen = 0;
  const remoteIdx = () => rIdxP || (rIdxP = kvGet('rops').catch(() => null).then(v => new Map(Object.entries((v && v.ops) || {}))));
  const fullRemote = async p => {
    if (!(p.media || []).some(m => m.pv)) return p;
    const c = await tx('docs', 'readonly', s => s.get('rop:' + p.opid)).catch(() => null);
    return c && c.data ? c.data : p;
  };
  /* повертає { names: усі дії, що зараз лежать в inbox/ (і свої), listedAt: коли почали дивитися, gone: дії інших
     пристроїв, які ПК уже забрав }; null — людина тим часом вийшла з Google */
  function refreshRemote() {
    if (rSync) return rSync;
    const gen = rGen;
    rSync = (async () => {
      const listedAt = o.now();
      const dir = await dirId(['inbox'], false);
      const files = dir ? (await list(dir)).filter(f => /^[\w-]{6,80}\.json$/.test(f.name)) : [];
      const names = new Set(files.map(f => f.name.slice(0, -5)));
      const [idx, loc] = await Promise.all([remoteIdx(), allOps()]);
      const mine = new Set(loc.map(x => x.opid)), next = new Map(), todo = [], full = [];
      for (const f of files) {
        const opid = f.name.slice(0, -5);
        if (mine.has(opid)) continue;  // своя дія: вона вже є в черзі телефона
        if (idx.has(opid)) next.set(opid, idx.get(opid)); else todo.push([opid, f.id]);
      }
      for (let i = 0; i < todo.length; i += 4) {  // нові дії — по 4 одночасно
        await Promise.all(todo.slice(i, i + 4).map(async ([opid, fid]) => {
          let raw;
          try { raw = await (await gfetch(`${API}/files/${fid}?alt=media`)).text(); }
          catch (e) { if (e && e.code && e.code !== 'notfound') throw e; return; }  // файл щойно прибрав ПК або обірвався зв’язок: наступного разу
          let p = null; try { p = cleanRemote(JSON.parse(raw), opid); } catch (e) {}
          if (!p) { next.set(opid, { opid, op: 'bad' }); return; }  // зіпсована або чужа дія: пропускаємо й більше не качаємо
          const lite = lightOp(p); next.set(opid, lite); if (lite !== p) full.push(p);
        }));
      }
      if (gen !== rGen) return null;  // людина тим часом вийшла з Google
      const gone = [...idx.keys()].filter(k => !next.has(k)), info = { names, listedAt, gone: gone.map(k => idx.get(k)).filter(p => p && !names.has(p.opid)) };
      if (!gone.length && !full.length && next.size === idx.size) return info;
      // (2.18.0) дію вже розкладено по днях: спершу беремо свіжі дні, і лише тоді її забуваємо, інакше запис на мить зник би з екрана
      const went = gone.map(k => idx.get(k)).filter(p => p && OPS.includes(p.op)), fresh = new Set(went.flatMap(p => p.to ? [p.date, p.to] : [p.date]));
      if (went.length) await pool([...fresh].map(dayPath).concat('calendar.json'), 6, p => readJson(p, { force: true }));
      if (gen !== rGen) return null;
      for (const p of full) await tx('docs', 'readwrite', s => s.put({ data: p, t: o.now() }, 'rop:' + p.opid));
      for (const k of gone) await tx('docs', 'readwrite', s => s.delete('rop:' + k)).catch(() => {});
      await kvSet('rops', { v: 1, ops: Object.fromEntries(next) });
      if (gen !== rGen) return null;
      rIdxP = Promise.resolve(next); set({ rrev: st.rrev + 1 });
      return info;
    })().finally(() => { rSync = null; });
    return rSync;
  }
  /* своя черга й дії з inbox/ від інших пристроїв, за часом. date — для показу дня: тоді «додати» цього дня й перенесені
     сюди записи беремо повністю, з картинками */
  async function opsAll(date) {
    const [loc, idx] = await Promise.all([allOps(), remoteIdx()]);
    if (!idx.size) return loc;
    const mine = new Set(loc.map(x => x.opid)), rem = [];
    const here = new Set(); if (date) for (const p of idx.values()) if (p.op === 'move' && p.to === date) here.add(p.id);
    for (const p of idx.values()) {
      if (mine.has(p.opid) || !OPS.includes(p.op)) continue;
      rem.push(remoteX(date && p.op === 'add' && (p.date === date || here.has(p.id)) ? await fullRemote(p) : p));
    }
    return rem.length ? loc.concat(rem).sort((x, y) => x.created - y.created) : loc;
  }
  // запис, який інший пристрій переніс на цей день: беремо його з дії «додати» або з дня, який зібрав ПК
  async function movedSnap(p, ops) {
    const add = ops.find(y => y.op.op === 'add' && y.op.id === p.id);
    if (add) return Object.assign(fromAdd(add), { date: p.to });
    try {
      const r = await readJson(dayPath(p.date), {}), e = ((r.data && r.data.entries) || []).find(z => z.id === p.id && !z.deleted);
      return e ? Object.assign(normRemote(e), { date: p.to }) : null;
    } catch (e) { return null; }
  }
  // записи, яких ще не зібрав ПК: де вони зараз і з яким текстом, з урахуванням правок, перенесень і видалень
  function pendingView(ops) {
    const ents = new Map(), moved = {};
    for (const x of ops) {
      const p = x.op;
      if (p.op === 'add') ents.set(p.id, { id: p.id, date: p.date, text: p.text || '', caption: p.caption || '' });
      else if (p.op === 'edit') { const e = ents.get(p.id); if (e) { if (p.text != null) e.text = p.text; if (p.caption != null) e.caption = p.caption; } }
      else if (p.op === 'delete') ents.delete(p.id);
      else if (p.op === 'move' && p.to) { const e = ents.get(p.id); if (e) e.date = p.to; else moved[p.to] = (moved[p.to] || 0) + 1; }
    }
    return { ents: [...ents.values()], moved };
  }

  /* --- публічне читання --- */
  const dayPath = d => `days/${d.slice(0, 4)}/${d}.json`;
  const errInfo = e => e ? { code: e.code || 'error', msg: e.message } : null;
  async function getDay(date, a) {
    // (2.18.0) спершу черга, потім день: інакше запис, який саме цієї миті розкладають, не потрапив би ні звідти, ні звідти
    let doc = null, stale = false, err = null; const ops = await opsAll(date);
    try { const r = await readJson(dayPath(date), a); doc = r.data; stale = !!r.stale; if (r.error) err = r.error; } catch (e) { err = e; }
    const remote = ((doc && doc.entries) || []).filter(e => !e.deleted).map(normRemote);
    for (const x of ops) if (x.remote && x.op.op === 'move' && x.op.to === date && !x.snap) x.snap = await movedSnap(x.op, ops);
    return { date, entries: overlay(remote, ops, date), stale, error: errInfo(err) };
  }
  /* запис уже обробив ПК, і файлу в transit/ більше немає: беремо медіа з дня, який зібрав ПК (id медіа ПК лишає той самий) */
  async function processedMedia(date, entryId, mediaId) {
    for (let d = date, n = 0; n < 5 && isDay(d); n++) {
      const r = await readJson(dayPath(d), { force: true }), e = ((r.data && r.data.entries) || []).find(x => x.id === entryId);
      if (e && !e.deleted) { const m = (e.media || []).find(x => x.id === mediaId) || null; if (m && m.lq && m.kind === 'image' && m.full) blurred(e, m); return m; }
      d = e && e.moved;  // запис перенесли на інший день: шукаємо його там (2.18.0)
    }
    return leftMedia(date, mediaId);
  }
  // (2.18.0) запису вже немає, а його фото чи відео стоїть у розділі й тому лишилося в папці свого дня: знаходимо файли за номером. left: 1 — саме такі
  async function leftMedia(date, mediaId) {
    const dir = okId(mediaId) && await dirId(['media'].concat(date.split('-')), false), m = { id: mediaId, left: 1 }; let any = false;
    for (const f of dir ? await list(dir) : []) {
      const k = f.name.startsWith(mediaId + '.') && (/^(thumb|view|full|lite|voice)\./.exec(f.name.slice(mediaId.length + 1)) || [])[1];
      if (k) { m[k] = `media/${date.replace(/-/g, '/')}/${f.name}`; any = true; }
    }
    return any ? m : null;
  }
  async function listMonth(y, m, a) {
    let cal = {}, err = null; const ops = await opsAll();
    try { const r = await readJson('calendar.json', a); cal = r.data || {}; if (r.error) err = r.error; } catch (e) { err = e; }
    const pre = `${y}-${pad(m)}-`, out = {};
    for (const d of Object.keys(cal)) if (d.startsWith(pre) && cal[d] > 0) out[+d.slice(8)] = cal[d];
    const { ents, moved } = pendingView(ops), add = (d, n) => { if (d.startsWith(pre)) out[+d.slice(8)] = (out[+d.slice(8)] || 0) + n; };
    ents.forEach(e => add(e.date, 1)); Object.keys(moved).forEach(d => add(d, moved[d]));
    return { days: out, error: errInfo(err) };
  }
  const norm = s => String(s || '').toLowerCase();
  async function search(q) {
    const terms = norm(q).split(/\s+/).filter(Boolean); if (!terms.length) return { results: [], error: null };
    const ops = await opsAll(); let years = new Set(), err = null;
    try { Object.keys((await readJson('calendar.json', {})).data || {}).forEach(d => years.add(d.slice(0, 4))); } catch (e) { err = e; }
    ops.forEach(x => years.add(x.op.date.slice(0, 4)));
    const res = [], snip = (t, w) => { const i = norm(t).indexOf(w); return t.slice(Math.max(0, i - 30), i + 90).replace(/\s+/g, ' '); };
    for (const y of [...years].sort().reverse()) {
      try { const r = await readJson(`search/${y}.json`, { ttl: 600000 }); for (const it of ((r.data || {}).items || [])) if (terms.every(t => norm(it.t).includes(t))) res.push({ id: it.id, date: it.d, snippet: snip(it.t, terms[0]) }); }
      catch (e) { err = err || e; }
    }
    for (const e of pendingView(ops).ents) { const t = e.text + ' ' + e.caption; if (terms.every(w => norm(t).includes(w))) res.push({ id: e.id, date: e.date, snippet: snip(t, terms[0]), pending: true }); }
    res.sort((a, b) => b.date.localeCompare(a.date)); return { results: res.slice(0, 200), error: errInfo(err) };
  }
  async function listDates(a) {
    let cal = {}, err = null, stale = false; const ops = await opsAll();  // і своя черга, і записи з inbox/ від інших пристроїв
    try { const r = await readJson('calendar.json', a); cal = r.data || {}; stale = !!r.stale; if (r.error) err = r.error; } catch (e) { err = e; }
    const map = {};
    for (const d of Object.keys(cal)) if (cal[d] > 0) map[d] = cal[d];
    const { ents, moved } = pendingView(ops);
    ents.forEach(e => { map[e.date] = (map[e.date] || 0) + 1; });
    Object.keys(moved).forEach(d => { map[d] = (map[d] || 0) + moved[d]; });
    const dates = Object.keys(map).sort((x, y) => y.localeCompare(x)).map(d => ({ date: d, count: map[d] }));
    return { dates, stale, error: errInfo(err) };
  }
  const MN_SEARCH = [['січ', 'янв', '01'], ['лют', 'фев', '02'], ['бер', 'мар', '03'], ['кві', 'апр', '04'], ['тра', 'май', '05'], ['чер', 'июн', '06'], ['лип', 'июл', '07'], ['сер', 'авг', '08'], ['вер', 'сен', '09'], ['жов', 'окт', '10'], ['лис', 'ноя', '11'], ['гру', 'дек', '12']];
  async function searchArchive(q) {
    const raw = String(q || '').trim();
    if (!raw) return { results: [], error: null };
    const textRes = await search(raw);
    const seen = new Set(textRes.results.map(r => r.date + '|' + r.id));
    const low = norm(raw);
    let datePrefix = '';
    const ym = /^(\d{4})[-./](\d{1,2})(?:[-./](\d{1,2}))?$/.exec(low);
    const dmy = /^(\d{1,2})[-./](\d{1,2})[-./](\d{4})$/.exec(low);
    if (ym && +ym[2] >= 1 && +ym[2] <= 12 && (!ym[3] || (+ym[3] >= 1 && +ym[3] <= 31))) {
      datePrefix = ym[1] + '-' + pad(+ym[2]) + (ym[3] ? '-' + pad(+ym[3]) : '');
    } else if (dmy && +dmy[2] >= 1 && +dmy[2] <= 12 && +dmy[1] >= 1 && +dmy[1] <= 31) {
      datePrefix = dmy[3] + '-' + pad(+dmy[2]) + '-' + pad(+dmy[1]);
    } else if (/^\d{4}$/.test(low)) datePrefix = low;
    else {
      const mhit = MN_SEARCH.find(m => low.includes(m[0]) || low.includes(m[1]));
      const yhit = /\b(20\d{2}|19\d{2})\b/.exec(low);
      if (mhit && yhit) datePrefix = yhit[1] + '-' + mhit[2];
      else if (mhit) datePrefix = '-' + mhit[2] + '-';
    }
    if (datePrefix) {
      const ld = await listDates();
      const matchedDays = ld.dates.filter(d => datePrefix.startsWith('-') ? d.date.includes(datePrefix) : d.date.startsWith(datePrefix)).slice(0, 30);
      for (const md of matchedDays) {
        const dayData = await getDay(md.date).catch(() => ({ entries: [] }));
        for (const e of dayData.entries || []) {
          const key = e.date + '|' + e.id;
          if (seen.has(key)) continue;
          seen.add(key);
          const snip = (e.text || e.caption || (e.media && e.media[0] && e.media[0].name) || 'Запис за дату').slice(0, 120);
          textRes.results.push({ id: e.id, date: e.date, snippet: snip, pending: !!e.pending });
        }
      }
      textRes.results.sort((a, b) => b.date.localeCompare(a.date));
    }
    return textRes;
  }
  async function listChapters() {
    try {
      const r = await readJson('chapters/index.json', { ttl: 60000 });
      if (r.data && Array.isArray(r.data.chapters)) return r.data.chapters.map(c => Object.assign({}, c, { source: 'cloud' }));
    } catch (e) {}
    return [];
  }
  /* стан повних версій глав, які збирає програма на ПК (цей файл пише тільки ПК): { id глави: {rev, state, ...} } */
  async function getChapterBuilds(opt) {
    try {
      const r = await readJson('chapters/builds.json', { ttl: 20000, force: !!(opt && opt.force) });
      const b = r && r.data && r.data.builds;
      return b && typeof b === 'object' ? b : {};
    } catch (e) { return {}; }
  }
  /* глави, видалені в програмі на ПК (цей файл пише тільки ПК): { id глави: {at, title} }. Телефон прибирає їх у себе */
  async function deletedChapterIds() {
    if (sessionStatus() !== 'ok') return new Set();
    try {
      const r = await readJson('chapters/deleted.json', { ttl: 45000 });
      const d = r && r.data && r.data.deleted;
      return new Set(d && typeof d === 'object' ? Object.keys(d) : []);
    } catch (e) { return new Set(); }
  }
  /* глави, видалені на цьому телефоні: { id глави: коли }. Без цього глава, видалена без інтернету чи без входу в Google,
     поверталася б зі старого списку в Drive. Пам’ятаємо останні 500 (id глав не повторюються).
     З 2.10.4 цей перелік лежить і в самому списку в Drive (deleted): глава, видалена на одному телефоні, зникає й на інших */
  const MYDEL = 'cs_ch_del', KEEP_MYDEL = 500;
  const myDeleted = () => { try { const d = JSON.parse(lsGet(MYDEL)); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; } catch (e) { return {}; } };
  function rememberDeleted(more) {
    const d = Object.assign(myDeleted(), more);
    const keep = Object.fromEntries(Object.keys(d).sort((a, b) => (d[a] || 0) - (d[b] || 0)).slice(-KEEP_MYDEL).map(k => [k, d[k]]));
    lsSet(MYDEL, JSON.stringify(keep));
    return keep;
  }
  const stripChapterBlobs = ch => {
    const clean = Object.assign({}, ch);
    clean.days = (ch.days || []).map(d => ({
      date: d.date,
      entries: (d.entries || []).map(e => Object.assign({}, e, {
        media: (e.media || []).map(m => {
          const c = Object.assign({}, m);
          delete c.blob;
          delete c.poster;  // обкладинки від телефона (data:…) у Drive не шлемо: список глав відправляється при кожному оновленні
          return c;
        })
      }))
    }));
    return clean;
  };
  /* Список розділів у Drive спільний для всіх пристроїв людини (2.10.4). Раніше телефон при кожному оновленні просто записував туди
     свій список. Новий телефон (або значок на екрані «Додому»: його памʼять окрема від Safari) своїх розділів ще не має, тож він
     стирав з Drive усі розділи, створені на іншому. Тепер спершу читаємо, що вже є в Drive, і додаємо це до свого.
     Не прочитали (немає звʼязку, список прийшов не весь) — нічого не надсилаємо */
  const CHLIST = 'chapters/mobile_chapters.json';
  const listOf = j => ({ chapters: j && Array.isArray(j.chapters) ? j.chapters : null,  // null — списку в Drive ще немає
    deleted: j && j.deleted && typeof j.deleted === 'object' && !Array.isArray(j.deleted) ? j.deleted : {} });
  async function driveList() {  // саме те, що лежить у Drive зараз, без збереженої копії
    const f = await findFile(CHLIST);
    if (!f) return Object.assign({ id: null, data: null }, listOf(null));
    const b = await (await gfetch(`${API}/files/${f.id}?alt=media`)).blob();
    if (f.size != null && b.size !== Number(f.size)) throw new CloudError('offline');  // звʼязок обірвався посередині
    let data = null;
    try { data = JSON.parse(await b.text()); } catch (e) {}  // зіпсований файл однаково ніхто не прочитає: запишемо новий
    return Object.assign({ id: f.id, data }, listOf(data));
  }
  // у памʼяті телефона міняємо розділ, лише якщо його тим часом не зберегли по-новому й не видалили (was — яким ми його бачили)
  const putChapter = (c, was) => tx('chapters', 'readwrite', s => {
    const q = s.get(c.id);
    q.onsuccess = () => { const cur = q.result; if (was ? cur && cur.updated === was.updated : !cur) s.put(c); };
    return q;
  }).catch(() => {});
  // розділи з Drive, яких на цьому пристрої немає або які новіші за тутешні. Картинок у списку немає, вони — в самих записах
  async function takeChapters(remote, byId, dead) {
    for (const rc of remote || []) {
      if (!rc || !rc.id || dead(rc)) continue;
      const lc = byId.get(rc.id);
      if (!lc || ((rc.updated || rc.created || 0) > (lc.updated || lc.created || 0) && lc.syncState !== 'pending')) {
        const merged = Object.assign({}, rc, { source: 'local', syncState: 'synced' });
        byId.set(rc.id, merged);
        await putChapter(merged, lc);
      }
    }
  }
  let chSyncP = null;
  async function syncChaptersToDrive() {
    if (sessionStatus() !== 'ok' || !st.online) return { ok: false, reason: 'offline' };
    if (chSyncP) return chSyncP;
    chSyncP = (async () => {
      try {
        const drive = await driveList(), gone = await deletedChapterIds(), mine = rememberDeleted(drive.deleted);
        const dead = c => gone.has(c.id) || !!mine[c.id];
        let local = await tx('chapters', 'readonly', s => s.getAll()).then(a => a || []);
        if (local.some(dead)) {  // главу видалили на ПК, тут або на іншому телефоні: прибираємо її, щоб не повернути в Drive
          for (const c of local) if (dead(c)) await tx('chapters', 'readwrite', s => s.delete(c.id)).catch(() => {});
          local = local.filter(c => !dead(c));
        }
        const byId = new Map(local.map(c => [c.id, c]));
        await takeChapters(drive.chapters, byId, dead);
        local = [...byId.values()].sort((a, b) => a.id < b.id ? -1 : 1);
        const chapters = local.map(c => Object.assign(stripChapterBlobs(c), { syncState: 'synced', syncError: '' }));
        // у Drive вже те саме (або ще немає чого записати) — не надсилаємо
        if (drive.chapters ? JSON.stringify(chapters) !== JSON.stringify(drive.chapters) || Object.keys(mine).some(id => !drive.deleted[id]) : chapters.length) {
          const payload = JSON.stringify({ updated: o.now(), chapters, deleted: mine });
          const blob = new Blob([payload], { type: 'application/json' });
          const ur = await upload(['chapters'], 'mobile_chapters.json', blob, 'application/json');
          drive.data = JSON.parse(payload); drive.id = null; try { drive.id = (await ur.json()).id || null; } catch (e) {}
        }
        // збережена копія списку — та, що зараз у Drive: інакше щойно видалена глава поверталася б зі старої копії
        await tx('docs', 'readwrite', s => s.put({ data: drive.data, fileId: drive.id, t: o.now() }, CHLIST)).catch(() => {});
        for (const ch of local) if (ch.syncState !== 'synced') await putChapter(Object.assign({}, ch, { syncState: 'synced', syncError: '' }), ch);
        return { ok: true, count: local.length };
      } catch (e) {
        const reason = e && e.code === 'full' ? 'full' : (e && e.code === 'auth' ? 'auth' : 'error');
        return { ok: false, reason, error: e && e.message };
      }
    })().finally(() => { chSyncP = null; });
    return chSyncP;
  }
  async function listLocalChapters() {
    const gone = await deletedChapterIds();
    let remote = listOf(null);
    if (sessionStatus() === 'ok' && st.online) { try { remote = listOf((await readJson(CHLIST, { ttl: 45000 })).data); } catch (e) {} }
    const mine = rememberDeleted(remote.deleted);  // видалені на цьому телефоні й на інших; gone — видалені на ПК
    const dead = c => gone.has(c.id) || !!mine[c.id];
    const local = await tx('chapters', 'readonly', s => s.getAll()).then(a => a || []);
    const byId = new Map();
    let dropped = false;
    for (const c of local) {
      if (dead(c)) { dropped = true; await tx('chapters', 'readwrite', s => s.delete(c.id)).catch(() => {}); continue; }
      byId.set(c.id, c);
    }
    if ((remote.chapters || []).some(rc => rc && mine[rc.id] && !gone.has(rc.id))) dropped = true;  // видалена тут, а в Drive ще старий список: не повертаємо, а оновлюємо список
    await takeChapters(remote.chapters, byId, dead);
    if (dropped) syncChaptersToDrive().catch(() => {});  // список у Drive — без видалених глав
    return Array.from(byId.values()).sort((x, y) => (y.created || 0) - (x.created || 0));
  }
  /* (2.13.2) Файлів, які телефон ще не надіслав, у сам розділ не кладемо: вони лежать у записі, і розділ бере їх звідти (chBare, chFresh).
     Інакше відео займало б місце в телефоні двічі, а очищений файл, складений із кусків, Safari ще й зберіг би в кілька разів більшим
     (див. clean-media.js). Маленька копія фото (small) важить мало, вона лишається */
  const leanChapter = ch => Object.assign({}, ch, { days: (ch.days || []).map(d => Object.assign({}, d, {
    entries: (d.entries || []).map(e => Object.assign({}, e, { media: (e.media || []).map(m => {
      if (!m.blob || m.small) return m;
      const c = Object.assign({}, m); delete c.blob; return c;
    }) })) })) });
  // stored() — розділ уже збережено на цьому пристрої; далі ще відправка в Google Drive (2.20.0)
  async function saveLocalChapter(ch, stored) {
    const rec = Object.assign(leanChapter(ch), { updated: o.now(), source: 'local', syncState: 'pending', syncError: '' });
    await tx('chapters', 'readwrite', s => s.put(rec));
    if (typeof stored === 'function') stored(rec);
    if (sessionStatus() === 'ok' && st.online) {
      if (chSyncP) await chSyncP.catch(() => {});  // відправка, що вже йде, могла взяти список ще без цієї глави
      const sr = await syncChaptersToDrive();
      if (sr.ok) {
        rec.syncState = 'synced';
      } else {
        rec.syncState = sr.reason === 'full' ? 'quota_full' : 'pending';
        rec.syncError = sr.error || '';
        await putChapter(rec, rec);
      }
      return { saved: true, synced: sr.ok, syncReason: sr.reason || '', chapter: rec };
    }
    return { saved: true, synced: false, syncReason: 'offline', chapter: rec };
  }
  async function deleteLocalChapter(id) {
    rememberDeleted({ [id]: o.now() });  // спершу запам’ятовуємо: тоді стара копія списку в Drive її не поверне
    await tx('chapters', 'readwrite', s => s.delete(id));
    if (sessionStatus() === 'ok' && st.online) {
      if (chSyncP) await chSyncP.catch(() => {});  // відправка, що вже йде, могла взяти список ще з цією главою
      await syncChaptersToDrive().catch(() => {});
    }
  }

  /* --- посилання на розділ (2.10.0): розділ відкривається в браузері за посиланням, без входу в Google.
     Сторінка розділу лежить у chapters/links/<id розділу>.json; до неї й до копій її фото, відео та голосових телефон відкриває
     доступ «усім, у кого є посилання». Читає їх помічник посилань (functions/), а сторінка в читача отримує лише коди (2.14.0).
     chapters/links.json — які розділи відкрито за посиланням і до яких саме файлів відкрито доступ: щоб потім закрити саме їх.
     Цей список пише лише телефон (застосунок); програма на ПК його не чіпає --- */
  const LINKS = 'chapters/links.json';
  const linkName = id => (String(id || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || 'chapter') + '.json';
  async function pool(items, n, fn) {
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
  }
  // шляхи файлів у Drive → {id, name, size, mimeType}: кожну папку переглядаємо один раз, а не кожен файл окремо
  async function linkFiles(paths, onProgress) {
    const byDir = new Map();
    for (const p of new Set((paths || []).filter(Boolean))) {
      const [d, name] = split(p), k = d.join('/');
      if (!byDir.has(k)) byDir.set(k, { d, names: new Set() });
      byDir.get(k).names.add(name);
    }
    const out = new Map(), groups = [...byDir.values()];
    let done = 0;
    await pool(groups, 4, async ({ d, names }) => {
      const files = await viaDirs(async () => { const id = await dirId(d, false); return id ? list(id) : []; });
      for (const f of files) { const p = d.concat(f.name).join('/'); if (names.has(f.name) && !out.has(p)) out.set(p, f); }
      if (onProgress) onProgress(++done, groups.length);
    });
    // (2.18.1) застосунок саме розкладає записи по днях: файл уже переїхав із transit/, а розділ ще пам’ятає, де він був. Шукаємо за номером,
    // інакше посилання до наступного оновлення лишилося б без цього файлу
    if (!st.pc) await pool([...new Set(paths || [])].filter(p => /^transit\//.test(p) && !out.has(p)), 4, async p => {
      const m = /^([\w-]+)(\.\w+)?$/.exec(p.slice(8)); if (!m) return;
      const q = `name='${m[1]}.full${m[2] || '.bin'}' and trashed=false`, f = ((await (await gfetch(`${API}/files?` + qs({ q, fields: 'files(id,name,size,mimeType)', orderBy: 'createdTime', pageSize: 5 }))).json()).files || [])[0];
      if (f) out.set(p, f);
    });
    return out;
  }
  // відкрити (open = true) чи закрити доступ «усім, у кого є посилання». Повертає id файлів, з якими не вийшло
  const ANYONE = JSON.stringify({ role: 'reader', type: 'anyone', allowFileDiscovery: false });
  async function linkAccess(ids, open, onProgress) {
    const failed = [], todo = [...new Set((ids || []).filter(Boolean))];
    let done = 0;
    await pool(todo, 4, async id => {
      for (let n = 0; ; n++) {
        try {
          if (open) await gfetch(`${API}/files/${encodeURIComponent(id)}/permissions?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ANYONE });
          else await gfetch(`${API}/files/${encodeURIComponent(id)}/permissions/anyoneWithLink`, { method: 'DELETE' });
          break;
        } catch (e) {
          if (!open && e.code === 'notfound') break;  // доступ уже закрито або файлу вже немає
          if (e.code === 'offline' || e.code === 'auth') throw e;
          if (e.code === 'rate' && n < 3) { await sleep(3000 * (n + 1)); continue; }
          failed.push(id); break;
        }
      }
      if (onProgress) onProgress(++done, todo.length);
    });
    return failed;
  }
  const newId = async r => {
    let j = null; try { j = await r.json(); } catch (e) {}
    if (!j || !j.id) throw new CloudError('error', 'Google не повернув файл розділу.');
    return j.id;
  };
  // сторінка розділу за посиланням: та сама назва файлу — той самий файл (і та сама адреса посилання), лише новий вміст.
  // card — для превʼю в месенджерах (2.11.0): { t: назва, d: дати, p: id картинки, v: її мітка }. Лежить в описі файлу: помічник
  // (functions/c) читає лише його, а не всю сторінку
  async function putLink(chId, doc, card) {
    const extra = card ? { description: JSON.stringify(Object.assign({ chapters: 1 }, card)) } : null;
    return newId(await upload(['chapters', 'links'], linkName(chId), new Blob([JSON.stringify(doc)], { type: 'application/json' }), 'application/json', null, null, extra));
  }
  // картинка превʼю (2.11.0): <id розділу>.<мітка>.jpg поруч зі сторінкою. Нова картинка — новий файл, тож старої ніхто не покаже з кешу
  const cardName = (chId, v) => linkName(chId).replace(/json$/, v + '.jpg');
  const putCard = async (chId, v, blob) => newId(await upload(['chapters', 'links'], cardName(chId, v), blob, 'image/jpeg'));
  /* чиста копія документа для читачів посилання (2.23.0, pdf-clean.js): лежить поруч зі сторінками розділів. Назву дає номер файлу запису, тож усі
     посилання з тим самим документом мають одну копію */
  const docPath = id => `chapters/links/doc-${String(id || '').replace(/[^\w-]/g, '_').slice(0, 120)}.pdf`;
  const putLinkDoc = async (id, blob) => newId(await upload(['chapters', 'links'], split(docPath(id))[1], blob, 'application/pdf'));
  // прибрати картинки превʼю розділу, крім keep (id): шукаємо за назвою, тож зникають і ті, які не встигли потрапити до запису
  async function dropCards(chId, keep) {
    const pre = cardName(chId, '').slice(0, -4);  // «<id розділу>.»: крапок у самому id немає (linkName)
    const files = await viaDirs(async () => { const d = await dirId(['chapters', 'links'], false); return d ? list(d) : []; });
    for (const f of files) if (f.id !== keep && f.name.startsWith(pre) && f.name.endsWith('.jpg')) await dropLink(f.id);
  }
  // видалити сторінку розділу: посилання одразу перестає відкриватися
  async function dropLink(fileId) {
    if (!fileId) return;
    try { await gfetch(`${API}/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' }); }
    catch (e) { if (e.code !== 'notfound') throw e; }
  }
  async function getLinks(force) {
    const r = await readJson(LINKS, { ttl: 60000, force: !!force });
    const l = r && r.data && r.data.links;
    return l && typeof l === 'object' && !Array.isArray(l) ? l : {};
  }
  // змінює запис одного розділу (rec = null — прибрати); записи йдуть по черзі, щоб одночасні зміни не затерли одна одну
  let linksLock = Promise.resolve();
  function setLink(chId, rec) {
    const run = linksLock.then(async () => {
      const links = await getLinks(true);
      if (rec) links[chId] = rec; else delete links[chId];
      const payload = JSON.stringify({ updated: o.now(), links });
      const ur = await upload(['chapters'], 'links.json', new Blob([payload], { type: 'application/json' }), 'application/json');
      let fid = null; try { fid = (await ur.json()).id || null; } catch (e) {}
      await tx('docs', 'readwrite', s => s.put({ data: JSON.parse(payload), fileId: fid, t: o.now() }, LINKS)).catch(() => {});
      return links;
    });
    linksLock = run.catch(() => {});
    return run;
  }
  // посилання з програми на ПК (версія 3.7) записані в chapters/pc_links.json — його пише лише програма. Телефон тільки читає
  // звідти, до яких файлів відкрито доступ, щоб, закриваючи своє посилання, не закрити файли посилань із ПК (2.10.1)
  async function pcLinkFiles() {
    const r = await readJson('chapters/pc_links.json', { force: true });
    const l = r && r.data && r.data.links, out = new Set();
    if (l && typeof l === 'object' && !Array.isArray(l)) for (const v of Object.values(l)) if (v && Array.isArray(v.files)) v.files.forEach(id => id && out.add(id));
    return out;
  }

  /* --- підтвердження від ПК: запис «надіслано» зникає, коли ПК обробив його й оновив день --- */
  function acked(p, docs) {
    const doc = docs[p.date];
    const find = (d, id) => (((docs[d] || {}).entries) || []).find(e => e.id === id);
    if (p.op === 'add') { if (!doc) return false; const e = find(p.date, p.id); return !!e && !e.deleted; }
    if (p.op === 'edit') { if (!doc) return false; const e = find(p.date, p.id); return !!e && !e.deleted && e.updated_at >= p.updated_at; }
    if (p.op === 'delete') { if (!doc) return false; const e = find(p.date, p.id); return !e || !!e.deleted; }
    if (p.op === 'move') {
      if (!docs[p.date] || !docs[p.to]) return false;
      const src = find(p.date, p.id), dst = find(p.to, p.id);
      return (!src || !!src.deleted) && (!!dst && !dst.deleted);
    }
    return false;
  }
  /* Коли програма на ПК уперше вивантажила архів у цей Drive (вона пише manifest.json). 0 — ще жодного разу: людина поки
     працює лише з телефона, і записи спокійно чекають у Drive. null — перевірити не вдалося (немає зв’язку) */
  async function pcSince(force) {
    try {
      // (2.10.3) раз на 5 хвилин, а не на годину: так телефон швидко бачить, що програма на ПК підключилась чи змінила режим
      const r = await readJson('manifest.json', { ttl: 300000, force: !!force });
      if (r.stale) return null;
      const since = r.data ? Date.parse(r.data.created || '') || 1 : 0;
      lsSet(PCKEY, since ? '1' : '0'); if (st.pc !== !!since) set({ pc: !!since });
      // (2.10.2) де програма на ПК зберігає оригінали: у Google Drive вона не збирає повних версій глав — відео й так там
      const drv = !!(r.data && r.data.originals === 'drive');
      lsSet(PDKEY, drv ? '1' : '0'); if (st.pcDrive !== drv) set({ pcDrive: drv });
      const max = (r.data && +r.data.max) || MAX_FILE; lsSet(PMKEY, max); if (st.pcMax !== max) set({ pcMax: max });
      return since;
    } catch (e) { return null; }
  }
  // найважчий файл, який можна надіслати (2.25.0): без програми на ПК межа наша, з нею — скільки бере вона
  const maxOf = kind => kind !== 'video' ? MAX_FILE : st.pc === false ? MAX_VIDEO : Math.min(MAX_VIDEO, st.pcMax);
  const AGED = 'ПК не обробив запис за 45 днів.';
  const isAged = x => x.state === 'failed' && !!x.sentAt && (!!x.aged || x.error === AGED);
  async function refreshAcks() {
    const all = await allOps(), sent = all.filter(x => x.state === 'sent' || isAged(x)); if (!sent.length) return;
    const dates = new Set(); sent.forEach(x => { dates.add(x.op.date); if (x.op.to) dates.add(x.op.to); });
    const docs = {};
    for (const d of dates) { try { const r = await readJson(dayPath(d), { force: true }); if (r.stale) return; docs[d] = r.data; } catch (e) { return; } }
    const since = await pcSince(); if (since == null) return;
    const open = new Set();  // записи, у яких є ще не підтверджена дія (2.5.0)
    for (const x of all) {
      if (!(x.state === 'sent' || isAged(x))) { open.add(x.op.id); continue; }
      // видалення й перенесення не підтверджуємо, поки не підтверджена попередня дія з тим самим записом: «запису немає
      // в дні» буває й тоді, коли ПК його ще не створив. Коли ПК забере обидві дії, їх разом прибере ackProcessed
      if (acked(x.op, docs) && !((x.op.op === 'delete' || x.op.op === 'move') && open.has(x.op.id))) { await delOp(x.opid); continue; }
      open.add(x.op.id);
      // 45 днів рахуємо від відправки, але не раніше, ніж ПК уперше підключився: до того запис чекає на ПК скільки завгодно.
      // Дію, яку ПК уже забрав з inbox/ (goneAt), не вважаємо простроченою: про неї дбає ackProcessed
      const late = since > 0 && !!x.sentAt && !x.goneAt && o.now() - Math.max(x.sentAt, since) > 45 * DAY;
      if (late && x.state === 'sent') { x.state = 'failed'; x.aged = true; x.error = AGED; await putOp(x); }
      else if (!late && x.state === 'failed') { x.state = 'sent'; x.aged = false; x.error = ''; await putOp(x); }  // помилку поставила стара версія, поки ПК ще не було
    }
    await countOps();
  }
  /* Дія вже оброблена ПК (її файлу немає в inbox/), а в днях її не видно (2.5.0). Так буває, коли запис потім видалили
     або перенесли, на цьому чи на іншому пристрої, і ПК застосував обидві дії разом. Без цього стара дія лишалася б у черзі:
     видалений запис повертався б на екран, а через 45 днів з’являлася б хибна помилка. Прибираємо таку дію, коли:
     • ПК обробив видалення цього запису (своє чи з іншого пристрою) або перенесення, і запис уже видно на новому дні;
     • або ПК після того заново зібрав цей день (зміну помічаємо за підписом дня): тоді день уже показує, чим скінчилась
       ця дія, навіть якщо ПК її не застосував (наприклад, на ПК запис змінили пізніше);
     • або минуло 45 днів від відправки.
     Якщо ПК забрав дію, але днів ще не оновив (наприклад, комп’ютер вимкнули посеред синхронізації), дія лишається */
  async function ackProcessed(info) {
    const { names, listedAt, gone } = info, all = await allOps();
    const sentX = x => (x.state === 'sent' || isAged(x)) && !!x.sentAt && x.sentAt < listedAt;
    const delIds = new Set(gone.filter(p => p.op === 'delete').map(p => p.id));
    const movTo = new Map(gone.filter(p => p.op === 'move').map(p => [p.id, p.to]));
    for (const x of all) if (sentX(x) && !names.has(x.opid)) { if (x.op.op === 'delete') delIds.add(x.op.id); else if (x.op.op === 'move') movTo.set(x.op.id, x.op.to); }
    const docs = {}, day = async d => d in docs ? docs[d] : (docs[d] = await readJson(dayPath(d), { force: true }).then(r => r.stale ? undefined : r.data, () => undefined));
    const live = (doc, id) => !!doc && (doc.entries || []).some(e => e.id === id && !e.deleted);
    const sig = doc => doc ? (doc.entries || []).map(e => e.id + ':' + (e.updated_at || '') + ':' + (e.deleted ? 1 : 0)).join(',') : '-';
    let changed = false;
    for (const x of all) {
      if (!sentX(x)) continue;
      if (names.has(x.opid)) { if (x.goneAt) { x.goneAt = 0; x.goneSig = null; await putOp(x); } continue; }  // ще чекає в inbox/
      const p = x.op;
      let drop = delIds.has(p.id);
      if (!drop && movTo.has(p.id)) drop = live(await day(movTo.get(p.id)), p.id);
      if (!drop) {
        const d = await day(p.op === 'move' ? p.to : p.date); if (d === undefined) continue;  // немає зв’язку: наступного разу
        const s = sig(d);
        if (!x.goneAt) { x.goneAt = o.now(); x.goneSig = s; await putOp(x); continue; }
        drop = s !== x.goneSig || o.now() - x.sentAt > 45 * DAY;
      }
      if (drop) { await delOp(x.opid); changed = true; }
    }
    if (changed) await countOps();
  }
  // (2.18.0) у календарі в дня стало інше число записів — отже, його щойно змінив інший пристрій: збережену копію цього дня вважаємо старою
  const agedDays = (was, now) => {
    const days = was && now ? [...new Set([...Object.keys(was), ...Object.keys(now)])].filter(d => was[d] !== now[d]) : []; if (!days.length) return null;
    return tx('docs', 'readwrite', s => { for (const p of days.map(dayPath)) { const q = s.get(p); q.onsuccess = () => { if (q.result && q.result.t) s.put(Object.assign({}, q.result, { t: 0 }), p); }; } });
  };
  let refreshing = null;
  function refresh() {  // оновити календар і підтвердження; викликати при відкритті й поверненні в застосунок
    if (refreshing) return refreshing;
    refreshing = (async () => {
      if (sessionStatus() === 'signed_out') return;
      set({ busy: true });
      try { const was = await tx('docs', 'readonly', s => s.get('calendar.json')), r = await readJson('calendar.json', { force: true }); await agedDays(was && was.data, r.data); await refreshAcks();
        const rinfo = await refreshRemote().catch(() => null); if (rinfo) await ackProcessed(rinfo).catch(() => {});
        if (covers) covers.refresh().catch(() => {});
        pcSince().then(tidy).catch(() => {}); refreshQuota().catch(() => {}); syncChaptersToDrive().catch(() => {}); slimSent(); cleanSent(); set({ syncedAt: o.now(), error: null, folder: 'ok' }); return r.data; }
      catch (e) { setErr(e); throw e; } finally { set({ busy: false }); refreshing = null; }
    })();
    return refreshing;
  }

  /* --- створення записів і змін (лише inbox/ і transit/) --- */
  const dev = async () => { let d = await kvGet('device'); if (!d) { d = 'phone-' + uuid(o.crypto).slice(0, 6); await kvSet('device', d); } return d; };
  async function toJpeg(file) {
    const bmp = await createImageBitmap(file), c = o.doc.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0);
    return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('toBlob')), 'image/jpeg', 0.92));
  }
  // (2.13.0) прибрати з файлу місце зйомки, модель телефона й решту службових даних. Картинку і звук не змінюємо, документи не чіпаємо.
  // cl: 1 — файл чистий, 2 — розібрати не вдалося, лишився як є (запис важливіший), 0 — такі файли не чистимо
  async function cleanOf(blob, kind) {
    if (!o.cleaner || kind === 'file') return { blob, parts: null, geo: null, date: '', changed: false, cl: 0 };
    const c = await o.cleaner.clean(blob); return Object.assign(c, { cl: c.ok ? 1 : 2 });
  }
  async function prep(file, i, stamp, way) {
    let name = String(file.name || '').trim(), type = file.type || '';
    const c = await cleanOf(file, classify(name, type)); let blob = file, parts = c.parts, out = c.blob, cl = c.cl;  // out — що піде в Google Drive
    if (['.heic', '.heif'].includes(extOf(name)) || /hei[cf]/i.test(type)) {
      try {
        const j = await toJpeg(file); blob = out = c.date ? await o.cleaner.dated(j, c.date) : j; parts = null; cl = 1;  // дату зйомки переносимо у новий файл
        name = (name.replace(/\.[^.]+$/, '') || 'photo') + '.jpg'; type = 'image/jpeg';
      } catch (e) {}
    }
    const kind = classify(name, type);
    if (!name || /^(image|photo|video|blob|file|audio)\.\w+$/i.test(name)) name = `${kind === 'image' ? 'photo' : kind}_${stamp.replace(/:/g, '-')}_${i}${extOf(name) || (kind === 'image' ? '.jpg' : '')}`;
    if (kind === 'file' && /^application\/(x-)?pdf$/i.test(type) && !/\.pdf$/i.test(name)) name += '.pdf';  // документ PDF упізнаємо далі за назвою (2.23.0)
    // (2.25.0) завелике відео: копію зробимо перед самою відправкою (goods). SHA-256 важчого за MAX_FILE не рахуємо: це довго, а бере його лише
    // програма, якій досить того, що порахував сам Google
    const big = kind === 'video' && out.size > MAX_FILE, good = big && way !== 'orig' ? 1 : 0;
    if (out.size > (good ? MAX_VIDEO : maxOf(kind))) throw new CloudError('toobig', kind === 'video' ? `Відео «${name}» завелике (максимум ${good || maxOf(kind) === MAX_VIDEO ? '4 ГБ' : '200 МБ'}).` : `Файл «${name}» завеликий (максимум 200 МБ).`);
    return { blob, parts, name, kind, mime: type || 'application/octet-stream', size: out.size, sha: big ? '' : await sha256Blob(out, o.crypto), geo: c.geo, cl, good };
  }
  async function enqueue(op, files, extra) {
    const x = Object.assign({ opid: op.opid, op, state: 'queued', created: o.now(), tries: 0, files: files || [], error: '' }, extra || {});
    try { await putOp(x); } catch (e) { throw e && e.name === 'QuotaExceededError' ? new CloudError('phonefull', 'На цьому пристрої замало місця, щоб підготувати такий файл. Звільни трохи й спробуй ще раз.') : e; }
    await countOps(); flush().catch(() => {}); return x;
  }
  /* saveEntry({date, text, files:[File], type, private, posters, covers, lengths, docs, ways}) — тип запису обирає людина (2.6.0):
     - без файлів: нотатка (просто текст);
     - один файл: «Замітка» — файл із підписом і позначкою style: 'note'. Так само голосове чи кружечок із текстом;
     - «Публікація» (допис, kind 'post'): type 'post' з одним фото чи відео (не кружечком) або будь-які два файли й більше.
       Показується одним цілим: фото й відео, під ними текст, під ним голосове.
     Позначка style потрібна, щоб відрізнити нову замітку з довгим підписом від старих записів: у них тип вгадуємо за довжиною підпису.
     posters — Map(File → data:image/…): обкладинки відео, які зробив телефон. Вони йдуть разом із записом в inbox/ (ПК це поле пропускає).
     covers — Map(File → Blob): той самий кадр відео, але чіткий, на весь екран; lengths — Map(File → секунди): довжина голосового (2.18.0).
     docs — Map(File → { pages, w, h, blob }): документ PDF: скільки сторінок і обкладинка, тобто перша сторінка (2.23.0). У posters і covers — вона ж.
     ways — Map(File → 'orig'): завелике відео, яке людина хоче надіслати саме оригіналом, а не хорошою копією (2.25.0).
     own — Map(File → Blob): своя обкладинка відео (2.27.0, covers.js); у сам запис вона не йде.
     Файли йдуть уже без службових даних (prep), а місце зйомки — полем geo в самому записі: його бачить лише власник архіву (2.13.0).
     Дата з файлу (useFileDate) прибрана в 2.6.0: запис іде в день, обраний у вікні */
  async function saveEntry(a) {
    const posterOf = f => { const u = a.posters && typeof a.posters.get === 'function' ? a.posters.get(f) : null; return typeof u === 'string' && u.length <= 300000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u) ? u : null; };
    const now = new Date(o.now()), device = await dev(), text = String(a.text || '').trim().slice(0, 20000), list = a.files || [];
    if (!text && !list.length) throw new CloudError('error', 'Додай текст або файл.');
    const mk = (date, extra) => Object.assign({ opid: uuid(o.crypto), op: 'add', id: uuid(o.crypto), date, time: hmsOf(now), updated_at: isoZ(o.now()), device, private: !!a.private }, extra);
    const prepared = []; let i = 0;
    for (const f of list) {
      const of = m => m && typeof m.get === 'function' ? m.get(f) : null, pr = await prep(f, ++i, hmsOf(now), of(a.ways));
      if (pr.kind === 'file') pr.doc = of(a.docs) || null;
      if (pr.kind === 'video' || pr.doc) { pr.poster = posterOf(f); pr.cover = selfKept() ? of(a.covers) || null : null; }
      if (pr.kind === 'audio' && of(a.lengths) > 0) pr.duration = Math.round(of(a.lengths) * 10) / 10;
      prepared.push(pr);
    }
    const visual = prepared.length === 1 && (prepared[0].kind === 'image' || prepared[0].kind === 'video') && !/^circle_/i.test(prepared[0].name);
    const asPost = prepared.length > 1 || (visual && a.type === 'post');
    const op = !prepared.length ? mk(a.date, { kind: 'note', text })
      : asPost ? mk(a.date, { kind: 'post', text })
      : mk(a.date, { kind: prepared[0].kind, caption: text, style: 'note' });
    const files = prepared.map((p, n) => {
      const mid = asPost ? `${op.id}-${n + 1}` : op.id, tn = `${mid}${extOf(p.name)}`;
      return Object.assign({ mid, name: p.name, kind: p.kind, mime: p.mime, size: p.size, sha: p.sha, blob: p.blob, parts: p.parts, transitName: tn, done: false, cl: p.cl, cover: p.cover || null }, p.good ? { good: 1 } : {});
    });
    op.media = files.map((f, n) => Object.assign({ id: f.mid, name: f.name, kind: f.kind, size: f.size, sha: f.sha, transit: 'transit/' + f.transitName }, prepared[n].poster ? { poster: prepared[n].poster } : {},
      prepared[n].duration ? { duration: prepared[n].duration } : {}, prepared[n].doc ? { pages: prepared[n].doc.pages, w: prepared[n].doc.w, h: prepared[n].doc.h } : {},
      prepared[n].geo ? { geo: prepared[n].geo } : {}, f.cl ? { cl: f.cl } : {}));
    for (const f of files) if (f.kind !== 'image') keepNear(f.mid, f.blob);
    // програма на ПК обкладинки з запису не бере: пам’ятаємо її тут, щоб картка документа на цьому телефоні лишилася з обкладинкою
    prepared.forEach((p, n) => { if (p.doc && p.doc.blob) keepDoc(files[n].mid, p.doc.blob, { pages: p.doc.pages, w: p.doc.w, h: p.doc.h }); });
    // своя обкладинка стає на місце ще до запису: тоді на екрані він одразу з нею. Не вийшла — запис важливіший
    if (covers && a.own) for (const [n, f] of list.entries()) { const b = prepared[n].kind === 'video' && a.own.get(f); if (b) await covers.put(files[n].mid, b).catch(() => {}); }
    const x = await enqueue(op, files);
    return [x.op.id];
  }
  const base = (entry, p) => Object.assign({ opid: uuid(o.crypto), id: entry.id, date: entry.date, kind: entry.kind, updated_at: isoZ(o.now()), device: '' }, p);
  async function editEntry(entry, patch) {
    const op = base(entry, { op: 'edit', device: await dev() });
    if (patch.text != null) { if (entry.kind === 'note' || entry.kind === 'post') op.text = String(patch.text).slice(0, 20000); else op.caption = String(patch.text).slice(0, 5000); }
    if ('private' in patch) op.private = !!patch.private;
    return enqueue(op, []);
  }
  // своя обкладинка видаленого відео: там, де архів веде комп’ютер, про неї дбає він. Стоїть відео в розділі — лишається і вона
  const bareCovers = async ids => { if (covers && st.pc === false) for (const id of ids) if (covers.of(id) && !(await inChapters(id))) await covers.drop(id); };
  async function deleteEntry(entry) { bareCovers((entry.media || []).map(m => m.id)).catch(() => {}); (entry.media || []).forEach(m => near.delete(m.id)); return enqueue(base(entry, { op: 'delete', device: await dev() }), []); }
  async function moveEntry(entry, to) { return enqueue(base(entry, { op: 'move', to, device: await dev() }), [], { snap: Object.assign({}, entry, { media: (entry.media || []).map(m => Object.assign({}, m, { blob: null })) }) }); }

  // запис, який чекав відправки ще зі старої версії (до 2.13.0): чистимо файл перед самою відправкою
  async function cleanQueued(x, f) {
    const m = (x.op.media || []).find(z => z.id === f.mid);
    if (!o.cleaner || f.cl != null || !m || !f.blob) return;
    const c = await cleanOf(f.blob, f.kind); f.cl = c.cl;
    if (c.changed) { Object.assign(f, { parts: c.parts, size: c.blob.size, sha: await sha256Blob(c.blob, o.crypto), uploadUrl: null }); Object.assign(m, { size: f.size, sha: f.sha }); }
    if (c.geo) m.geo = c.geo;
    if (c.cl) m.cl = c.cl;
    await putOp(Object.assign({}, x, { state: 'queued' }));  // стан відправки — окремо, у kv 'up'
  }

  /* --- відправка черги: спершу файли в transit/, потім сама дія в inbox/ (ПК не побачить дію без файлів) --- */
  let flushing = null;
  const idIn = async r => { try { const j = await r.json(); return j && typeof j.id === 'string' ? j.id : ''; } catch (e) { return ''; } };
  const dropped = new Set();  // записи, які людина прибрала з черги, поки цей застосунок відкритий (2.13.1)
  /* Запис прибрали з черги, коли частина його файлів уже лежала в Google Drive: вони нікому не потрібні, тож видаляємо. Якщо ж запис насправді дійшов
     (загубилася лише відповідь), нічого не чіпаємо: він або ще чекає в inbox/, або вже стоїть на своєму дні. Копії шукаємо в папці дня за номером
     файлу. Немає зв’язку — пам’ятаємо в kv 'up' (gone) і приберемо наступного разу (2.19.0) */
  async function forget(x) {
    const mids = x.files.map(f => f.mid), [y, m, d] = x.op.date.split('-'), bye = f => gfetch(`${API}/files/${f.id}`, { method: 'DELETE' }).catch(e => { if (e.code !== 'notfound') throw e; });
    try {
      if (x.files.length && !(await findFile(`inbox/${x.opid}.json`))) {
        const day = selfKept() ? await readJson(`days/${y}/${x.op.date}.json`, { force: true }) : {}; if (day.stale) throw day.error;
        if (!((day.data && day.data.entries) || []).some(e => e.id === x.op.id)) {
          for (const f of x.files) { const t = f.transitName && await findFile('transit/' + f.transitName); if (t) await bye(t); }
          const dir = selfKept() ? await dirId(['media', y, m, d], false) : null; if (dir) for (const f of await list(dir)) if (mids.some(id => f.name.startsWith(id + '.'))) await bye(f);
        }
      }
    } catch (e) { if (['offline', 'auth', 'rate'].includes(e.code)) return; }
    await setUp(x.opid, null).catch(() => {});
  }
  const leftovers = async () => { for (const u of Object.values((await kvGet('up').catch(() => null)) || {})) if (u.gone) await forget(u.gone); };
  function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      await keep(); if (sessionStatus() === 'ok') await leftovers();
      while (sessionStatus() === 'ok') {
        const q = (await allOps()).filter(x => x.state === 'queued');
        if (!q.length) break;
        let stop = false;
        for (const x of q) {
          if (dropped.has(x.opid)) continue;
          x.state = 'sending'; x.error = ''; await saveUp(x); await countOps();
          let total = 0, whole = 0; const weigh = () => { total = x.files.reduce((n, f) => n + (f.size || 0), 0); }; weigh();
          // скільки вже в Google Drive: готові файли і n байтів того, що йде зараз. Запис прибрали з черги — далі не надсилаємо
          const step = n => {
            if (dropped.has(x.opid)) throw new CloudError('dropped', 'Запис прибрано з черги.');
            if (total) set({ sending: Object.assign({ opid: x.opid, id: x.op.id, sent: Math.min(total, x.files.reduce((s, f) => s + (f.done ? f.size || 0 : 0), n || 0)), total }, whole ? { whole } : {}) });
          };
          const lites = selfKept() ? liteRound(x, v => { if (st.sending && st.sending.opid === x.opid) set({ sending: Object.assign({}, st.sending, { lite: v }) }); }) : null;
          try {
            for (const f of x.files) if (!f.done) { step(); await cleanQueued(x, f); }
            whole = await goods(x, p => set({ sending: { opid: x.opid, id: x.op.id, sent: 0, total, make: p } })); weigh();
            // (2.18.0) чіткі копії робимо й надсилаємо одночасно з оригіналами: так запис із ними йде майже так само швидко, як без них
            const originals = async () => {
              for (const f of x.files) if (!f.done) {
                step(); const b = cleanBlob(f); if (!b) throw new CloudError('lost', `Файл «${f.name}» не зберігся на цьому пристрої. Прибери запис із черги й додай його ще раз.`);
                f.id = await idIn(await upload(['transit'], f.transitName, b, f.mime || 'application/octet-stream', f, () => saveUp(x), null, step));
                f.done = true; f.uploadUrl = null; await saveUp(x);
              }
              step();
            }, sent = originals(); if (lites) sent.then(lites.last, lites.stop);
            const both = await Promise.allSettled([sent, lites ? addCopies(x).then(lites.run) : null, x.files.length ? dirId(['inbox'], true) : null]), no = both.find(r => r.status === 'rejected');
            if (no) throw no.reason; if (selfKept()) fileIds(x); step(); await addPreviews(x).catch(() => {}); step();
            await upload(['inbox'], x.opid + '.json', new Blob([JSON.stringify(x.op)], { type: 'application/json' }), 'application/json');
            const used = x.files.filter(f => f.disk || f.good).map(goodName); x.files.forEach(f => { if (f.disk) f.disk = ''; if (f.good) f.good = 0; });
            x.state = 'sent'; x.sentAt = o.now(); x.error = ''; x.files.forEach(f => { if (f.kind !== 'image') { f.blob = null; f.parts = null; } else if (f.view) { f.blob = f.view; f.small = true; f.parts = null; } f.view = f.cover = null; });
            dropLites(x.opid);
            if (!dropped.has(x.opid)) await putOp(x);
            await setUp(x.opid, null); if (used.length) { const t = setTimeout(() => used.forEach(dropFile), o.diskKeep); if (t.unref) t.unref(); }
          } catch (e) {
            if (e.code === 'dropped') { dropLites(x.opid); await forget(x); continue; }
            if (['offline', 'rate', 'auth', 'busy'].includes(e.code)) {
              x.state = 'queued'; x.error = e.message; await saveUp(x); setErr(e); stop = true; break;
            }
            if (['full', 'noroot', 'forbidden', 'toobig'].includes(e.code)) {
              x.state = 'failed'; x.error = e.message; await saveUp(x); setErr(e);
              if (e.code !== 'toobig') { stop = true; break; }
              continue;
            }
            x.tries = (x.tries || 0) + 1; x.error = e.message; x.state = x.tries >= 5 ? 'failed' : 'queued'; await saveUp(x);
          } finally { if (lites) lites.stop(); if (st.sending) set({ sending: null }); }
        }
        await countOps();
        if (stop) break;
      }
      await countOps();
    })().finally(() => { flushing = null; slimSent(); cleanSent(); tidy(); if (covers) covers.run().catch(() => {}); });
    return flushing;
  }

  /* --- фото, які вже лежать у Google Drive, телефон не тримає в повному розмірі (2.4.2) ---
     Поки ПК не забрав запис, фото потрібне телефону лише для показу. Тож після відправки замість оригіналу лишаємо копію
     до 1280 точок (такого ж розміру превʼю робить ПК), а оригінал на весь екран відкриваємо з transit/ у Google Drive.
     Так фото не займає місце в телефоні двічі (у «Фото» і в застосунку), навіть коли ПК ще немає.
     Те саме робимо й із фото, надісланими раніше (запускається після відправки та при оновленні). */
  const SLIM_SIDE = 1280, SLIM_MIN = 300 * 1024;
  // shrinkImage(фото, сторона, якість) → JPEG, у якого більша сторона не довша за side
  const shrinkImage = 'shrinkImage' in o ? o.shrinkImage : (o.doc && o.doc.createElement && root.Image && root.URL) ? (blob, side, q) => new Promise((res, rej) => {
    const url = root.URL.createObjectURL(blob), img = new root.Image();
    const end = (fn, v) => { root.URL.revokeObjectURL(url); fn(v); };
    img.onload = () => {
      try {
        const k = Math.min(1, (side || SLIM_SIDE) / Math.max(img.naturalWidth, img.naturalHeight)), c = o.doc.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        const g = c.getContext('2d');
        if (!/jpe?g/i.test(blob.type || '')) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }  // прозоре тло PNG у JPEG стало б чорним
        g.drawImage(img, 0, 0, c.width, c.height);  // поворот фото (EXIF) браузер уже врахував
        c.toBlob(b => b ? end(res, b) : end(rej, new Error('toBlob')), 'image/jpeg', q || 0.8);
      } catch (e) { end(rej, e); }
    };
    img.onerror = () => end(rej, new Error('decode'));
    img.src = url;
  }) : null;

  /* --- маленька копія фото для інших пристроїв (2.5.0) ---
     Іде разом із записом в inbox/, у тому ж полі poster, що й обкладинка відео (ПК це поле пропускає).
     Тоді на другому телефоні, планшеті чи після очищення Safari фото видно одразу, без завантаження оригіналу.
     Робимо її перед відправкою запису, поки оригінал ще в телефоні; не вийшло — запис іде без неї, як раніше */
  const PREVIEW = [[800, 0.7], [560, 0.6]];  // друга спроба — якщо перша вийшла завеликою для запису
  async function blobDataUrl(b) {
    const u8 = new Uint8Array(await b.arrayBuffer()); let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return 'data:' + (b.type || 'image/jpeg') + ';base64,' + root.btoa(s);
  }
  async function addPreviews(x) {  // у базу окремо не пишемо: запис збережеться, коли його надіслано (2.13.1)
    if (!shrinkImage || x.op.op !== 'add') return;
    for (const f of x.files || []) {
      const m = (x.op.media || []).find(z => z.id === f.mid);
      if (!m || m.poster || m.view || f.kind !== 'image' || !f.blob || f.pvTried) continue;  // чітка копія вже в Drive (2.18.0): маленька не потрібна
      for (const [side, q] of PREVIEW) {
        let url = ''; try { url = await blobDataUrl(await shrinkImage(f.blob, side, q)); } catch (e) { break; }
        if (okPoster(url)) { m.poster = url; break; }
      }
      if (!m.poster) f.pvTried = true;
    }
  }
  /* --- чіткі копії фото (2.18.0) --- такі самі, як робить програма на ПК: для екрана — до 1280 точок і приблизно до 250 КБ, для календаря й
     списків — 360 точок. WebP, а де браузер його не пише (Safari) — JPEG під тією самою назвою: браузер дивиться на вміст, а не на назву */
  const VIEW = [[1280, 0.76], [1280, 0.64], [1280, 0.52], [1024, 0.52], [900, 0.44]], VIEW_MAX = 260e3, THUMB = [360, 0.7];
  const copiesOf = 'makeCopies' in o ? o.makeCopies : (o.doc && o.doc.createElement && root.Image && root.URL) ? async blob => {
    const url = root.URL.createObjectURL(blob), used = [];
    const draw = (src, w, h, side) => {
      const k = Math.min(1, side / Math.max(w, h)), c = o.doc.createElement('canvas'); used.push(c); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; if (!/jpe?g/i.test(blob.type || '')) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
      g.drawImage(src, 0, 0, c.width, c.height); return c;
    };
    const save = async (c, q) => {
      for (const type of ['image/webp', 'image/jpeg']) { const b = await new Promise(res => c.toBlob(res, type, q)); if (b && b.type === type) return b; }
      throw new Error('toBlob');
    };
    try {
      const img = new root.Image(); await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('decode')); img.src = url; });
      const w = img.naturalWidth, h = img.naturalHeight; if (!w || !h) throw new Error('decode');
      let view = null, side = 0, c = null;
      // уже такого розміру: вдруге не стискаємо. Беремо цілим шматком пам’яті: файл, складений із кусків, Safari записав би в базу зіпсованим (clean-media.js)
      if (/^image\/(jpeg|webp)$/.test(blob.type || '') && Math.max(w, h) <= 1280 && blob.size <= 400e3) view = new Blob([await blob.arrayBuffer()], { type: blob.type });
      for (const [s, q] of view ? [] : VIEW) { if (s !== side) { c = draw(img, w, h, s); side = s; } view = await save(c, q); if (view.size <= VIEW_MAX) break; }
      const t = c || img; return { view, thumb: await save(draw(t, t.naturalWidth || t.width, t.naturalHeight || t.height, THUMB[0]), THUMB[1]), w, h };
    } finally { root.URL.revokeObjectURL(url); used.forEach(c => { c.width = c.height = 0; }); }  // пам’ять під картинки iPhone звільняє не одразу
  } : null;
  let copying = Promise.resolve();  // розпаковане фото займає десятки мегабайтів пам’яті: копії робимо по одному, хоч надсилаємо й кілька одразу
  const copiesOne = blob => { const p = copying.then(() => copiesOf(blob)); copying = p.catch(() => {}); return p; };
  // копії йдуть у Drive разом із записом, поки оригінал ще в телефоні: тоді на будь-якому пристрої фото одразу чітке
  // номери оригіналів у Google Drive — у сам запис: інший пристрій відкриє їх одразу, без пошуку за назвою
  const fileIds = x => { if (x.op.op === 'add') for (const f of x.files) { const m = f.id && (x.op.media || []).find(z => z.id === f.mid); if (m) m.ids = Object.assign({}, m.ids, { f: f.id }); } };
  async function addCopies(x) {
    if (x.op.op !== 'add' || !copiesOf) return;
    const dir = ['media'].concat(x.op.date.split('-')), base = dir.join('/') + '/';
    for (const f of x.files) {
      const m = (x.op.media || []).find(z => z.id === f.mid), src = f.kind === 'image' ? cleanBlob(f) : f.cover; if (!m) continue;
      if (m.view || !src) continue;
      let c = null; try { c = await copiesOne(src); } catch (e) {} if (!c) continue;  // цей браузер такого формату не читає: запис іде без копій, як раніше
      const names = [f.mid + '.view.webp', f.mid + '.thumb.webp'], put = [c.view, c.thumb];
      const [v, t] = await Promise.all(names.map(async (n, i) => idIn(await upload(dir, n, put[i], put[i].type || 'image/jpeg'))));
      Object.assign(m, { view: base + names[0], thumb: base + names[1], w: c.w, h: c.h, ids: Object.assign({}, m.ids, v ? { v } : {}, t ? { t } : {}) });
      for (const i of [0, 1]) await keepBlob(base + names[i], put[i]).catch(() => {});
      if (f.kind === 'image') f.view = c.view; if (dropped.has(x.opid)) return;
    }
  }
  /* --- легкі копії довгих відео (2.19.0) --- те саме, що програма на ПК робить із відео понад 20 МБ (make_lite_file у cloudsync.py): до 1280 точок,
     до 30 кадрів. Таке відео відкривається швидко на будь-якому пристрої, а оригінал лежить поруч. Копію робить сам телефон (lite-video.js),
     поки оригінал іде в Google Drive. Оригінал важливіший: не вийшло або триває задовго — запис іде без копії, як раніше.
     Робота належить файлу, а не спробі відправки: зник зв’язок — копія робиться далі, і наступна спроба візьме вже готову.
     kv 'ltry' — скільки разів починали й не закінчили, для кожного файлу. Пишемо до початку: якщо iPhone двічі закрив застосунок посеред роботи,
     втретє не беремося, інакше він закривався б щоразу. 0 — копію вже робили, і вона могла лягти в Google Drive. lite — номер копії, яка точно там */
  const LITE_MIN = 20e6, LITE_TRIES = 2;
  const makeLite = 'makeLite' in o ? o.makeLite : (root.LiteVideo && root.LiteVideo.copy) || null;
  const liteJobs = new Map();  // номер файлу → { opid, ctl, made: обіцянка копії, p: 0…1, tell, up: адреса завантаження }
  const liteTry = (mid, n) => tx('kv', 'readwrite', s => { const rq = s.get('ltry'); rq.onsuccess = () => s.put(Object.assign({}, rq.result, { [mid]: n }), 'ltry'); return rq; });
  const dropLites = opid => { for (const [mid, j] of liteJobs) if (!opid || j.opid === opid) { liteJobs.delete(mid); j.ctl.abort(); } };
  function liteJob(x, f) {
    let j = liteJobs.get(f.mid);
    if (!j) {
      j = { opid: x.opid, ctl: new AbortController(), p: 0, tell: null, up: {} }; liteJobs.set(f.mid, j);
      j.made = makeLite(f.blob, { signal: j.ctl.signal, onProgress: p => { j.p = p; if (j.tell) j.tell(); } }).catch(() => null)
        .then(async c => { if (!j.ctl.signal.aborted) await liteTry(f.mid, c ? 0 : LITE_TRIES).catch(() => {}); return c; });  // не вийшла чи не потрібна: удруге не пробуємо
    }
    return j;
  }
  /* Одна спроба відправки. run() — зробити копії й покласти в Google Drive. last() — оригінали вже там: на саму роботу чекаємо ще щонайбільше
     liteWait (рахуємо свої кроки, а не час: заблокований телефон стоїть, і робота теж). stop() — більше не чекаємо. show(частка) — скільки
     зроблено; кажемо це екрану, лише коли все інше вже надіслано */
  function liteRound(x, show) {
    const OVER = {}; let end = null, timer = 0, alone = false; const over = new Promise(r => { end = r; }), stop = () => { clearInterval(timer); end(OVER); };
    const run = async () => {
      if (x.op.op !== 'add' || !makeLite) return;
      const dir = ['media'].concat(x.op.date.split('-'));
      for (const f of x.files) {
        const m = (x.op.media || []).find(z => z.id === f.mid), name = f.mid + '.lite.mp4', put = () => Object.assign(m, { lite: dir.concat(name).join('/'), ids: Object.assign({}, m.ids, f.lite.length > 2 ? { l: f.lite } : {}) });
        if (!m || f.kind !== 'video' || !f.blob || f.blob.size <= LITE_MIN) continue;
        if (f.lite) { put(); continue; }  // минулої спроби копія вже лягла в Google Drive
        let j = null, up = 0;
        try {
          if (!liteJobs.has(f.mid)) {
            // минулого разу копія могла лягти в Google Drive, а відповідь загубилася: тоді беремо її й удруге не робимо
            const n = ((await kvGet('ltry')) || {})[f.mid], old = n != null ? await findFile(dir.concat(name).join('/')) : null; if (old) { f.lite = old.id; put(); await saveUp(x); continue; }
            if (n >= LITE_TRIES) continue;
            await liteTry(f.mid, (n || 0) + 1);
          }
          j = liteJob(x, f); j.tell = () => { if (alone) show(Math.min(1, j.p * 0.8 + up * 0.2)); }; j.tell();
          const c = await Promise.race([j.made, over]); if (c === OVER || j.ctl.signal.aborted) return;
          if (!c) { liteJobs.delete(f.mid); continue; }
          // почали класти в Google Drive — дочікуємося кінця, інакше там лишився б файл, про який не знає жоден запис
          const r = await upload(dir, name, c.blob, 'video/mp4', j.up, null, null, n => { if (dropped.has(x.opid)) throw new CloudError('dropped'); up = n / c.blob.size; j.tell(); });
          f.lite = (await idIn(r)) || '-'; put(); await saveUp(x); liteJobs.delete(f.mid);
        } catch (e) { if (['offline', 'auth', 'rate', 'dropped'].includes(e.code)) throw e; }  // не вмістилася чи Google не прийняв: запис піде без неї
        finally { if (j) j.tell = null; }
      }
    };
    return { run, stop, last: () => { alone = true; for (const j of liteJobs.values()) if (j.opid === x.opid && j.tell) j.tell(); let left = o.liteWait; timer = setInterval(() => { if ((left -= 1000) <= 0) stop(); }, Math.min(1000, left)); } };
  }
  /* --- хороша копія замість завеликого відео (2.25.0) --- до 1920 точок, до 60 кадрів, у кілька разів легша (LiteVideo.good). Робимо її перед самою
     відправкою. Готова лягає на диск телефона, і запис переписуємо: далі це звичайне відео, як і будь-яке інше, а важкий оригінал лишається
     тільки в галереї. Не вийшла — надсилаємо оригінал: запис важливіший. kv 'ltry' із 'g:' — скільки разів застосунок закрився посеред роботи.
     Рахуємо лише поки він на екрані: згорнутий телефон закриває його сам, і копія тут ні до чого. Повертає 1, якщо йде оригінал */
  const GOOD_TRIES = 3, makeGood = 'makeGood' in o ? o.makeGood : (root.LiteVideo && root.LiteVideo.good) || null;
  // друге вікно того самого застосунку вже робить цю копію: не заважаємо
  const solo = (name, fn) => o.locks && o.locks.request ? o.locks.request(name, { ifAvailable: true }, l => { if (!l) throw new CloudError('busy', 'Це відео вже готує інше вікно Rozdily.'); return fn(); }) : fn();
  async function goodOne(x, f, show) {
    const key = 'g:' + f.mid, n = ((await kvGet('ltry')) || {})[key] || 0; if (!makeGood || !disk || !f.blob || n >= GOOD_TRIES) return null;
    const ctl = new AbortController(), mark = () => liteTry(key, o.doc && o.doc.hidden ? n : n + 1).catch(() => {}), watch = o.doc && o.doc.addEventListener ? o.doc : null; let c = null;
    liteJobs.set(key, { opid: x.opid, ctl }); await mark(); if (watch) watch.addEventListener('visibilitychange', mark);
    try { show(0); c = await makeGood(cleanBlob(f), { disk: goodName(f), top: maxOf('video'), signal: ctl.signal, onProgress: show }); } catch (e) {}
    finally { liteJobs.delete(key); if (watch) watch.removeEventListener('visibilitychange', mark); }
    if (dropped.has(x.opid) || ctl.signal.aborted) { dropGood(f); throw new CloudError(dropped.has(x.opid) ? 'dropped' : 'auth'); }
    await liteTry(key, c ? 0 : GOOD_TRIES); return c;
  }
  async function goods(x, show) {
    const list = x.files.filter(f => f.good && !f.done); let whole = 0;
    for (const [i, f] of list.entries()) {
      const m = (x.op.media || []).find(z => z.id === f.mid), c = await solo('rozdily-good-' + f.mid, () => goodOne(x, f, p => show((i + p) / list.length)));
      if (!c || c.blob.size > maxOf('video')) {
        dropGood(f); if (f.size > maxOf('video')) throw new CloudError('toobig', `Зробити копію відео «${f.name}» не вийшло, а оригінал завеликий для програми на комп’ютері.`);
        whole = 1; continue;
      }
      const name = f.name.replace(/\.[^.]+$/, '') + '.mp4', tn = f.mid + '.mp4', size = c.blob.size, sha = size > MAX_FILE ? '' : await sha256Blob(c.blob, o.crypto);
      Object.assign(f, { name, mime: 'video/mp4', size, sha, blob: c.blob, parts: null, transitName: tn, cl: 1, good: 0, disk: goodName(f), uploadUrl: null });
      if (m) Object.assign(m, { name, size, sha, transit: 'transit/' + tn, cl: 1 });
      await saveUp(x); const y = bare(Object.assign({}, x, { state: 'queued' }));
      await tx('ops', 'readwrite', s => { const rq = s.get(x.opid); rq.onsuccess = () => { if (rq.result) s.put(y); }; return rq; });  // запис тим часом могли прибрати з черги
    }
    return whole;
  }
  // що зменшувати: фото, вже надіслане в transit/, більше 300 КБ, ще не зменшене і не спробуване; GIF не чіпаємо (там анімація)
  const slimOk = f => f.kind === 'image' && f.done && f.blob && !f.small && !f.slimTried && f.blob.size > SLIM_MIN && !/gif/i.test(f.mime || f.blob.type || '');
  // підміна — однією дією з базою: якщо запис тим часом підтвердив ПК і його прибрали, назад він не повернеться
  const swapBlob = (opid, mid, patch) => tx('ops', 'readwrite', s => {
    const rq = s.get(opid);
    rq.onsuccess = () => {
      const cur = rq.result, f = cur && cur.state === 'sent' && (cur.files || []).find(z => z.mid === mid);
      if (f && slimOk(f)) { Object.assign(f, patch); s.put(cur); }
    };
    return rq;
  });
  let slimming = null;
  function slimSent() {
    if (!shrinkImage) return Promise.resolve();
    if (slimming) return slimming;
    slimming = (async () => {
      const seen = new Set();
      for (;;) {  // по одному фото: так менше пам’яті
        let job = null;
        for (const x of await allOps()) {
          if (x.state !== 'sent') continue;
          const f = (x.files || []).find(z => slimOk(z) && !seen.has(x.opid + '/' + z.mid));
          if (f) { job = { x, f }; break; }
        }
        if (!job) break;
        const { x, f } = job; seen.add(x.opid + '/' + f.mid);
        let small = null;
        try { small = await shrinkImage(f.blob); } catch (e) {}
        // копія має бути помітно меншою, інакше лишаємо оригінал і більше не пробуємо
        await swapBlob(x.opid, f.mid, small && small.size && small.size < f.blob.size * 0.8 ? { blob: small, small: true, parts: null } : { slimTried: true });
        await new Promise(r => setTimeout(r, 40));  // коротка пауза: якщо фото накопичилось багато, застосунок не підгальмовує
      }
    })().catch(() => {}).finally(() => { slimming = null; });
    return slimming;
  }
  /* --- фото й відео, надіслані до 2.13.0: один раз замінюємо їх у Google Drive чистими ---
     Стосується записів, які ще не забрав ПК: їхні файли лежать у transit/, і саме їх відкриває посилання на розділ.
     Номер файлу лишається, тож надіслані посилання працюють далі; попередню версію файлу одразу видаляємо.
     Свої записи й записи з інших пристроїв, по одному, тихо. Немає зв’язку — продовжимо наступного разу. Не вийшло з іншої причини —
     ще дві спроби, і далі не чіпаємо: дуже велике відео телефон може не подужати (рахуємо до початку: Safari міг закрити сторінку).
     Обрив посередині не страшний: перед заміною файлу пишемо в запис місце зйомки і яким стане файл (media.next). Наступного разу
     бачимо, що файл уже такий, і лише закінчуємо запис. Інакше його розмір і SHA-256 розійшлися б із файлом, і ПК не прийняв би його */
  const CLEAN_TRIES = 3;
  const dirty = (p, m) => !!m.transit && !m.cl && (p.kind === 'post' ? classify(m.name) : p.kind) !== 'file';
  const bytesOf = async id => (await gfetch(`${API}/files/${id}?alt=media`)).blob();
  // файл у Drive частинами: щоб дізнатися, чи є у відео що прибирати, досить кількох кілобайтів. Частин забагато — беремо його цілим
  function driveReader(id, size, whole) {
    let n = 0;
    const rd = { size, whole: whole || null, read: async (a, b) => {
      if (b <= a) return new Uint8Array(0);
      if (!rd.whole && ++n > 12) rd.whole = await bytesOf(id);
      if (rd.whole) return new Uint8Array(await rd.whole.slice(a, b).arrayBuffer());
      const r = await gfetch(`${API}/files/${id}?alt=media`, { headers: { Range: `bytes=${a}-${b - 1}` } }), u = new Uint8Array(await r.arrayBuffer());
      return r.status === 206 ? u : u.subarray(a, b);
    } };
    return rd;
  }
  async function dropOld(id) {  // попередні версії файлу: за посиланням їх не видно, але місце в Google Drive вони займають
    const head = (await (await gfetch(`${API}/files/${id}?fields=headRevisionId`)).json()).headRevisionId; if (!head) return;
    const all = (await (await gfetch(`${API}/files/${id}/revisions?fields=revisions(id)&pageSize=200`)).json()).revisions || [];
    for (const v of all) if (v.id !== head) await gfetch(`${API}/files/${id}/revisions/${encodeURIComponent(v.id)}`, { method: 'DELETE' });
  }
  async function cleanOne(opid) {
    const jf = await findFile(`inbox/${opid}.json`); if (!jf) return;  // запис уже забрав ПК: далі про файли дбає він
    const p = JSON.parse(await (await bytesOf(jf.id)).text()), upd = new Map(), cut = new Map(); let changed = false;
    const save = () => replaceFile(jf.id, opid + '.json', new Blob([JSON.stringify(p)], { type: 'application/json' }), 'application/json');
    const done = (m, u) => { Object.assign(m, u); delete m.next; upd.set(m.id, Object.assign(m.geo ? { geo: m.geo } : {}, u)); changed = true; };
    for (const m of p.media || []) {
      if (!dirty(p, m)) { if (m.cl) upd.set(m.id, Object.assign({ cl: m.cl, size: m.size, sha: m.sha }, m.geo ? { geo: m.geo } : {})); continue; }  // уже очистив інший телефон
      const f = /^transit\/[^/]+$/.test(m.transit) ? await findFile(m.transit) : null;
      if (!f) { upd.set(m.id, { cl: 2 }); continue; }  // файлу немає: чистити нічого
      if (m.next) {
        const g = (await (await gfetch(`${API}/files/${f.id}?fields=sha256Checksum`)).json()).sha256Checksum || await sha256Blob(await bytesOf(f.id), o.crypto);
        if (g === m.next.sha) { await dropOld(f.id).catch(() => {}); done(m, { cl: 1, size: m.next.size, sha: m.next.sha }); continue; }
      }
      const x = await tx('ops', 'readonly', s => s.get(opid)), lf = x && (x.files || []).find(z => z.mid === m.id);
      const mine = lf && lf.blob && !lf.small && lf.blob.size === Number(f.size) ? lf.blob : null;  // повна копія є в телефоні: не качаємо
      const rd = driveReader(f.id, Number(f.size) || 0, mine || (classify(m.name) === 'image' ? await bytesOf(f.id) : null));
      let r = null; try { r = await o.cleaner.plan(rd); } catch (e) { if (e instanceof CloudError) throw e; }
      const u = { cl: r ? 1 : 2 }; if (r && r.geo) u.geo = r.geo;
      const old = r && r.parts ? rd.whole || await bytesOf(f.id) : null; if (old && old.size !== rd.size) throw new CloudError('offline');  // завантажився не весь
      const mime = (lf && lf.mime) || f.mimeType || (old && old.type) || 'application/octet-stream', nb = old && await o.cleaner.make(old, r.parts, mime).catch(() => null);
      if (old && !nb) u.cl = 2;  // чистий файл не склався як слід: лишаємо той, що є
      if (nb) {
        Object.assign(u, { size: nb.size, sha: await sha256Blob(nb, o.crypto) });
        m.next = { size: u.size, sha: u.sha }; if (u.geo) m.geo = u.geo; await save();
        await replaceFile(f.id, m.transit.slice(8), nb, mime); await dropOld(f.id).catch(() => {});
        if (mine) cut.set(m.id, { size: mine.size, parts: r.parts });
      }
      done(m, u);
    }
    if (changed) await save();
    if (!upd.size) return;
    await tx('ops', 'readwrite', s => {  // те саме — у черзі телефона, якщо запис його
      const rq = s.get(opid);
      rq.onsuccess = () => {
        const cur = rq.result; if (!cur) return;
        for (const m of cur.op.media || []) if (upd.has(m.id)) Object.assign(m, upd.get(m.id));
        for (const f of cur.files || []) if (upd.has(f.mid)) { const u = upd.get(f.mid); f.cl = u.cl; if (u.sha) { f.size = u.size; f.sha = u.sha; } const c = cut.get(f.mid); if (c && f.blob && !f.small && f.blob.size === c.size) f.parts = c.parts; }
        s.put(cur);
      };
      return rq;
    });
    const idx = await remoteIdx(), rp = idx.get(opid);
    if (rp) { (rp.media || []).forEach(m => { if (upd.has(m.id)) m.cl = 1; }); await kvSet('rops', { v: 1, ops: Object.fromEntries(idx) }); }
  }
  let cleaning = null;
  function cleanSent() {
    if (!o.cleaner || sessionStatus() !== 'ok') return Promise.resolve();
    if (cleaning) return cleaning;
    const gen = rGen; let did = false;
    cleaning = (async () => {
      const seen = new Set();
      await sleep(o.cleanDelay);  // спершу хай відкриється сам застосунок
      while (gen === rGen && sessionStatus() === 'ok') {
        if (flushing) await flushing;
        const all = await allOps(), own = all.filter(x => x.state === 'sent' || isAged(x)).map(x => x.op), mine = new Set(all.map(x => x.opid));
        const tries = (await kvGet('cltries')) || {}, left = own.concat([...(await remoteIdx()).values()].filter(p => !mine.has(p.opid)))
          .filter(p => p.op === 'add' && !seen.has(p.opid) && (tries[p.opid] || 0) < CLEAN_TRIES && (p.media || []).some(m => dirty(p, m)));
        if (st.cleaning !== left.length) set({ cleaning: left.length });
        if (!left.length) break;
        const id = left[0].opid; seen.add(id); tries[id] = (tries[id] || 0) + 1; await kvSet('cltries', tries);
        let err = null; try { await cleanOne(id); } catch (e) { err = e; }
        if (gen !== rGen) break;  // людина тим часом вийшла з Google
        const wait = !!err && ['offline', 'rate', 'auth', 'full'].includes(err.code);
        if (!err) { delete tries[id]; did = true; } else if (wait) tries[id]--;
        await kvSet('cltries', tries);
        if (wait) break;
      }
    })().catch(() => {}).finally(() => { cleaning = null; if (st.cleaning) set({ cleaning: 0 }); if (did) tidy(); });
    return cleaning;
  }
  /* --- архів без програми на ПК збирає сам застосунок (2.18.0, keeper.js) ---
     Програми ще не було (немає manifest.json) — після відправки й при відкритті розкладаємо по днях усе, що чекає в inbox/.
     Є програма або ще невідомо — усе лишається, як було досі */
  let gaveUp = new Set(), chUse = null;  // записи, у яких прибрати службові дані так і не вийшло; список розділів у Drive (на хвилину)
  const keptDirty = p => !!o.cleaner && !gaveUp.has(p.opid) && (p.media || []).some(m => dirty(p, m));
  async function settle(ids) {  // ці дії вже лежать у днях: прибираємо їх зі своєї черги і зі списку чужих
    if (rSync) await rSync.catch(() => {});
    const own = new Set((await allOps()).map(x => x.opid)), idx = await remoteIdx(); let ch = false;
    for (const id of ids) { if (own.has(id)) await delOp(id); if (idx.delete(id)) { ch = true; await tx('docs', 'readwrite', s => s.delete('rop:' + id)).catch(() => {}); } }
    if (ch) await kvSet('rops', { v: 1, ops: Object.fromEntries(idx) });
    await countOps();
  }
  async function inChapters(mid) {  // чи стоїть фото в якомусь розділі. Не вдалося дізнатися — вважаємо, що стоїть
    try {
      if (!chUse || o.now() - chUse.t > 60000) chUse = { t: o.now(), text: JSON.stringify((await driveList()).chapters) };
      return (JSON.stringify(await tx('chapters', 'readonly', s => s.getAll())) + chUse.text).includes(mid);  // свої розділи — щоразу: розділ могли створити щойно
    } catch (e) { return true; }
  }
  const keeper = o.keeper && o.Keeper ? o.Keeper.create({
    CloudError, crypto: o.crypto, locks: o.locks, now: o.now, wait: o.wait, sleep, gfetch, send, upload, dirId, rootId, classify, extOf, okPoster, inChapters, settle, keepBlob, kvGet, kvSet,
    dropDirs: () => { dirs = {}; return persistDirs(); }, elsewhere: !o.rootName, strong: () => !!o.strong(),
    gen: () => rGen, signedIn: () => sessionStatus() === 'ok', me: async () => (await dev()) + (o.locks ? '' : '-' + uuid(o.crypto).slice(0, 4)),
    doc: path => tx('docs', 'readonly', s => s.get(path)), keepDoc: (path, v) => tx('docs', 'readwrite', s => s.put(Object.assign({ t: o.now(), w: o.now() }, v), path)),
    ops: async () => { const t = (await kvGet('cltries')) || {}; gaveUp = new Set(Object.keys(t).filter(id => t[id] >= CLEAN_TRIES)); return allOps(); },
    light: remoteIdx, dirty: keptDirty, blobOf: cleanBlob, copies: b => copiesOf ? copiesOne(b) : null,
    progress: (v, news) => { if (v || st.tidy || news) set(news ? { tidy: v, trev: st.trev + 1 } : { tidy: v }); }, changed: () => set({ rrev: st.rrev + 1 }), pcCame: () => { pcSince(true).catch(() => {}); }
  }) : null;
  const selfKept = () => !!keeper && st.pc === false;
  /* --- свої обкладинки відео (2.27.0, covers.js) --- onCover(f): f({ mids }) — у цих відео інша обкладинка, екрани перемальовують їх;
     f({ sent }) — зміна вже в Google Drive: посилання на розділи з цим відео час оновити */
  const coverFans = new Set(), coverSay = x => coverFans.forEach(f => { try { f(x); } catch (e) {} });
  const covers = o.Covers ? o.Covers.create({
    CloudError, now: o.now, tx, kvGet, lsGet, lsSet, lsDel, keepBlob, signedIn: () => sessionStatus() === 'ok', copies: b => copiesOf ? copiesOne(b) : null,
    files: () => viaDirs(async () => { const d = await dirId(['covers'], false); return d ? list(d) : []; }),
    send: async (name, blob) => idIn(await upload(['covers'], name, blob, blob.type || 'image/jpeg')), learn: (path, id) => idOf.set(path, id),
    bin: async id => { try { await gfetch(`${API}/files/${id}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' }); } catch (e) { if (e.code !== 'notfound') throw e; } },
    used: async () => { const ids = await pcLinkFiles(); Object.values(await getLinks(true)).forEach(l => ((l && l.files) || []).forEach(id => ids.add(id))); return ids; },
    changed: mids => coverSay({ mids }), sent: mid => coverSay({ sent: mid })
  }) : null;
  /* (2.18.0) фото, у якого в архіві лише маленька копія (lq): коли оригінал уже завантажено (фото відкрили на весь екран) або це комп’ютер,
     робимо з оригіналу чітку. blurs: шлях оригіналу → що це за фото */
  const blurs = new Map(); let sharpT = 0;
  function blurred(e, m) { const w = { date: e.date, id: e.id, mid: m.id }; blurs.set(m.full, w); if (selfKept() && o.strong()) sharpen(w); }
  function sharpen(w) {
    if (!selfKept()) return; if (w.blob) blurs.forEach((x, p) => { if (x.mid === w.mid) blurs.delete(p); });
    keeper.wish(w).then(y => { if (!y) return; clearTimeout(sharpT); sharpT = setTimeout(() => tidy(), o.sharpDelay); if (sharpT.unref) sharpT.unref(); }).catch(() => {});
  }
  const tidy = () => selfKept() && sessionStatus() === 'ok' ? keeper.run().catch(() => null) : Promise.resolve(null);
  async function again(x) {
    x.state = 'queued'; x.tries = 0; x.error = ''; for (const f of x.files || []) if (f.good) await liteTry('g:' + f.mid, 0).catch(() => {});  // і копію відео пробуємо знову
    if (x.sentAt) { x.sentAt = 0; x.aged = false; await putOp(x); }  // запис уже надсилали, та ПК його не обробив: надсилаємо знову
    await saveUp(x);
  }
  async function retryFailed() { for (const x of (await allOps()).filter(x => x.state === 'failed')) await again(x); await countOps(); return flush(); }
  async function retryOp(opid) {
    const x = (await allOps()).find(x => x.opid === opid);
    if (!x) return;
    await again(x); await countOps(); return flush();
  }
  async function dropOp(id) {
    dropped.add(id); dropLites(id); const x = (await allOps()).find(z => z.opid === id); if (x && covers && x.op.op === 'add') for (const f of x.files || []) covers.drop(f.mid).catch(() => {});
    const tries = (await kvGet('ltry').catch(() => null)) || {};
    const began = x && !x.sentAt && x.op.op === 'add' && (x.files || []).some(f => f.done || f.uploadUrl || tries[f.mid] != null);
    if (x) (x.files || []).forEach(dropGood);
    await delOp(id); await setUp(id, began ? { gone: { opid: id, op: { id: x.op.id, date: x.op.date }, files: x.files.map(f => ({ mid: f.mid, transitName: f.transitName })) } } : null);
    await countOps(); if (began) flush().catch(() => {});
  }

  async function init() {
    try { dirs = (await kvGet('dirs')) || {}; } catch (e) {}
    takeRedirect();
    set({ status: sessionStatus(), email: sess.email || '', renewing: sessionStatus() === 'expired' && canFrame() });
    const ops = await allOps().catch(() => []), ids = new Set(ops.filter(x => !x.sentAt).map(x => x.opid));
    for (const x of ops) if (x.state === 'sending') { x.state = 'queued'; await saveUp(x).catch(() => {}); }  // застосунок закрили посеред відправки: продовжимо
    for (const [id, u] of Object.entries((await kvGet('up').catch(() => null)) || {})) if (!ids.has(id) && !u.gone) await setUp(id, null).catch(() => {});
    const tries = await kvGet('ltry').catch(() => null); if (tries) await kvSet('ltry', Object.fromEntries(Object.entries(tries).filter(([mid]) => ops.some(x => !x.sentAt && (x.files || []).some(f => f.mid === mid.replace('g:', '')))))).catch(() => {});
    // копії відео на диску, які вже нікому не потрібні: запис надіслано або прибрано з черги (2.25.0). Відкриття на це не чекає. Спершу дивимося,
    // що лежить на диску, і лише потім — чергу: копія, яку саме зараз роблять, завжди має в ній запис
    if (disk) disk.names().then(async l => {
      const old = l.filter(n => /^good-/.test(n)); if (!old.length) return;
      const need = new Set((await allOps()).filter(x => !x.sentAt).flatMap(x => (x.files || []).map(goodName))); old.filter(n => !need.has(n)).forEach(dropFile);
    }).catch(() => {});
    await countOps().catch(() => {});
    if (knownClient()) loadGis().catch(() => {});  // вхід у вікні має стартувати прямо з натискання, тож скрипт Google вантажимо заздалегідь
    if (st.status === 'ok') afterAuth().catch(() => {});
    else if (st.status === 'expired' && knownClient()) ensureToken().then(() => afterAuth()).catch(() => {});
    return snapshot();
  }

  return {
    init, signIn, resume, signOut, keep, refresh, flush, retryFailed, retryOp, dropOp, getQuota: () => st.quota, refreshQuota, MAX_FILE, maxOf,
    getDay, listMonth, listDates, search, searchArchive, listChapters, listLocalChapters, getChapterBuilds, saveLocalChapter, deleteLocalChapter, syncChapters: syncChaptersToDrive, getMedia, fileAt, docSeen, keepDoc, processedMedia, nearFile: id => near.get(id) || null, dropNear: id => { near.delete(id); }, saveEntry, editEntry, deleteEntry, moveEntry, listOps: allOps, slimSent, cleanSent, tidy,
    coverOf: (mid, z) => covers ? covers.of(mid, z) : '', coverFiles: mid => covers ? covers.filesOf(mid) : { now: '', old: [] }, canCover: () => !!covers, setCover: (mid, blob) => blob ? covers.put(mid, blob) : covers.drop(mid), tidyCovers: () => covers ? covers.run() : Promise.resolve(),
    onCover: f => { coverFans.add(f); return () => coverFans.delete(f); },
    linkFiles, linkAccess, putLink, putCard, dropCards, dropLink, docPath, putLinkDoc, getLinks, setLink, pcLinkFiles,
    // розділи, видалені на ПК чи на цьому телефоні (посилання на них треба закрити)
    deletedChapters: async () => { const gone = await deletedChapterIds(); Object.keys(myDeleted()).forEach(id => gone.add(id)); return gone; },
    shrinkPhoto: b => shrinkImage ? shrinkImage(b) : Promise.resolve(b),  // копія фото до 1280 точок (для файлу глави)
    onChange: f => { subs.add(f); return () => subs.delete(f); }, state: snapshot,
    isSignedIn: () => sessionStatus() === 'ok', hasSession: () => !!sess.token, setOnline: v => set({ online: !!v }),
    getManifest: () => readJson('manifest.json', { ttl: 3600000 }).then(r => r.data),
    tidied: () => selfKept() ? kvGet('kplast').catch(() => null) : Promise.resolve(null),  // коли й чим скінчилося останнє розкладання (2.18.0)
    _test: { sha256Blob, classify }
  };
}

const api = { create, CloudError, sha256Blob };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GoogleDriveProvider = api;
})(typeof window !== 'undefined' ? window : globalThis);
