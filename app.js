'use strict';
/* Rozdily (мобільний; до 24.12.2026 — Chapters): повноцінний клієнт архіву + надійна черга відправки (Google Drive та Telegram). */
const VERSION = '2.29.0';
const CFG = window.CHAPTERS_CONFIG || {};
const GW = String(CFG.gateway || '').replace(/\/+$/, '');
if (CFG.test) document.documentElement.classList.add('is-test');  // тестова версія (config.js): позначка біля логотипа
const VER = `Rozdily · ${CFG.test ? 'тестова версія' : 'версія'} ${VERSION}`;
const TG_MAX_FILE = 50 * 1024 * 1024;
const TG_MAX_PHOTO = 10 * 1024 * 1024;
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hms = d => `${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''));
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};
const token = () => ls.get('lf_token', '');
const sz = b => (b >= 1e9 ? (b / 1e9).toFixed(1).replace('.', ',') + ' ГБ' : b >= 1e6 ? (b / 1e6).toFixed(1).replace('.', ',') + ' МБ' : Math.max(1, Math.round(b / 1e3)) + ' КБ');
// місце в Google Drive рахуємо, як сам Google (1 ГБ = 1024 МБ): безкоштовні «15 ГБ» мають бути саме 15
const gib = b => { const g = b / 2 ** 30, t = g >= 1000, v = t ? g / 1024 : g; return g < 0.1 ? 'менше 0,1 ГБ' : String(v >= 100 ? Math.round(v) : Math.round(v * 10) / 10).replace('.', ',') + (t ? ' ТБ' : ' ГБ'); };
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(navigator.userAgent);
const standalone = window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);

/* ---------- Google Drive ---------- */
const CLOUD = window.GoogleDriveProvider ? window.GoogleDriveProvider.create({ clientId: CFG.googleClientId || '', redirectUri: CFG.googleRedirectUri || '', rootName: CFG.rootName || '',
  // (2.18.0) архів без програми на ПК складає сам застосунок (keeper.js). strong — комп’ютер: з Drive можна брати й великі оригінали фото
  keeper: CFG.keeper === true, strong: () => !!window.matchMedia && matchMedia('(min-width: 901px) and (pointer: fine)').matches }) : null;
const DRIVE_MAX_FILE = (CLOUD && CLOUD.MAX_FILE) || 200e6;
const dest = () => (CLOUD && ls.get('lf_dest', 'drive') === 'drive') ? 'drive' : 'telegram';

let toastT;
// act — { text, run }: дія просто в повідомленні, наприклад «Повернути» (2.24.0)
function toast(t, act) {
  const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { e.hidden = true; }, act ? 7000 : 4000);
  if (act) { const b = document.createElement('button'); b.type = 'button'; b.textContent = act.text; b.onclick = () => { e.hidden = true; act.run(); }; e.append(b); }
}

/* ---------- навігація (4 розділи) ---------- */
// (2.17.0) широке вікно комп’ютера: wide.js показує архів, розділи й «Новий запис» по-своєму. null — звичайний вигляд
const wide = () => { const w = window.CSWide && window.CSWide.ref; return w && w.on() ? w : null; };
const sure = async (text, yes) => { const w = wide(); return w ? w.ask(text, yes) : confirm(text); };
const TITLES = { arch: 'Rozdily', chapters: 'Розділи', search: 'Пошук', settings: 'Налаштування' };
let currentNav = 'arch';
function showNav(name) {
  const w = wide(); if (w) w.leave(name);
  currentNav = name;
  ['arch', 'chapters', 'search', 'settings'].forEach(k => {
    const el = $('#tab-' + k);
    if (el) el.hidden = k !== name;
  });
  document.querySelectorAll('#bottom-nav button').forEach(b => b.classList.toggle('on', b.dataset.nav === name));
  $('#page-title').textContent = TITLES[name] || 'Rozdily'; $('#logo').setAttribute('aria-label', $('#page-title').textContent + '. Як це працює');
  // «+» в архіві додає запис, а в розділах — новий розділ (2.26.0)
  const plus = $('#fab-add'); if (plus) { plus.hidden = name !== 'arch' && name !== 'chapters'; plus.setAttribute('aria-label', name === 'chapters' ? 'Новий розділ' : 'Додати запис'); }
  if (w) w.nav(name); else window.scrollTo(0, 0);
  if (name === 'chapters' && cloudViewRef) cloudViewRef.atChapters();
  window.CSFrost.show(name === 'arch');  // м’яке світло за плашками — лише в архіві (frost.js)
}
document.querySelectorAll('#bottom-nav button').forEach(b => { b.onclick = () => showNav(b.dataset.nav); });

/* ---------- черга в IndexedDB (Telegram) ---------- */
let dbp;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('chapters-mobile', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('q', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('q', mode), o = fn(t.objectStore('q')); t.oncomplete = () => res(o && o.result); t.onerror = () => rej(t.error); }); };
const dbAll = () => tx('readonly', s => s.getAll());
const dbPut = e => tx('readwrite', s => s.put(e));
const dbDel = id => tx('readwrite', s => s.delete(id));

/* ---------- підключення і банер ---------- */
function banner(html, onBtn, btnText) {
  const b = $('#banner');
  if (!html) { b.hidden = true; return; }
  b.hidden = false; b.textContent = '';
  const p = document.createElement('div'); p.textContent = html; b.append(p);
  if (onBtn) { const x = document.createElement('button'); x.className = 'chip'; x.type = 'button'; x.textContent = btnText; x.onclick = onBtn; b.append(x); }
}
function setNet(s) { const d = $('#net'); if (d) d.className = 'dot' + (s === 'ok' ? ' ok' : s === 'off' ? ' off' : s === 'warn' ? ' warn' : ''); }
function refreshBanner() {
  if (dest() === 'drive') {
    if (!CLOUD) return banner('');
    const cs = CLOUD.state();
    if (cs.status === 'signed_out') return banner('');
    if (asksIn(cs)) return banner('Google просить увійти ще раз. Записи на місці, нові підуть після входу.', () => CLOUD.resume().catch(() => showNav('arch')), 'Увійти');
    if (cs.folder === 'missing') return banner('Немає доступу до папки Rozdily у Google Drive. ' + (cs.pc ? 'Перевір синхронізацію на комп’ютері.' : 'Вийди з Google і увійди знову.'), () => showNav('settings'), 'Налаштування');
    if (!cs.online || !navigator.onLine) return banner('Немає інтернету. Показую збережену копію; нові записи підуть після відновлення зв’язку.');
    return banner('');
  }
  if (!GW || GW.includes('ВАШ-')) return banner('Не вказано адресу Worker у config.js.');
  if (isIOS && !standalone) return banner('Додай Rozdily на початковий екран, щоб підключити Telegram.');
  if (!token()) return banner('Telegram не підключено.', () => showNav('settings'), 'Налаштувати');
  banner('');
}
// Google справді чекає на людину (а не вхід саме продовжується без неї)
const asksIn = s => s.status === 'expired' && !s.renewing;
async function ping() {
  if (dest() === 'drive') {
    const cs = CLOUD ? CLOUD.state() : { status: 'signed_out', online: false };
    setNet(cs.status === 'ok' ? (cs.online ? 'ok' : 'off') : asksIn(cs) ? 'warn' : '');
    return;
  }
  if (!GW || !token()) { setNet(''); return; }
  try {
    const r = await fetch(GW + '/ping', { headers: { Authorization: 'Bearer ' + token() } });
    if (r.status === 401) { ls.del('lf_token'); setNet(''); refreshBanner(); drawPair(); return; }
    setNet(r.ok ? 'ok' : 'off');
  } catch (e) { setNet('off'); }
}

/* ---------- файли: типи, назви, стиснення, ліміти ---------- */
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/mpeg': 'mp3', 'audio/webm': 'webm' };
const extOf = (name, type) => ((name || '').includes('.') ? name.split('.').pop().toLowerCase() : '') || EXT[(type || '').toLowerCase()] || 'bin';
function classify(f) {
  const t = (f.type || '').toLowerCase(), e = extOf(f.name, t);
  if (t.startsWith('image/') || ['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'gif', 'avif'].includes(e)) return 'image';
  if (t.startsWith('video/') || ['mp4', 'mov', 'm4v', 'webm'].includes(e)) return 'video';
  if (t.startsWith('audio/') || ['m4a', 'mp3', 'wav', 'ogg', 'aac', 'flac', 'opus'].includes(e)) return 'audio';
  return 'file';
}
function niceName(f, prefix, i) {
  const n = (f.name || '').trim();
  if (n && !/^(image|photo|video|blob|file)\.\w+$/i.test(n)) return n;
  return `${prefix}_${hms(new Date())}_${i}.${extOf(n, f.type)}`;
}
function compress(file, max = 2560, q = 0.85) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      c.toBlob(b => { URL.revokeObjectURL(url); b ? res(b) : rej(new Error('toBlob')); }, 'image/jpeg', q);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('decode')); };
    img.src = url;
  });
}
/* Обкладинка відео: кадр приблизно з першої секунди, до 640 точок по довшому боці (data:image/jpeg).
   Телефон робить її сам, щойно людина обрала відео: у записі одразу видно кадр, а не сіре поле.
   iPhone (2.4.1): не вантажить кадри, поки відео не запустити, а перший знімок кадру в нього часто порожній.
   Тому: файл із явним типом відео → адреса з «#t=0.1» → якщо кадрів нема, на мить запускаємо без звуку →
   кілька спроб «перейти на кадр і зняти» (чорний кадр не беремо) → інші способи взяти кадр. Не довше ~12 секунд.
   Повертає { url, w, h, cover, diag }: url порожній, якщо не вийшло; cover — той самий кадр, але чіткий, до 1280 точок (2.18.0; лише коли
   архів складає сам застосунок); diag — короткий код кроків (без назви файлу),
   для перевірок (на екрані його не показуємо з 2.10.4). Значення: тип файлу; M ширина×висота/стан; f, w — запасні
   способи відкрити; R — помилка відкриття; T — не дочекались; L — кадри є без запуску; P — запуск допоміг;
   Pt — запуск не відповів; X… — запуск заборонено; r — стан перед знімками; S/Sn — перехід на кадр (вдався / ні);
   ok/b/k/E… — знімок (вдався / порожній / чорний / помилка); I…, F… — інші способи; у кінці — скільки мс тривало */
const waitEv = (el, evs, ms) => new Promise(res => {
  let t = 0; const h = ev => done(ev.type);
  const done = r => { clearTimeout(t); evs.forEach(e => el.removeEventListener(e, h)); res(r); };
  evs.forEach(e => el.addEventListener(e, h)); t = setTimeout(() => done('timeout'), ms);
});
async function videoPoster(file, max = 640, sharp = CFG.keeper === true ? 1280 : 0) {
  const t0 = Date.now(), log = [(file.type || '-').replace('video/', '')];
  // без типу (так буває з файлами iPhone) браузер може не відкрити відео: даємо тип за розширенням, файл при цьому не копіюється
  const src = /^video\//.test(file.type || '') ? file : new Blob([file], { type: /\.mov$/i.test(file.name || '') ? 'video/quicktime' : 'video/mp4' });
  const v = document.createElement('video'), url = URL.createObjectURL(src);
  const out = (u, w, h, cover) => {
    try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) {}
    v.remove(); URL.revokeObjectURL(url);
    return { url: u || '', w: w || 0, h: h || 0, cover: cover || null, diag: log.join(' ') + ' ' + (Date.now() - t0) + 'ms' };
  };
  const play = () => { try { return Promise.resolve(v.play()).then(() => 'P', e => 'X' + String((e && e.name) || '').slice(0, 3)); } catch (e) { return Promise.resolve('X!'); } };
  try {
    v.muted = true; v.defaultMuted = true; v.playsInline = true;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
    v.preload = 'auto';
    v.style.cssText = 'position:fixed;left:0;bottom:0;width:48px;height:48px;opacity:.01;pointer-events:none;z-index:-1';
    document.body.append(v);
    // «#t=0.1» — відомий прийом для iPhone: так він сам підвантажує кадр, навіть без запуску відео
    v.src = url + '#t=0.1'; try { v.load(); } catch (e) {}
    if (v.readyState < 1) {
      let r = await waitEv(v, ['loadedmetadata', 'error'], 3000);
      if (r === 'error') { log.push('f'); v.src = url; try { v.load(); } catch (e) {} r = await waitEv(v, ['loadedmetadata', 'error'], 3000); }  // раптом телефон не зрозумів «#t=»
      if (r === 'timeout') { log.push('w'); play(); r = await waitEv(v, ['loadedmetadata', 'error'], 3000); }
      if (r !== 'loadedmetadata') { log.push(r === 'error' ? 'R' + (v.error ? v.error.code : '') : 'T'); return out(); }
    }
    const w = v.videoWidth, h = v.videoHeight; log.push('M' + w + 'x' + h + '/' + v.readyState);
    if (!w || !h) return out();
    const sized = side => { const k = Math.min(1, side / Math.max(w, h)), x = document.createElement('canvas'); x.width = Math.max(1, Math.round(w * k)); x.height = Math.max(1, Math.round(h * k)); return x; };
    const c = sized(Math.max(max, sharp)), g = c.getContext('2d', { willReadFrequently: true });
    // знімок кадру: ok — є картинка, b — порожньо, k — суцільно чорне, E… — помилка браузера
    const shoot = s => {
      try {
        g.clearRect(0, 0, c.width, c.height); g.drawImage(s, 0, 0, c.width, c.height);
        const px = g.getImageData(0, 0, c.width, c.height).data; let seen = false;
        for (let i = 0; i < px.length; i += 4 * 97) if (px[i + 3]) { seen = true; if (px[i] > 8 || px[i + 1] > 8 || px[i + 2] > 8) return 'ok'; }
        return seen ? 'k' : 'b';
      } catch (e) { return 'E' + String((e && e.name) || '?').slice(0, 3); }
    };
    const done = async () => {
      if (sharp <= max) return out(c.toDataURL('image/jpeg', 0.7), w, h);
      const s = sized(max); s.getContext('2d').drawImage(c, 0, 0, s.width, s.height);
      return out(s.toDataURL('image/jpeg', 0.7), w, h, await new Promise(res => c.toBlob(res, 'image/jpeg', 0.82)));
    };
    if (v.readyState < 2) {  // кадрів ще немає: трохи чекаємо, а тоді на мить запускаємо відео без звуку — так iPhone їх вантажить
      await waitEv(v, ['loadeddata', 'canplay', 'seeked'], 1200);
      if (v.readyState < 2) {
        const r = await Promise.race([waitEv(v, ['playing', 'timeupdate', 'loadeddata'], 2500), play().then(x => x === 'P' ? new Promise(() => {}) : x)]);
        log.push(r === 'timeout' ? 'Pt' : r[0] === 'X' ? r : 'P');
      } else log.push('L');
    }
    try { v.pause(); } catch (e) {}
    log.push('r' + v.readyState);
    // куди переходити: не найперший кадр (на початку часто чорне), поруч ще раз (у Safari перший знімок часто порожній),
    // а якщо там темно — середина і кінець відео
    const d = isFinite(v.duration) && v.duration > 0.3 ? v.duration : 0, base = d ? Math.min(1, d / 3) : 0;
    const spots = d > 2.5 ? [base, base + 0.04, d * 0.5, d * 0.8] : [base, base + 0.04, base + 0.08, base + 0.12];
    shoot(v);  // перший знімок у Safari лише готує видачу кадрів і часто порожній
    for (let i = 0; i < spots.length && Date.now() - t0 < 12000; i++) {
      const at = spots[i];
      if (Math.abs(v.currentTime - at) > 0.001) { v.currentTime = at; log.push((await waitEv(v, ['seeked'], 2000)) === 'seeked' ? 'S' : 'Sn'); }
      await new Promise(res => { let f = false; const go = () => { if (!f) { f = true; res(); } }; if (v.requestVideoFrameCallback) try { v.requestVideoFrameCallback(go); } catch (e) {} setTimeout(go, 250); });
      const r = shoot(v); log.push(r);
      if (r === 'ok') return done();
    }
    // інші способи взяти кадр: на деяких телефонах вони спрацьовують, коли звичайний ні
    if (window.createImageBitmap) {
      try {
        const b = await Promise.race([createImageBitmap(v), new Promise((_, no) => setTimeout(() => no(new Error('t')), 2000))]);
        const r = shoot(b); if (b.close) b.close(); log.push('I' + r); if (r === 'ok') return done();
      } catch (e) { log.push('I!'); }
    }
    if (window.VideoFrame) {
      try { const f = new VideoFrame(v), r = shoot(f); f.close(); log.push('F' + r); if (r === 'ok') return done(); } catch (e) { log.push('F!'); }
    }
    return out('', w, h);  // кадру немає, але форма відео відома
  } catch (e) { log.push('!' + String((e && e.name) || '')); return out(); }
}
let posterQ = Promise.resolve(null);
const queuePoster = f => (posterQ = posterQ.catch(() => null).then(() => videoPoster(f)).catch(() => null));  // по одному відео за раз: так менше пам’яті
function fileLimitError(it) {
  const f = it.file, name = f.name || 'без назви';
  if (dest() === 'drive') {
    if (isBig(it)) {
      if (f.size > BIG_MAX) return `Відео «${name}» (${sz(f.size)}) завелике: можна до 4 ГБ.`;
      if (it.plan === undefined) return '';  // ще дивимося, якою вийде копія
      if (!copySize(it) && !canOrig(it)) return CLOUD.state().pc ? `Відео «${name}» (${sz(f.size)}) завелике: програма на комп’ютері поки приймає до ${sz(topSize())}. Онови її.` : `Відео «${name}» (${sz(f.size)}) можна додати, лише коли є зв’язок із Google Drive.`;
    } else if (f.size > DRIVE_MAX_FILE) return `Файл «${name}» (${sz(f.size)}) завеликий: поки що можна до 200 МБ.`;
    const q = CLOUD && CLOUD.getQuota ? CLOUD.getQuota() : null, need = sendSize(it);
    if (q && q.limit != null && q.available != null && need > q.available) return `У Google Drive недостатньо місця для «${name}» (потрібно ${sz(need)}, доступно ${sz(q.available)}).`;
    return '';
  }
  const compressible = it.kind === 'image' && ls.get('lf_pmode', 'original') === 'compressed' && extOf(f.name, f.type) !== 'gif';
  if (f.size > TG_MAX_FILE && !compressible) return `Файл «${name}» (${sz(f.size)}) перевищує ліміт Telegram (50 МБ). Обери Google Drive у налаштуваннях.`;
  return '';
}

/* ---------- завелике відео (2.25.0) ----------
   Відео понад 200 МБ іде хорошою копією: Full HD, у кілька разів легша, на око майже така сама. Її перед самою відправкою робить телефон
   (lite-video.js), а оригінал лишається в галереї. Хто хоче, надсилає сам оригінал. it.plan — якою вийде копія: { size }; null — не вийде;
   undefined — ще дивимося. Програма на комп’ютері до 3.25 бере лише 200 МБ: довге відео для неї стискаємо сильніше, але не більш як удвічі */
const BIG_MAX = 4e9; let vway = 'copy';
const isBig = it => dest() === 'drive' && it.kind === 'video' && it.file.size > DRIVE_MAX_FILE, topSize = () => CLOUD.maxOf('video');
const copySize = it => it.plan && it.plan.size / 2 <= topSize() * 0.95 ? Math.min(it.plan.size, topSize() * 0.95) : 0, canOrig = it => it.file.size <= topSize();
const wayOf = it => copySize(it) && (vway === 'copy' || !canOrig(it)) ? 'copy' : 'orig', sendSize = it => isBig(it) && wayOf(it) === 'copy' ? copySize(it) : it.file.size;
const planFor = it => it.planP || (it.planP = (window.LiteVideo ? LiteVideo.plan(it.file) : Promise.resolve(null)).catch(() => null).then(p => {
  it.plan = p; if (!tray.includes(it)) return;
  drawTray(); const err = fileLimitError(it); if (err) toast(err);
}));
const times = k => k < 2 ? '' : k === 2 ? 'удвічі ' : k === 3 ? 'утричі ' : `у ${k} ${k % 10 > 1 && k % 10 < 5 && (k < 12 || k > 14) ? 'рази' : 'разів'} `;
function updBig() {
  const box = $('#bigv'), list = tray.filter(it => isBig(it) && !fileLimitError(it)); if (!box) return;
  box.hidden = !list.length; PANEL.classList.toggle('has-big', !!list.length); if (!list.length) return;
  list.forEach(planFor);
  const wait = list.some(it => it.plan === undefined), can = !wait && list.some(copySize), all = f => list.reduce((n, it) => n + f(it), 0), copy = all(it => copySize(it) || it.file.size), orig = all(it => it.file.size), own = list.every(canOrig), on = vway === 'copy' || !own ? 'copy' : 'orig';
  box.querySelector('.seg').hidden = !wait && !can;
  box.querySelectorAll('button').forEach(b => {
    const w = b.dataset.w; b.classList.toggle('on', w === on); b.setAttribute('aria-pressed', String(w === on)); b.disabled = w === 'orig' && !own;
    b.querySelector('small').textContent = w === 'orig' ? sz(orig) : wait ? '…' : '≈ ' + (copy >= 1e9 ? sz(copy) : Math.max(1, Math.round(copy / 1e7)) * 10 + ' МБ');
  });
  box.querySelector('p').textContent = !wait && !can ? 'Легшої копії цього відео не вийде, тож надішлеться сам оригінал.'
    : on === 'orig' ? `Без жодних змін, але ${times(Math.round(orig / copy))}важче: довше надсилається й займає більше місця в Google Drive.`
    : `Full HD, на око майже не відрізнити. Оригінал лишається тільки ${isIOS || isAndroid ? 'в галереї телефона' : 'на цьому пристрої'}: в архіві буде ця копія.` + (own ? '' : CLOUD.state().pc ? ' Щоб надсилати такі відео оригіналом, онови програму на комп’ютері.' : ' Оригінал можна обрати, коли є зв’язок із Google Drive.');
}
if ($('#bigv')) {
  $('#bigv').onclick = e => { const b = e.target.closest('button[data-w]'); if (b && !b.disabled) { vway = b.dataset.w; drawTray(); } };
  if (CLOUD && CLOUD.onChange) CLOUD.onChange(() => { if (!$('#bigv').hidden) updBig(); });  // щойно дізналися, скільки бере програма на комп’ютері
}

/* ---------- плаваюча кнопка «+», меню та форма додавання ---------- */
let tray = []; // {file, kind, url}
const PANEL = document.querySelector('#composer-sheet .comp-panel');  // сама форма: у широкому вікні вона переходить на сторінку дня (wide.js)
/* Тип запису (2.6.0): «Замітка» — фото чи відео з коротким підписом; «Публікація» — фото й відео,
   під ними повний текст і голосове, одним цілим. Перемикач видно, коли у записі є фото чи відео. Тип завжди обирає
   людина: застосунок нічого не підказує й підпис не обрізає. Два файли й більше — завжди публікація.
   Голосове чи кружечок із текстом без фото — це замітка: текст під ними в тому ж стилі, що підпис під фото */
let ptype = 'note';
const isCircleFile = f => /^circle_/i.test((f && f.name) || '');
const visualItems = () => tray.filter(x => (x.kind === 'image' || x.kind === 'video') && !isCircleFile(x.file));
function updType() {
  const box = $('#ptype'); if (!box) return;
  const show = visualItems().length > 0, many = tray.length > 1;
  if (many) ptype = 'post';
  box.hidden = !show;
  box.querySelectorAll('button[data-t]').forEach(b => {
    const on = b.dataset.t === ptype;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (b.dataset.t === 'note') b.disabled = many;
  });
  const hint = $('#ptype-hint');
  if (hint) {
    hint.hidden = !show;
    hint.textContent = !show ? '' : many ? 'Кілька файлів — це завжди публікація' : ptype === 'post' ? 'Фото, під ним текст і голосове — одним цілим' : 'Фото з коротким підписом';
  }
  const t = $('#txt'); if (t) t.placeholder = show && ptype === 'note' ? 'Підпис (за бажанням)' : (wide() && wide().hint()) || 'Про що розкажеш?';
}
if ($('#ptype')) $('#ptype').onclick = e => {
  const b = e.target.closest('button[data-t]');
  if (!b || b.disabled) return;
  ptype = b.dataset.t; updType();
};
/* День нового запису (2.6.0): якщо в «День» відкрито якийсь день — саме він. Інакше сьогодні. У майбутні дні не можна */
const MON_GEN = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const longDay = ds => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ds || ''); return m ? `${+m[3]} ${MON_GEN[+m[2] - 1]} ${m[1]}` : ds; };
function contextDay() {
  const t = isoDay(new Date()), c = cloudViewRef && cloudViewRef.current ? cloudViewRef.current() : null;
  return currentNav === 'arch' && c && c.mode === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(c.day || '') && c.day <= t ? c.day : t;
}
const FUTURE_MSG = 'У майбутні дні додавати записи не можна.';
/* Своя обкладинка відео (2.27.0, covers.js): фото з галереї замість кадру, обрізане під форму самого відео (crop.js). Кружечку вона не потрібна.
   it.own — { blob, url }; у сам запис вона не йде, лежить у Google Drive окремо */
const canOwn = it => it.kind === 'video' && !isCircleFile(it.file) && dest() === 'drive' && !!(window.CSCrop && CLOUD && CLOUD.canCover && CLOUD.canCover());
const noOwn = it => { if (it.own) URL.revokeObjectURL(it.own.url); it.own = null; };
async function pickOwn(it) {
  const b = await window.CSCrop.pick({ ratio: (it.posterP || Promise.resolve()).then(() => it.dim || 0), bad: () => toast('Це фото тут не відкривається. Вибери інше.') });
  if (!b || !tray.includes(it)) return;
  noOwn(it); it.own = { blob: b, url: URL.createObjectURL(b) }; drawTray();
}
function drawTray() {
  const t = $('#tray'); t.textContent = '';
  tray.forEach((it, i) => {
    const warn = fileLimitError(it);
    const row = document.createElement('div');
    if (it.kind === 'image') {
      row.className = 'ti ti-photo' + (warn ? ' warn' : '');
      const im = document.createElement('img'); im.src = it.url; im.alt = ''; row.append(im);
      if (warn) { const tw = document.createElement('small'); tw.className = 'tw ti-photo-warn'; tw.textContent = warn; row.append(tw); }
      const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Прибрати');
      x.onclick = () => { if (it.url) URL.revokeObjectURL(it.url); tray.splice(i, 1); drawTray(); };
      row.append(x); t.append(row);
    } else if (voiceLen.has(it.file) && cloudViewRef) {
      // голосове, записане тут: слухаємо його тим самим програвачем, що й у стрічці (2.24.0)
      row.className = 'ti ti-voice' + (it.play ? '' : ' new');
      if (!it.play) it.play = cloudViewRef.voice({ id: it.file.name, name: it.file.name, blob: it.file, duration: voiceLen.get(it.file), own: true });
      const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Прибрати голосове');
      x.onclick = () => { drop(it); drawTray(); };
      row.append(it.play, x); t.append(row);
    } else {
      const can = !warn && canOwn(it), own = can && it.own;
      row.className = 'ti' + (it.doc && it.poster ? ' ti-doc' : '') + (own ? ' own' : '') + (warn ? ' warn' : '');
      if (own || it.poster) { const im = document.createElement('img'); im.src = own ? own.url : it.poster.url; im.alt = ''; if (it.doc) im.className = 'doc'; row.append(im); }
      else { const ic = document.createElement('div'); ic.className = 'ic'; ic.textContent = it.kind === 'video' ? (/^circle_/i.test(it.file.name || '') ? 'Кружок' : 'Відео') : it.kind === 'audio' ? 'Аудіо' : isPdfFile(it.file) ? 'PDF' : 'Файл'; row.append(ic); }
      const sp = document.createElement('span'); sp.textContent = it.file.name || 'файл';
      const sm = document.createElement('small'); sm.textContent = ' · ' + (it.doc ? window.CSDocs.pagesOf(it.doc.pages) + ', ' : '') + sz(it.file.size); sp.append(sm);
      if (warn) { const tw = document.createElement('small'); tw.className = 'tw'; tw.textContent = warn; sp.append(tw); }
      if (can) {
        const w = document.createElement('div'), c = document.createElement('div'), b = (text, fn) => { const n = document.createElement('button'); n.type = 'button'; n.textContent = text; n.onclick = fn; c.append(n); }; w.className = 'ti-w'; c.className = 'ti-cov';
        b(own ? 'Інша обкладинка' : 'Своя обкладинка', () => pickOwn(it)); if (own) b('Прибрати', () => { noOwn(it); drawTray(); });
        w.append(sp, c); row.append(w);
      } else row.append(sp);
      const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Прибрати');
      x.onclick = () => { drop(it); drawTray(); };
      row.append(x); t.append(row);
    }
  });
  updType();
  updBig();
  updCompReady();
}
const isPdfFile = f => window.PdfDoc.is(f.name, f.type);
const hushItem = it => { if (it.url) URL.revokeObjectURL(it.url); if (it.play) it.play._off(); noOwn(it); };
function drop(it) { const i = tray.indexOf(it); if (i < 0) return false; hushItem(it); tray.splice(i, 1); return true; }
function addFiles(files, openAfter) {
  let firstErr = '';
  for (const f of files) {
    const kind = classify(f);
    const it = { file: f, kind, url: kind === 'image' || kind === 'audio' ? URL.createObjectURL(f) : '' };
    if (kind === 'video') it.posterP = queuePoster(f).then(p => {
      it.poster = p && p.url ? p : null; it.dim = p && p.w > 0 && p.h > 0 ? p.w / p.h : 0;
      if (tray.includes(it)) drawTray();
      return it.poster;
    }).catch(() => null);
    // документ PDF: обкладинка — його перша сторінка (2.23.0). Не вийшло (немає зв’язку, пароль) — запис піде без неї
    else if (isPdfFile(f)) it.posterP = window.CSDocs.ready(f).then(d => {
      it.doc = d; it.poster = d.url ? { url: d.url, cover: d.blob } : null;
      if (tray.includes(it)) drawTray();
      return it.poster;
    }).catch(() => null);
    tray.push(it);
    if (!firstErr) firstErr = fileLimitError(it);
  }
  const hasPhoto = Array.from(files).some(f => classify(f) === 'image');
  drawTray();
  if (firstErr) toast(firstErr);
  if (openAfter && files.length) openComposer('media');
  if (hasPhoto || tray.some(x => x.kind === 'image')) {
    requestAnimationFrame(() => setComposerFull(true));
  }
}

const CS_SHORT_MON = ['січ.', 'лют.', 'бер.', 'квіт.', 'трав.', 'черв.', 'лип.', 'серп.', 'вер.', 'жовт.', 'лист.', 'груд.'];
function updDayLabel() {
  const lbl = $('#day-label');
  const inp = $('#day');
  if (!lbl || !inp) return;
  const v = inp.value || isoDay(new Date());
  if (v === isoDay(new Date())) { lbl.textContent = 'Сьогодні'; return; }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) { lbl.textContent = v; return; }
  const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
  const curY = new Date().getFullYear();
  lbl.textContent = d + ' ' + (CS_SHORT_MON[mo] || '') + (y !== curY ? ' ' + y : '');
}
function updCompReady() {
  const ready = ($('#txt') && $('#txt').value.trim().length > 0) || tray.length > 0;
  if ($('#send')) $('#send').classList.toggle('is-ready', ready);
  const panel = PANEL;
  if (panel) panel.classList.toggle('has-media', tray.length > 0);
}

let compCloseTimer = null;
function setComposerFull(isFull) {
  const panel = PANEL;
  if (!panel) return;
  panel.classList.toggle('is-full', !!isFull);
  panel.style.height = '';
  panel.style.transform = '';
}
function openComposer(mode, presetDate) {
  $('#add-menu').hidden = true;
  // день: той, з якого відкрили (кнопка «Додати в цей день» або «+» у відкритому дні), інакше сьогодні; майбутніх днів не буває
  const today = isoDay(new Date());
  let d = presetDate || contextDay();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > today) d = today;
  const w = wide(); if (w && w.compose(presetDate ? d : '')) return;  // форма вже стоїть на сторінці цього дня
  $('#day').value = d; $('#day').max = today;
  updDayLabel();
  updType();
  updCompReady();
  $('#comp-title').textContent = 'Новий запис';
  if ($('#circle-box')) $('#circle-box').hidden = true;
  const sheet = $('#composer-sheet');
  const panel = PANEL;
  if (compCloseTimer) { clearTimeout(compCloseTimer); compCloseTimer = null; }
  sheet.classList.remove('is-dragging');
  sheet.style.background = '';
  sheet.style.backdropFilter = '';
  sheet.style.webkitBackdropFilter = '';
  if (panel) {
    panel.classList.remove('is-full', 'is-dragging');
    panel.style.height = '';
    panel.style.transform = '';
  }
  document.documentElement.classList.add('sheet-open');
  document.body.classList.add('sheet-open');
  if (panel) panel.classList.remove('is-recording-circle');
  sheet.hidden = false;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      sheet.classList.add('is-open');
      if (tray.some(x => x.kind === 'image')) setComposerFull(true);
      if (w) $('#txt').focus({ preventScroll: true });
      if (mode === 'voice') startRec();
    });
  });
}
function closeComposer() {
  endRec();
  stopCircleRec(true);
  if ($('#attach-menu')) { $('#attach-menu').hidden = true; $('#battach').setAttribute('aria-expanded', 'false'); }
  const sheet = $('#composer-sheet');
  const panel = PANEL;
  sheet.classList.remove('is-open', 'is-dragging');
  sheet.style.background = '';
  sheet.style.backdropFilter = '';
  sheet.style.webkitBackdropFilter = '';
  if (panel) {
    panel.classList.remove('is-dragging');
    panel.style.height = '';
    panel.style.transform = '';
  }
  if ($('#txt')) $('#txt').blur();
  if (compCloseTimer) clearTimeout(compCloseTimer);
  compCloseTimer = setTimeout(() => {
    sheet.hidden = true;
    if (panel) panel.classList.remove('is-full');
    document.documentElement.classList.remove('sheet-open');
    document.body.classList.remove('sheet-open');
    compCloseTimer = null;
  }, 340);
}

/* --- Two-detent (half ↔ full) & swipe-to-dismiss gestures for #composer-sheet --- */
(function bindComposerGestures() {
  const sheet = $('#composer-sheet');
  if (!sheet) return;
  const panel = PANEL;
  if (!panel) return;
  const handle = sheet.querySelector('.comp-handle-zone');
  let drag = null;

  panel.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || wide()) return;
    const t = e.target;
    const onChrome = !!(t.closest && (t.closest('.comp-handle-zone') || t.closest('.comp-ph')));
    const body = panel.querySelector('.comp-body');
    const txt = $('#txt');
    const onInputTop = (t === txt || (body && body.contains(t))) && (!body || body.scrollTop <= 0) && (!txt || txt.scrollTop <= 0);
    if (!onChrome && !onInputTop) return;
    if (t.closest && (t.closest('.date-chip') || t.closest('button') || t.closest('.attach-menu'))) return;
    const vh = window.innerHeight || 800;
    const startH = panel.getBoundingClientRect().height;
    drag = {
      y0: e.touches[0].clientY,
      t0: Date.now(),
      dy: 0,
      onChrome,
      moved: false,
      startH,
      wasFull: panel.classList.contains('is-full'),
      halfH: Math.max(290, vh * 0.5),
      fullH: Math.max(420, vh - 10),
    };
  }, { passive: true });

  panel.addEventListener('touchmove', (e) => {
    if (!drag || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - drag.y0;
    if (!drag.moved) {
      if (Math.abs(dy) < 6) return;
      // Only hijack scroll inside textarea when dragging clearly down from top or up on chrome
      if (!drag.onChrome && dy > 0) {
        drag.moved = true;
      } else if (drag.onChrome) {
        drag.moved = true;
      } else {
        drag = null;
        return;
      }
      panel.classList.add('is-dragging');
      sheet.classList.add('is-dragging');
    }
    drag.dy = dy;
    if (dy < 0) {
      // Swipe up → expand toward full screen
      const h = Math.min(drag.fullH, drag.startH - dy);
      panel.style.height = h + 'px';
      panel.style.transform = 'translate3d(0, 0, 0)';
    } else if (drag.wasFull) {
      // Swipe down from full → shrink toward half
      const h = drag.startH - dy;
      if (h >= drag.halfH) {
        panel.style.height = h + 'px';
        panel.style.transform = 'translate3d(0, 0, 0)';
      } else {
        panel.style.height = drag.halfH + 'px';
        panel.style.transform = 'translate3d(0, ' + (drag.halfH - h) + 'px, 0)';
      }
    } else {
      // Swipe down from half → slide sheet down to dismiss
      panel.style.height = drag.startH + 'px';
      panel.style.transform = 'translate3d(0, ' + dy + 'px, 0)';
      const alpha = Math.max(0, 0.62 * (1 - dy / Math.max(220, drag.halfH)));
      sheet.style.backgroundColor = 'rgba(0, 0, 0, ' + alpha.toFixed(3) + ')';
    }
    if (e.cancelable) e.preventDefault();
  }, { passive: false });

  const endDrag = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    sheet.classList.remove('is-dragging');
    panel.classList.remove('is-dragging');
    sheet.style.backgroundColor = '';
    if (!d.moved) return;
    const dt = Math.max(1, Date.now() - d.t0);
    const v = d.dy / dt; // px/ms
    if (d.dy < -60 || v < -0.55) {
      setComposerFull(true);
    } else if (d.wasFull && (d.dy > 75 || v > 0.55)) {
      if (d.dy > d.fullH - d.halfH + 90 || v > 1.2) {
        closeComposer();
      } else {
        setComposerFull(false);
      }
    } else if (!d.wasFull && (d.dy > 85 || v > 0.55)) {
      closeComposer();
    } else {
      setComposerFull(d.wasFull);
    }
  };
  panel.addEventListener('touchend', endDrag, { passive: true });
  panel.addEventListener('touchcancel', endDrag, { passive: true });

  // Block scroll/pull-to-refresh bleed-through on blurred backdrop
  sheet.addEventListener('touchmove', (e) => {
    if (e.target === sheet && e.cancelable) e.preventDefault();
  }, { passive: false });

  if (handle) {
    handle.addEventListener('click', () => {
      if (!wide()) setComposerFull(!panel.classList.contains('is-full'));
    });
  }
})();

if ($('#txt')) $('#txt').addEventListener('input', updCompReady);
if ($('#day')) $('#day').addEventListener('change', () => {
  // iPhone не завжди зважає на max у виборі дати: майбутній день повертаємо на сьогодні
  const t = isoDay(new Date()), inp = $('#day');
  if (!inp.value) inp.value = t;
  else if (inp.value > t) { inp.value = t; toast(FUTURE_MSG); }
  updDayLabel();
});

$('#fab-add').onclick = () => { if (currentNav === 'chapters' && cloudViewRef) cloudViewRef.newChapter(); else openComposer('note'); };
$('#amx').onclick = () => { $('#add-menu').hidden = true; };
$('#add-menu').onclick = e => { if (e.target.id === 'add-menu') $('#add-menu').hidden = true; };
if ($('#cmx')) $('#cmx').onclick = closeComposer;
$('#composer-sheet').onclick = e => { if (e.target.id === 'composer-sheet') closeComposer(); };

document.querySelectorAll('#add-menu [data-add]').forEach(btn => {
  btn.onclick = () => {
    const t = btn.dataset.add;
    $('#add-menu').hidden = true;
    if (t === 'note') openComposer('note');
    else if (t === 'voice') openComposer('voice');
    else if (t === 'photo') $('#iph').click();
    else if (t === 'video') $('#ivid').click();
    else if (t === 'audio') $('#iaud').click();
    else if (t === 'file') $('#ifi').click();
  };
});

if ($('#battach')) {
  $('#battach').onclick = e => {
    e.stopPropagation();
    if ($('#attach-menu')) $('#attach-menu').hidden = true;
    $('#ifi').click();
  };
  document.addEventListener('click', e => {
    const m = $('#attach-menu');
    if (m && !m.hidden && !e.target.closest('.attach-wrap')) {
      m.hidden = true;
      $('#battach').setAttribute('aria-expanded', 'false');
    }
  });
}
if ($('#bmic')) $('#bmic').onclick = () => startRec();
if ($('#bcircle')) {
  $('#bcircle').onclick = () => {
    $('#circle-box').hidden = false;
    const panel = PANEL;
    if (panel) panel.classList.add('is-recording-circle');
    setComposerFull(true);
    toggleCircleRec();
  };
}
const closeAttach = () => { if ($('#attach-menu')) { $('#attach-menu').hidden = true; $('#battach').setAttribute('aria-expanded', 'false'); } };
if ($('#bph')) $('#bph').onclick = () => { closeAttach(); $('#iph').click(); };
if ($('#bvid')) $('#bvid').onclick = () => { closeAttach(); $('#ivid').click(); };
if ($('#baud')) $('#baud').onclick = () => { closeAttach(); $('#iaud').click(); };
if ($('#bfi')) $('#bfi').onclick = () => { closeAttach(); $('#ifi').click(); };
['#iph', '#ivid', '#iaud', '#ifi'].forEach(s => {
  $(s).onchange = e => {
    const files = Array.from(e.target.files);
    e.target.value = '';
    addFiles(files, $('#composer-sheet').hidden);
  };
});

/* ---------- обробка голосу (шумодав + фільтр + компресор) ---------- */
const VOICE_AUDIO_OPTS = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
  sampleRate: { ideal: 48000 }
};

async function createVoiceChain(rawStream) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const tracks = rawStream && rawStream.getAudioTracks ? rawStream.getAudioTracks() : [];
  if (!AC || !tracks.length) return { stream: rawStream, close: () => {} };
  let ctx = null, src = null;
  try {
    try { ctx = new AC({ sampleRate: 48000 }); } catch (e) { ctx = new AC(); }
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    src = ctx.createMediaStreamSource(new MediaStream(tracks));

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 95;
    hp.Q.value = 0.7;

    const lowMid = ctx.createBiquadFilter();
    lowMid.type = 'peaking';
    lowMid.frequency.value = 260;
    lowMid.Q.value = 1.0;
    lowMid.gain.value = -2.5;

    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3000;
    presence.Q.value = 0.9;
    presence.gain.value = 3.5;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -22;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;

    const gain = ctx.createGain();
    gain.gain.value = 1.3;

    const dest = ctx.createMediaStreamDestination();
    src.connect(hp);
    hp.connect(lowMid);
    lowMid.connect(presence);
    presence.connect(comp);
    comp.connect(gain);
    gain.connect(dest);

    // гучність для рисок під час запису (2.24.0): тихіше за −52 дБ — тиша, −14 дБ — голос на повну
    const an = ctx.createAnalyser(); an.fftSize = 1024; gain.connect(an);
    const wave = new Uint8Array(an.fftSize);
    const level = () => { an.getByteTimeDomainData(wave); let s = 0; for (const x of wave) s += (x - 128) * (x - 128); const db = 20 * Math.log10(Math.sqrt(s / wave.length) / 128 + 1e-5); return Math.max(0, Math.min(1, (db + 52) / 38)); };

    return {
      stream: dest.stream,
      level,
      close: () => {
        try { src.disconnect(); } catch (e) {}
        try { if (ctx.state !== 'closed') Promise.resolve(ctx.close()).catch(() => {}); } catch (e) {}
      }
    };
  } catch (e) {
    if (ctx) try { ctx.close(); } catch (ex) {}
    return { stream: rawStream, close: () => {} };
  }
}

/* ---------- голос: запис іде просто в рядку кнопок, готове голосове стає в запис і його можна послухати (2.24.0; вигляд — voice-rec.js) ---------- */
let rec = null;  // { mr, ms, t0, drop, ui }: ms — скільки вже записано до паузи, t0 — коли продовжили (0 — пауза або мікрофон ще не дали)
const voiceLen = new WeakMap();  // файл голосового → скільки секунд: біля хвильки це видно ще до першого прослуховування (2.18.0)
// «Перезаписати» і «Скасувати»: попередній кружечок виймаємо з нового запису (за самим файлом: номери в списку змінюються)
function takeOut(file) {
  const i = file ? tray.findIndex(x => x.file === file) : -1; if (i < 0) return false;
  if (tray[i].url) URL.revokeObjectURL(tray[i].url);
  tray.splice(i, 1); return true;
}
// «Зберегти», а запис голосу чи кружечка ще йде: зупиняємо його й чекаємо, поки файл стане в новий запис
async function finishRec() {
  const r = rec || crec; if (!r || !r.mr || r.mr.state === 'inactive') { endRec(); return; }
  await new Promise(done => { r.mr.addEventListener('stop', () => setTimeout(done, 0), { once: true }); setTimeout(done, 3000); try { r.mr.stop(); } catch (e) { done(); } });
}
const recLen = r => (r.ms + (r.t0 ? Date.now() - r.t0 : 0)) / 1000;
// «Готово» і «прибрати» (drop). Мікрофон ще не дали — записувати нічого, просто згортаємо
function endRec(dropIt) {
  const r = rec; if (!r) return;
  if (dropIt || !r.mr) r.drop = true;
  if (r.mr && r.mr.state !== 'inactive') { try { r.mr.stop(); } catch (e) {} } else if (!r.mr) rec = null;
  r.ui.close();
}
function pauseRec() {
  const r = rec, mr = r && r.mr; if (!mr || !mr.pause) return;
  try {
    if (mr.state === 'recording') { mr.pause(); r.ms += Date.now() - r.t0; r.t0 = 0; r.ui.state('rest'); }
    else if (mr.state === 'paused') { mr.resume(); r.t0 = Date.now(); r.ui.state('on'); }
  } catch (e) {}
}
async function startRec() {
  if (rec || crec || PANEL.classList.contains('is-voice')) return;
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast('Запис голосу тут недоступний.'); return; }
  const r = rec = { mr: null, ms: 0, t0: 0, drop: false, ui: null, level: () => 0 }; let s = null, chain = null;
  PANEL.classList.add('is-voice'); keepLit(); if (cloudViewRef) cloudViewRef.hush();
  r.ui = window.CSVoice.open({ mic: $('#bmic'), foot: PANEL.querySelector('.comp-footer'), level: () => r.level(), len: () => recLen(r), onNo: () => endRec(true), onOk: () => endRec(), onPill: pauseRec,
    onShut: () => { PANEL.classList.remove('is-voice'); if (wide()) wide().refit(); } });
  try {
    s = await navigator.mediaDevices.getUserMedia({ audio: VOICE_AUDIO_OPTS });
    if (r.drop) { s.getTracks().forEach(x => x.stop()); return; }  // прибрали, поки телефон питав про мікрофон
    chain = await createVoiceChain(s); r.level = chain.level || (() => null);
    const mt = MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : (MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '');
    const opts = Object.assign({ audioBitsPerSecond: 128000 }, mt ? { mimeType: mt } : {});
    let mr;
    try { mr = new MediaRecorder(chain.stream, opts); }
    catch (e) { mr = new MediaRecorder(chain.stream, mt ? { mimeType: mt } : undefined); }
    const chunks = [];
    mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    mr.onstop = () => {
      const sec = recLen(r); chain.close(); s.getTracks().forEach(x => x.stop());
      const type = mr.mimeType || mt || 'audio/mp4', ext = type.includes('webm') ? 'webm' : 'm4a';
      if (rec === r) rec = null; r.ui.close(); if (!bigSend()) dim();
      if (!chunks.length) return;
      const f = new File(chunks, `voice_${hms(new Date())}.${ext}`, { type }); voiceLen.set(f, sec);
      if (!r.drop) addFiles([f], false);
      // довге голосове одним дотиком не губимо: кілька секунд його ще можна повернути
      else if (sec >= 5) toast('Голосове прибрано.', { text: 'Повернути', run: () => { if ($('#composer-sheet').hidden && !wide()) openComposer('note'); addFiles([f], false); } });
    };
    // телефон сам забрав мікрофон (подзвонили, від’єднали навушники): записане лишається
    s.getAudioTracks().forEach(x => x.addEventListener('ended', () => { if (rec === r) endRec(); }));
    if (r.drop) { chain.close(); s.getTracks().forEach(x => x.stop()); return; }
    mr.start(); r.mr = mr; r.t0 = Date.now(); r.ui.state('on');
  } catch (e) {
    if (chain) chain.close(); if (s) s.getTracks().forEach(x => x.stop());
    if (rec === r) rec = null; r.ui.close(); if (!bigSend()) dim();
    if (!r.drop) toast('Немає доступу до мікрофона. Дозволь його в налаштуваннях ' + (wide() ? 'браузера.' : 'телефона.'));
  }
}

/* ---------- запис відео-кружечка ---------- */
const CIRCLE_MAX_SEC = 60;
const CIRCLE_RING_C = 2 * Math.PI * 103;
let crec = null, circlePreviewUrl = '', circleFacing = 'user', circleFile = null;

function setCircleRing(sec) {
  const frac = Math.min(1, Math.max(0, sec / CIRCLE_MAX_SEC));
  if ($('#cring')) $('#cring').setAttribute('stroke-dashoffset', String(CIRCLE_RING_C * (1 - frac)));
  if ($('#ctimer')) $('#ctimer').textContent = `${Math.floor(sec / 60)}:${pad(sec % 60)}`;
}

function stopCircleStream() {
  if (crec) {
    if (crec.chain) crec.chain.close();
    if (crec.stream) crec.stream.getTracks().forEach(x => x.stop());
  }
}

function stopCircleRec(discard) {
  if (crec) {
    crec.discard = !!discard;
    clearInterval(crec.t);
    try { if (crec.mr && crec.mr.state !== 'inactive') crec.mr.stop(); } catch (e) {}
    if (discard) {
      stopCircleStream();
      crec = null;
    }
  }
  if (discard) {
    const cv = $('#cprev');
    if (cv) { cv.srcObject = null; cv.removeAttribute('src'); cv.controls = false; cv.loop = false; }
    if (circlePreviewUrl) { URL.revokeObjectURL(circlePreviewUrl); circlePreviewUrl = ''; }
    if ($('#bcircle')) $('#bcircle').classList.remove('on');
    if ($('#crec')) $('#crec').classList.remove('on');
    if ($('#ctimer')) $('#ctimer').hidden = false;
    if ($('#circle-box')) $('#circle-box').hidden = true;
    const panel = PANEL;
    if (panel) panel.classList.remove('is-recording-circle');
    if (!tray.some(x => x.kind === 'image')) setComposerFull(false);
    setCircleRing(0);
  }
}

async function toggleCircleRec() {
  if (crec && crec.mr && crec.mr.state === 'recording') {
    crec.mr.stop();
    return;
  }
  if (!navigator.mediaDevices || !window.MediaRecorder) {
    toast('Запис кружечків тут недоступний.');
    if ($('#circle-box')) $('#circle-box').hidden = true;
    const panel = PANEL;
    if (panel) panel.classList.remove('is-recording-circle');
    if (!tray.some(x => x.kind === 'image')) setComposerFull(false);
    return;
  }
  keepLit();
  try {
    if (circlePreviewUrl) { URL.revokeObjectURL(circlePreviewUrl); circlePreviewUrl = ''; }
    const s = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: circleFacing, width: { ideal: 480 }, height: { ideal: 480 } },
      audio: VOICE_AUDIO_OPTS
    });
    const chain = await createVoiceChain(s);
    const recStream = new MediaStream([...s.getVideoTracks(), ...chain.stream.getAudioTracks()]);

    const cv = $('#cprev');
    cv.controls = false;
    cv.loop = false;
    cv.muted = true;
    cv.playsInline = true;
    cv.classList.toggle('mirror', circleFacing === 'user');
    cv.srcObject = s;
    cv.play().catch(() => {});
    if ($('#ctimer')) $('#ctimer').hidden = false;

    const candidates = ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const mt = candidates.find(t => MediaRecorder.isTypeSupported(t)) || '';
    const opts = Object.assign({ audioBitsPerSecond: 128000 }, mt ? { mimeType: mt } : {});
    let mr;
    try { mr = new MediaRecorder(recStream, opts); }
    catch (e) { mr = new MediaRecorder(recStream, mt ? { mimeType: mt } : undefined); }
    const chunks = [];
    let me = null;  // саме цей запис: «Скасувати» і «Камера» забувають про нього раніше, ніж він справді зупиниться
    mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    mr.onstop = () => {
      clearInterval(me.t);
      chain.close();
      s.getTracks().forEach(x => x.stop());
      if (crec === me) crec = null;
      if (!crec) {
        if ($('#crec')) $('#crec').classList.remove('on');
        if ($('#bcircle')) $('#bcircle').classList.remove('on');
      }
      if (me.discard) return;

      $('#crlab').textContent = 'Перезаписати';
      const rawType = mr.mimeType || mt || 'video/mp4';
      const type = rawType.split(';')[0];
      const ext = type.includes('webm') ? 'webm' : 'mp4';
      if (chunks.length) {
        const f = new File(chunks, `circle_${hms(new Date())}.${ext}`, { type });
        takeOut(circleFile); circleFile = f;
        addFiles([f], false);
        circlePreviewUrl = URL.createObjectURL(f);
        cv.srcObject = null;
        cv.classList.remove('mirror');
        cv.controls = false;
        cv.loop = true;
        cv.playsInline = true;
        cv.muted = false;
        cv.src = circlePreviewUrl;
        cv.play().catch(() => { cv.muted = true; cv.play().catch(() => {}); });
        if ($('#ctimer')) $('#ctimer').hidden = true;
        setCircleRing(0);
      }
    };

    crec = me = {
      mr,
      stream: s,
      chain,
      discard: false,
      t0: Date.now(),
      t: setInterval(() => {
        if (!crec) return;
        const x = Math.floor((Date.now() - crec.t0) / 1000);
        setCircleRing(x);
        $('#crlab').textContent = `Зупинити ${Math.floor(x / 60)}:${pad(x % 60)}`;
        if (x >= CIRCLE_MAX_SEC && crec.mr.state === 'recording') crec.mr.stop();
      }, 250)
    };
    mr.start();
    setCircleRing(0);
    $('#crec').classList.add('on');
    if ($('#bcircle')) $('#bcircle').classList.add('on');
    $('#crlab').textContent = 'Зупинити 0:00';
  } catch (e) {
    toast('Немає доступу до камери чи мікрофона. Дозволь їх у налаштуваннях ' + (wide() ? 'браузера.' : 'телефона.'));
    if ($('#circle-box')) $('#circle-box').hidden = true;
  }
}

if ($('#cprev')) {
  $('#cprev').onclick = () => {
    const cv = $('#cprev');
    if (crec || !circlePreviewUrl) return;
    if (cv.muted) { cv.muted = false; if (cv.paused) cv.play().catch(() => {}); }
    else if (cv.paused) cv.play().catch(() => {});
    else cv.pause();
  };
}
if ($('#crec')) $('#crec').onclick = toggleCircleRec;
if ($('#cflip')) $('#cflip').onclick = async () => {
  circleFacing = circleFacing === 'user' ? 'environment' : 'user';
  if (crec && crec.mr && crec.mr.state === 'recording') {
    stopCircleRec(true);
    $('#circle-box').hidden = false;
    toast('Камеру перемкнено');
  }
  await toggleCircleRec();
};
if ($('#ccancel')) $('#ccancel').onclick = () => {
  if (takeOut(circleFile)) drawTray();
  circleFile = null; stopCircleRec(true);
};

/* ---------- лайтбокс (закриття свайпом у будь-який бік) ---------- */
function closeLightbox() {
  const lb = $('#lightbox'), body = $('#lb-body');
  if (body) { body.style.transition = ''; body.style.transform = ''; }
  if (lb) { lb.style.transition = ''; lb.style.background = ''; lb.hidden = true; }
  document.body.classList.remove('lb-open');
}
$('#lbx').onclick = closeLightbox;
$('#lightbox').onclick = e => { if (e.target.id === 'lightbox') closeLightbox(); };
(function () {
  const lb = $('#lightbox'), body = $('#lb-body');
  if (!lb || !body) return;
  let sx = 0, sy = 0, dx = 0, dy = 0, dragging = false;
  lb.addEventListener('touchstart', e => {
    if (lb.hidden || e.touches.length !== 1) { dragging = false; return; }
    if (e.target.closest('#lbx')) return;
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
    dx = 0; dy = 0;
    dragging = true;
    body.style.transition = 'none';
    lb.style.transition = 'none';
  }, { passive: true });
  lb.addEventListener('touchmove', e => {
    if (!dragging || e.touches.length !== 1) return;
    e.preventDefault();
    dx = e.touches[0].clientX - sx;
    dy = e.touches[0].clientY - sy;
    const dist = Math.hypot(dx, dy);
    const scale = Math.max(0.84, 1 - dist / 900);
    const alpha = Math.max(0.25, 0.95 - dist / 420);
    body.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`;
    lb.style.background = `rgba(0, 0, 0, ${alpha.toFixed(2)})`;
  }, { passive: false });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    const dist = Math.hypot(dx, dy);
    if (dist > 80) {
      body.style.transition = 'transform 0.2s ease, opacity 0.2s ease';
      lb.style.transition = 'background 0.2s ease';
      body.style.transform = `translate3d(${dx * 2.2}px, ${dy * 2.2}px, 0) scale(0.8)`;
      lb.style.background = 'rgba(0, 0, 0, 0)';
      setTimeout(closeLightbox, 180);
    } else {
      body.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
      lb.style.transition = 'background 0.24s ease';
      body.style.transform = '';
      lb.style.background = '';
    }
  };
  lb.addEventListener('touchend', endDrag, { passive: true });
  lb.addEventListener('touchcancel', endDrag, { passive: true });
})();

/* ---------- екран не гасне, поки великі файли йдуть у Google Drive (2.19.0) ----------
   iPhone гасить екран за пів хвилини без дотиків, а тоді відправка стає на паузу й робота над легкою копією відео обривається.
   Уперше Safari дозволяє тримати екран лише у відповідь на дотик, тому просимо одразу в saveDrive(), до будь-якого await; далі
   дозволяє й без дотику. Відпускаємо за хвилину після того, як надсилати вже нічого.
   (2.24.0) Так само й під час запису голосу та кружечка: згаслий екран обривав би запис */
const BIG_SEND = 4e6, lit = { lock: null, timer: 0, at: 0 };  // те саме число, що й для рядка з відсотками (auth.js)
const bigSend = () => { const q = CLOUD && CLOUD.state().sending; return !!q && q.total > BIG_SEND; };
function dim() { clearTimeout(lit.timer); lit.timer = 0; const l = lit.lock; lit.lock = null; if (l) l.release().catch(() => {}); }
async function keepLit() {
  clearTimeout(lit.timer); lit.timer = setTimeout(() => { if (bigSend() || rec || crec) keepLit(); else dim(); }, 60000);
  if (lit.lock || document.hidden || !navigator.wakeLock || Date.now() - lit.at < 3000) return;
  lit.at = Date.now();
  try {
    const l = await navigator.wakeLock.request('screen'); if (!lit.timer || lit.lock) { l.release().catch(() => {}); return; }
    lit.lock = l; l.addEventListener('release', () => { if (lit.lock === l) lit.lock = null; });
  } catch (e) {}
}

/* ---------- збереження в чергу ---------- */
async function filePart(it, caption, date, mode, i) {
  const f = it.file; let blob = f, name = niceName(f, it.kind === 'video' ? 'video' : it.kind === 'audio' ? 'audio' : it.kind === 'image' ? 'photo' : 'file', i), type = f.type || 'application/octet-stream', kind = 'document';
  const e = extOf(name, type);
  if (it.kind === 'image') {
    if (mode === 'compressed' && e !== 'gif') {
      try { const b = await Promise.race([compress(f), new Promise((_, rj) => setTimeout(() => rj(new Error('timeout')), 15000))]); if (b.size <= TG_MAX_PHOTO) { blob = b; type = 'image/jpeg'; name = name.replace(/\.[^.]+$/, '') + '.jpg'; kind = 'photo'; } } catch (x) {}
    }
  } else if (it.kind === 'video') { if (type === 'video/mp4' || e === 'mp4' || e === 'm4v') { kind = 'video'; type = 'video/mp4'; } else if (e === 'webm' && /^circle_/i.test(name)) { kind = 'video'; type = 'video/webm'; } }
  else if (it.kind === 'audio') { if (['m4a', 'mp3', 'mp4'].includes(e) || /audio\/(mp4|mpeg|x-m4a)/.test(type)) kind = 'audio'; }
  return { rid: uid(), kind, name, type, blob, size: blob.size, caption: caption || '', date: date || null, status: 'wait', error: '' };
}
// після збереження в інший день, ніж сьогодні, коротко кажемо, куди пішов запис (2.6.0: без питань, просто напис)
const dayToast = (day, base, plain) => toast(day !== isoDay(new Date()) ? `Додано в ${longDay(day)}.${base ? ' ' + base : ''}` : plain);
async function save() {
  if ($('#send').disabled) return;  // уже зберігається
  if (rec || crec) { $('#send').disabled = true; try { await finishRec(); } finally { $('#send').disabled = false; } }
  const text = $('#txt').value.trim(), files = tray.slice();
  if (!text && !files.length) { toast('Додай текст або файл.'); return; }
  if (($('#day').value || '') > isoDay(new Date())) { toast(FUTURE_MSG); return; }
  if (dest() === 'drive') return saveDrive(text, files);
  if (!token()) { toast('Спочатку підключи Telegram у Налаштуваннях.'); showNav('settings'); closeComposer(); return; }
  for (const it of files) { const err = fileLimitError(it); if (err) { toast(err); return; } }
  $('#send').disabled = true;
  try {
    const day = $('#day').value || isoDay(new Date()), date = day !== isoDay(new Date()) ? day : null, mode = ls.get('lf_pmode', 'original');
    const e = { id: uid(), created: Date.now(), parts: [] };
    const single = files.length === 1 && text && text.length <= 900;
    if (text && !single) e.parts.push({ rid: uid(), kind: 'text', text, name: `note_${hms(new Date())}.md`, date, status: 'wait', error: '' });
    for (let i = 0; i < files.length; i++) {
      const part = await filePart(files[i], single ? text : '', date, mode, i + 1);
      if (part.size > TG_MAX_FILE) { toast(`Файл «${part.name}» (${sz(part.size)}) перевищує ліміт Telegram (50 МБ).`); return; }
      e.parts.push(part);
    }
    await dbPut(e);
    resetComposerState(files);
    if (date) toast(`Додано в ${longDay(day)}.`);
    await render(); flush();
  } catch (x) { toast('Не вдалося зберегти запис. Спробуй ще раз.'); }
  finally { $('#send').disabled = false; }
}
function resetComposerState(files) {
  files.forEach(hushItem);
  ptype = 'note'; vway = 'copy'; tray = []; drawTray();
  $('#txt').value = ''; $('#day').value = isoDay(new Date()); updDayLabel(); updCompReady();
  closeComposer();
  if (wide()) wide().composed();
}
async function saveDrive(text, files) {
  const day = $('#day').value || isoDay(new Date()), type = ptype, big = files.filter(isBig);
  if (files.reduce((n, it) => n + it.file.size, 0) > BIG_SEND) keepLit();
  if (big.some(it => it.plan === undefined)) { $('#send').disabled = true; try { await Promise.all(big.map(planFor)); } finally { $('#send').disabled = false; } }
  for (const it of files) { const err = fileLimitError(it); if (err) { toast(err); return; } }
  const q = CLOUD.getQuota ? CLOUD.getQuota() : null;
  if (q && q.limit != null && q.available != null) {
    const total = files.reduce((s, it) => s + sendSize(it), 0) + new Blob([text]).size;
    if (total > q.available) { toast(`У Google Drive недостатньо місця (потрібно ${sz(total)}, доступно ${sz(q.available)}).`); return; }
  }
  $('#send').disabled = true;
  try {
    // обкладинки відео й документів: ті, що ще робляться, чекаємо, але не довше 4 секунд
    const making = files.filter(it => it.posterP && !it.poster);
    if (making.length) await Promise.race([Promise.all(making.map(it => it.posterP.catch(() => null))), new Promise(r => setTimeout(r, 4000))]);
    const posters = new Map(files.filter(it => it.poster).map(it => [it.file, it.poster.url])), covers = new Map(files.filter(it => it.poster && it.poster.cover).map(it => [it.file, it.poster.cover])), docs = new Map(files.filter(it => it.doc).map(it => [it.file, it.doc]));
    if (window.CSCircleCache) {
      for (const it of files) {
        if (it.file && /^circle_/i.test(it.file.name || '')) {
          await window.CSCircleCache.put(it.file.name, it.file).catch(() => {});
        }
      }
    }
    const made = await CLOUD.saveEntry({ date: day, text, files: files.map(x => x.file), type, posters, covers, lengths: voiceLen, docs, ways: new Map(big.map(it => [it.file, wayOf(it)])), own: new Map(files.filter(it => it.own && canOwn(it)).map(it => [it.file, it.own.blob])) });
    resetComposerState(files);
    const cs = CLOUD.state();
    if (cs.status === 'signed_out') dayToast(day, 'Поки на пристрої: увійди в Google, щоб надіслати.', 'Збережено на пристрої. Увійди в Google, щоб надіслати.');
    else if (asksIn(cs)) dayToast(day, 'Поки на пристрої: Google просить увійти ще раз.', 'Збережено на пристрої. Google просить увійти ще раз.');
    else if (!navigator.onLine || !cs.online) dayToast(day, 'Піде в Google Drive, щойно буде мережа.', 'Збережено на пристрої. Піде в Google Drive, щойно буде мережа.');
    else dayToast(day, '', 'Збережено в архів.');
    refreshBanner();
    await render();
    if (cloudViewRef) {
      if (cloudViewRef.invalidate) cloudViewRef.invalidate();
      if (wide()) wide().saved(day, made && made[0]).catch(() => {}); else cloudViewRef.show();
    }
    if (cs.status === 'ok' && navigator.onLine && CLOUD.flush) {
      CLOUD.flush().then(() => cloudViewRef && (cloudViewRef.syncQuiet ? cloudViewRef.syncQuiet() : cloudViewRef.refresh())).catch(() => {});
    }
  } catch (x) { toast(x.message || 'Не вдалося зберегти запис.'); }
  finally { $('#send').disabled = false; }
}
$('#send').onclick = save;

/* ---------- черга Telegram ---------- */
let busy = false;
async function sendPart(p) {
  const h = { Authorization: 'Bearer ' + token(), 'X-Request-Id': p.rid };
  let url, init;
  if (p.kind === 'text') {
    url = GW + '/send/text';
    init = { method: 'POST', headers: Object.assign({}, h, { 'Content-Type': 'application/json' }), body: JSON.stringify({ text: p.text, date: p.date || undefined, name: p.name }) };
  } else {
    const q = new URLSearchParams({ name: p.name }); if (p.caption) q.set('caption', p.caption); if (p.date) q.set('date', p.date);
    url = `${GW}/send/${p.kind}?${q}`;
    init = { method: 'POST', headers: Object.assign({}, h, { 'Content-Type': p.type || 'application/octet-stream' }), body: p.blob };
  }
  let r; try { r = await fetch(url, init); } catch (e) { p.status = 'wait'; p.error = 'Немає зв’язку із сервером. Повторимо автоматично.'; return 'retry'; }
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (r.ok && j.ok) { p.status = 'done'; p.blob = null; p.error = ''; return 'ok'; }
  if (r.status === 401 && j.code === 'auth') { ls.del('lf_token'); p.status = 'wait'; p.error = 'Сесія Telegram завершилась.'; return 'auth'; }
  if (r.status === 413) { p.status = 'fail'; p.error = j.error || 'Файл перевищує ліміт Telegram (50 МБ).'; return 'fail'; }
  if ([400, 411, 415, 422].includes(r.status)) { p.status = 'fail'; p.error = j.error || 'Сервер не прийняв дані. Перевір запис і повтори.'; return 'fail'; }
  if (r.status === 409 || r.status === 429 || r.status >= 500) { p.status = 'wait'; p.error = j.error || 'Сервер тимчасово недоступний. Повторимо автоматично.'; return 'retry'; }
  p.status = 'fail'; p.error = j.error || `Помилка відправки (${r.status}).`; return 'fail';
}
async function flush() {
  if (busy || !token() || !GW) return;
  busy = true; $('#retry').hidden = true;
  try {
    while (token() && GW) {
      const all = (await dbAll()).sort((a, b) => a.created - b.created);
      if (!all.some(e => e.parts.some(p => p.status === 'wait'))) break;
      let stop = false;
      for (const e of all) {
        for (const p of e.parts) {
          if (p.status !== 'wait') continue;
          p.status = 'sending'; p.error = ''; await dbPut(e); await render();
          const r = await sendPart(p);
          await dbPut(e);
          if (r === 'retry') { setNet('off'); await render(); stop = true; break; }
          if (r === 'auth') { setNet(''); refreshBanner(); drawPair(); await render(); stop = true; break; }
          if (r === 'ok') setNet('ok');
          await render();
        }
        if (stop) break;
      }
      if (stop) break;
    }
  } catch (x) {}
  finally { busy = false; await trim(); await render(); }
}
async function retryEntry(e) { for (const p of e.parts) if (p.status === 'fail') { p.status = 'wait'; p.error = ''; } await dbPut(e); await render(); flush(); }
async function trim() { const done = (await dbAll()).filter(e => e.parts.every(p => p.status === 'done')).sort((a, b) => b.created - a.created); for (const e of done.slice(30)) await dbDel(e.id); }

/* ---------- список черги в Налаштуваннях ---------- */
function summary(e) {
  const t = e.parts.find(p => p.kind === 'text'), cap = e.parts.find(p => p.caption);
  const files = e.parts.filter(p => p.kind !== 'text').map(p => p.name);
  return { text: (t ? t.text : cap ? cap.caption : '').slice(0, 160), files: files.join(', ') };
}
function tgStatus(e) {
  if (e.parts.some(p => p.status === 'sending')) return { icon: '↻', text: 'Надсилається…', kind: 'sending' };
  if (e.parts.some(p => p.status === 'fail')) return { icon: '⚠️', text: 'Помилка відправки', kind: 'fail' };
  if (e.parts.some(p => p.status === 'wait')) {
    const saved = !navigator.onLine || !token() || !GW;
    return { icon: saved ? '💾' : '⏳', text: saved ? 'Збережено на пристрої' : 'Очікує відправки', kind: 'wait' };
  }
  return { icon: '✓', text: 'Успішно збережено в Telegram', kind: 'done' };
}
function driveStatus(x) {
  if (x.state === 'sending') {
    const q = CLOUD ? CLOUD.state().sending : null, my = q && q.opid === x.opid && q.total > 4e6, lite = my && q.lite != null, make = my && q.make != null, p = my ? ` ${Math.floor((lite ? q.lite : make ? q.make : q.sent / q.total) * 100)}%` : '';  // (2.13.1, 2.19.0, 2.25.0)
    return { icon: '↻', text: (lite ? 'Готую легку копію відео…' : make ? 'Готую копію відео…' : 'Надсилається…') + p, kind: 'sending' };
  }
  if (x.state === 'failed') return { icon: '⚠️', text: 'Помилка відправки', kind: 'fail' };
  if (x.state === 'queued') {
    const cs = CLOUD ? CLOUD.state() : { status: 'signed_out', online: false };
    const saved = !navigator.onLine || !cs.online || cs.status !== 'ok';
    return { icon: saved ? '💾' : '⏳', text: saved ? 'Збережено на пристрої' : 'Очікує відправки', kind: 'wait' };
  }
  return { icon: '✓', text: 'Успішно збережено в Google Drive', kind: 'done' };
}
async function render() {
  const tgAll = (await dbAll()).map(e => ({ src: 'tg', created: e.created, raw: e }));
  // надіслані записи лишаються в списку, поки їх не забере програма на комп’ютері; якщо її немає, показуємо лише те, що ще не пішло (2.15.0)
  const pc = !!(CLOUD && CLOUD.state().pc);
  const gdOps = CLOUD ? (await CLOUD.listOps().catch(() => [])).filter(x => x.op && x.op.op === 'add' && (pc || x.state !== 'sent')).map(x => ({ src: 'gd', created: x.created, raw: x })) : [];
  const all = tgAll.concat(gdOps).sort((a, b) => b.created - a.created);
  const box = $('#list'); if (!box) return;
  box.textContent = '';
  $('#listw').hidden = !all.length;  // порожньої черги не показуємо (2.15.0)
  if (!all.length) { $('#retry').hidden = true; return; }
  let waiting = false;
  for (const item of all) {
    const isTg = item.src === 'tg';
    const info = isTg ? tgStatus(item.raw) : driveStatus(item.raw);
    if (info.kind === 'wait') waiting = true;
    const s = isTg ? summary(item.raw) : { text: String(item.raw.op.text || item.raw.op.caption || '').slice(0, 160), files: (item.raw.files || []).map(f => f.name).join(', ') };
    const errText = isTg ? ((item.raw.parts.find(p => p.error && p.status !== 'done') || {}).error || '') : (item.raw.error || '');

    const el = document.createElement('div'); el.className = 'ent';
    const st = document.createElement('div'); st.className = 'st'; st.textContent = info.icon; el.append(st);
    const bd = document.createElement('div'); bd.className = 'bd';
    if (s.text) { const t = document.createElement('div'); t.className = 'tx'; t.textContent = s.text; bd.append(t); }
    const mt = document.createElement('div'); mt.className = 'mt';
    mt.textContent = new Date(item.created).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + (s.files ? ' · ' + s.files : '') + ' · ' + info.text;
    bd.append(mt);
    if (errText && info.kind !== 'done') { const er = document.createElement('div'); er.className = 'er'; er.textContent = errText; bd.append(er); }
    el.append(bd);

    const acts = document.createElement('div'); acts.className = 'acts';
    if (info.kind === 'fail') {
      const rb = document.createElement('button'); rb.type = 'button'; rb.className = 'link'; rb.textContent = 'Повторити';
      rb.onclick = () => isTg ? retryEntry(item.raw) : CLOUD.retryOp(item.raw.opid).then(render);
      acts.append(rb);
    }
    const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Прибрати');
    x.onclick = async () => {
      if ((info.kind === 'wait' || info.kind === 'fail' || info.kind === 'sending') && !await sure(wide() ? 'Запис ще не надіслано. Видалити його?' : 'Запис ще не надіслано. Видалити його з телефона?')) return;
      if (isTg) await dbDel(item.raw.id); else await CLOUD.dropOp(item.raw.opid);
      render();
    };
    acts.append(x); el.append(acts); box.append(el);
  }
  $('#retry').hidden = !waiting;
}
$('#retry').onclick = () => { ping(); flush(); if (CLOUD && CLOUD.isSignedIn()) CLOUD.flush(); };

/* ---------- Telegram pairing ---------- */
let pairId = '';
function drawPair() {
  const box = $('#pair'); if (!box) return;
  // Новій людині Telegram не показуємо: код підключення все одно приходить лише власникові бота (2.15.0)
  $('#tgset').hidden = !(token() || dest() === 'telegram');
  box.textContent = '';
  const p = (t, cls) => { const e = document.createElement('p'); e.className = cls || 'hint'; e.textContent = t; return e; };
  const btn = (t, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = t; b.onclick = fn; return b; };
  if (!GW || GW.includes('ВАШ-')) { box.append(p('Worker для Telegram не налаштовано (config.js).')); return; }
  if (token()) {
    box.append(p('Telegram підключено.'));
    box.append(btn('Відключити Telegram', async () => {
      if (!await sure('Відключити Telegram?', 'Відключити')) return;
      try { await fetch(GW + '/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token() } }); } catch (e) {}
      ls.del('lf_token'); setNet(''); refreshBanner(); drawPair(); render();
    }));
    return;
  }
  if (isIOS && !standalone) { box.append(p('Підключай Telegram після того, як додаси Rozdily на початковий екран.')); return; }
  if (!pairId) {
    box.append(p('Бот надішле шестизначний код у Telegram (дійсний 5 хвилин).'));
    box.append(btn('Отримати код', async () => {
      try {
        const r = await fetch(GW + '/auth/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ device: isIOS ? 'iPhone' : 'Браузер' }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) { toast(j.error || 'Не вдалося запросити код.'); return; }
        pairId = j.pairId; drawPair(); toast('Код надіслано в Telegram.');
      } catch (e) { toast('Немає зв’язку із сервером.'); }
    }));
    return;
  }
  box.append(p('Введи код із Telegram.'));
  const inp = document.createElement('input'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.maxLength = 6; inp.autocomplete = 'one-time-code'; inp.placeholder = '······'; box.append(inp);
  box.append(btn('Підтвердити', async () => {
    try {
      const r = await fetch(GW + '/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pairId, code: inp.value }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) { toast(j.error || 'Не вдалося підтвердити код.'); if (/застарів|Забагато/.test(j.error || '')) { pairId = ''; drawPair(); } return; }
      ls.set('lf_token', j.token); pairId = ''; toast('Telegram підключено.'); refreshBanner(); drawPair(); ping(); flush();
    } catch (e) { toast('Немає зв’язку із сервером.'); }
  }));
  box.append(btn('Запросити новий код', () => { pairId = ''; drawPair(); }));
}
function pmHint() { $('#pmhint').textContent = $('#pmode').value === 'original' ? 'Фото надходить файлом без втрати якості (до 50 МБ).' : 'Фото стискається до 2560 пікселів і займає менше місця.'; }
$('#pmode').value = ls.get('lf_pmode', 'original'); pmHint();
$('#pmode').onchange = e => { ls.set('lf_pmode', e.target.value); pmHint(); drawTray(); };
$('#ver').textContent = VER;
// дотик до номера версії показує, як минуло останнє відкриття: так видно, чи встигає телефон за анімацією (2.16.0)
$('#ver').onclick = () => {
  const r = window.CSOpen && window.CSOpen.report(); if (!r || !r.how) return;
  const s = ms => (ms / 1000).toFixed(2).replace('.', ',') + ' с';
  toast('Останнє відкриття: ' + [{ fly: 'політ', soft: 'без польоту', calm: 'без руху', quiet: 'одразу' }[r.how], r.wait && 'старт ' + s(r.wait), r.page && 'сторінка ' + s(r.page), r.gpu && 'відеокарта ' + s(r.gpu),
    r.frames && `кадрів ${r.frames}, повільних ${r.slow || 0}`, r.own && 'своїх фото ' + r.own, r.why].filter(Boolean).join(' · '));
};

/* ---------- запуск ---------- */
const today = isoDay(new Date()); $('#day').value = today; $('#day').max = today; updDayLabel();
async function recoverSending() {
  for (const e of await dbAll().catch(() => [])) {
    let changed = false;
    for (const p of e.parts) if (p.status === 'sending') { p.status = 'wait'; changed = true; }
    if (changed) await dbPut(e).catch(() => {});
  }
}
drawPair();
refreshBanner();
recoverSending().then(() => render()).then(() => ping()).then(flush);
addEventListener('online', () => { ping(); flush(); render(); });
addEventListener('offline', () => { ping(); render(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { ping(); flush(); } });
setInterval(() => { if (!document.hidden) flush(); }, 30000);
// застосунок відкривається з пам’яті телефона, а нова версія тихо завантажується під час роботи й з’являється після наступного відкриття (2.16.0)
if ('serviceWorker' in navigator) {
  const mark = (/[?&]v=(\d+)/.exec((document.currentScript || {}).src) || [])[1]; let asked = Date.now();
  navigator.serviceWorker.register('sw.js').then(reg => {
    const look = () => { asked = Date.now(); reg.update().catch(() => {}); };
    setTimeout(look, 5000);
    const hourly = () => { if (!document.hidden && Date.now() - asked > 36e5) look(); };
    document.addEventListener('visibilitychange', hourly); setInterval(hourly, 6e5);
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', async () => {
    if (!mark || !window.caches || !(await caches.keys()).some(k => /^chapters-m-\d+$/.test(k) && +k.slice(11) > +mark)) return;
    $('#ver').textContent = VER + '. ' + (wide() ? 'Новіша вже готова: онови сторінку.' : 'Новіша вже в телефоні: закрий застосунок повністю й відкрий знову.');
    // вкладку на комп’ютері не закривають днями. Оновлюємо сторінку самі, поки на неї ніхто не дивиться і на ній нічого не відкрито, не набрано й не грає
    const turn = () => { if (document.hidden && wide() && wide().rested()) location.reload(); }, soon = () => { if (document.hidden) setTimeout(turn, 30000); };
    soon(); document.addEventListener('visibilitychange', soon);
  });
}

/* ---------- допомога: «Як це працює» з логотипа (2.28.0, guide.js), значок на початковому екрані, написати нам ---------- */
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) { if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v; else if (k.startsWith('on')) e[k] = v; else e.setAttribute(k, v); }
  e.append(...kids.filter(x => x != null)); return e;
}
const atDoor = () => document.body.classList.contains('hello');  // екран входу: логотипа вгорі немає, є кнопка «Як це працює»
// те, що інструкції потрібно від застосунку
const GUIDE = {
  wide: () => wide(), toast: t => toast(t), title: () => (atDoor() || wide() ? '' : $('#page-title').textContent),
  anchor: () => (atDoor() ? $('#how') : wide() ? $('#w-side .w-logo') : $('#logo')),  // звідси вона розкривається й сюди згортається
  inside: () => $('#gate').hidden,  // людина ввійшла: є куди вести кнопкам «Відкрити…»
  show(page) {
    const tab = { chap: 'chapters', find: 'search', set: 'settings' }[page]; if (tab) { showNav(tab); return; }
    showNav('arch'); const day = page === 'day', b = wide() ? $(`#w-modes [data-mode="${day ? 'day' : 'feed'}"]`) : $(`#arch-modes [data-m="${day ? 'day' : 'timeline'}"]`); if (b && !b.classList.contains('on')) b.click();
  },
  canInstall: () => !!installEvt, install: () => install()
};
async function openGuide(page) {
  if (!window.CSGuide) return false;
  if (cloudViewRef) cloudViewRef.hush();  // відео й голосове під інструкцією не грають далі
  return window.CSGuide.open(page, GUIDE);
}
// «?» біля логотипа — лише доки людина вперше не відкрила з нього інструкцію. Сам логотип відкриває її завжди
const LOGO_KEY = 'lf_guide';
function drawHint() { const known = !!ls.get(LOGO_KEY, 0); document.querySelectorAll('#logo .q, .w-logo .q').forEach(q => { q.hidden = known; }); }
async function fromLogo() {
  if (await openGuide({ chapters: 'chap', search: 'find', settings: 'set' }[currentNav] || 'main') && !ls.get(LOGO_KEY, 0)) { ls.set(LOGO_KEY, 1); drawHint(); }
}
$('#logo').onclick = fromLogo;
$('#logo').addEventListener('pointerdown', () => { if (window.CSGuide) window.CSGuide.warm(); }, { passive: true });  // вигляд інструкції береться з пам’яті, поки палець ще не піднявся
drawHint();
// адреса з #how на кінці одразу відкриває інструкцію: її можна надіслати тому, хто ще не має Rozdily
async function howLink() {
  if (location.hash !== '#how') return; history.replaceState(history.state, '', location.pathname + location.search);
  if (document.readyState !== 'complete') await new Promise(ok => addEventListener('load', ok, { once: true }));
  if (OPEN) await OPEN.done; openGuide('main');
}
addEventListener('hashchange', howLink);
// Значок потрібен лише в браузері телефона. Android уміє поставити його сам (installEvt), на iPhone людина робить це через «Поширити»: кроки — в інструкції
let installEvt = null, tipFor = false;
const canIcon = () => !standalone && (isIOS || isAndroid) && !(window.CSAuth && CSAuth.inApp && CSAuth.inApp());
const freshGuide = () => { if (window.CSGuide) window.CSGuide.fresh(); };  // чи показувати «Установити одразу»
addEventListener('beforeinstallprompt', e => { if (!canIcon()) return; e.preventDefault(); installEvt = e; freshGuide(); });
addEventListener('appinstalled', () => { installEvt = null; ls.set('lf_tip_icon', 1); drawTip(tipFor); freshGuide(); });
async function install() {
  const e = installEvt; if (!e) return; installEvt = null;  // Chrome дозволяє скористатися подією один раз
  try { e.prompt(); await e.userChoice; } catch (x) {}
  freshGuide();
}
function drawTip(any) {
  tipFor = any;
  const box = $('#tip'), show = any && canIcon() && !ls.get('lf_tip_icon', 0);
  box.hidden = !show;
  if (!show || box.firstChild) return;
  box.append(
    el('img', { src: 'icons/icon-192.png?v=89', width: '46', height: '46', alt: '' }),
    el('div', {}, el('b', { text: 'Rozdily завжди під рукою' }), el('p', { text: 'Додай значок на початковий екран, щоб відкривати одним дотиком.' }),
      el('button', { class: 'chip', type: 'button', text: 'Показати як', onclick: () => (installEvt ? install() : openGuide('icon')) })),
    el('button', { class: 'tip-x', type: 'button', 'aria-label': 'Закрити підказку', text: '✕', onclick: () => { ls.set('lf_tip_icon', 1); drawTip(tipFor); } }));
}
$('#help-icon').hidden = !canIcon();
$('#help-icon').onclick = () => openGuide('icon');
$('#help-chapter').onclick = () => openGuide('chap');
// Чим людина користується: цей рядок стоїть унизу листа, інакше помилку не відтворити (2.29.0)
function device() {
  const u = navigator.userAgent, v = (r, n) => { const m = r.exec(u); return m ? n + ' ' + m[1] : ''; };
  const what = isIOS ? (/iPhone|iPod/.test(u) ? 'iPhone' : 'iPad') : isAndroid ? v(/Android (\d+)/, 'Android') || 'Android' : /Windows/.test(u) ? 'Windows' : /Mac/.test(u) ? 'Mac' : 'комп’ютер';
  const br = v(/EdgA?\/(\d+)/, 'Edge') || v(/OPR\/(\d+)/, 'Opera') || v(/SamsungBrowser\/(\d+)/, 'Samsung') || v(/(?:CriOS|Chrome)\/(\d+)/, 'Chrome') || v(/(?:FxiOS|Firefox)\/(\d+)/, 'Firefox') || v(/Version\/(\d+)/, 'Safari');
  return [what, br, standalone ? 'зі значка' : 'у браузері'].filter(Boolean).join(', ');
}
if (CFG.support) {  // куди пише людина: пошта (mailto:…) або Telegram
  const w = $('#help-write'), to = (/^mailto:([^?]+)$/.exec(CFG.support) || [])[1]; w.href = CFG.support; w.hidden = false;
  if (to) {
    w.removeAttribute('target');  // лист відкриває пошта телефона, нова порожня сторінка ні до чого
    w.href = `mailto:${to}?subject=${encodeURIComponent('Rozdily ' + VERSION)}&body=${encodeURIComponent(`\r\n\r\n\r\n—\r\nНе стирай цей рядок, за ним ми швидше знайдемо причину:\r\n${VER}, ${device()}`)}`;
    // пошти на пристрої може й не бути, і тоді після дотику не сталося б нічого: адресу показуємо окремо
    w.addEventListener('click', () => toast(to, { text: 'Скопіювати', run: async () => { try { await navigator.clipboard.writeText(to); toast('Адресу скопійовано'); } catch (e) { toast(to); } } }));
  }
}

/* ---------- Google Drive і головні екрани ---------- */
let cloudViewRef = null;
const OPEN = window.CSOpen || null;  // анімація відкриття (open.js)
if (!OPEN) document.documentElement.classList.remove('fly');
function initCloud() {
  $('#cloudset').hidden = false;
  $('#dest-wrap').hidden = false;
  $('#sync-top').hidden = false;
  CSAuth.mount({ cloud: CLOUD, gate: $('#gate'), bar: $('#cbar'), how: () => openGuide('main') });
  cloudViewRef = CSView.mount({
    cloud: CLOUD,
    modes: $('#arch-modes'),
    timeline: $('#timeline'),
    archive: $('#archive'),
    chaptersRoot: $('#chapters-view'),
    searchRoot: $('#search-view'),
    openComposer: d => openComposer('note', d),
    onOpenDay: () => showNav('arch'),
    onTimeline: any => { drawTip(any); if (OPEN) OPEN.ready(); },
    // те, що потрібно широкому вигляду (wide.js)
    app: { showNav, fromLogo, drawHint, openComposer, closeComposer, addFiles, toast, save, tab: () => currentNav, tray: () => tray, setDay: d => { $('#day').value = d; updDayLabel(); }, refresh: () => { updType(); updCompReady(); },
      stopRec: () => { endRec(); if (crec) stopCircleRec(true); } }
  });
  let prev = '', prevAsks = false, prevPending = -1, prevRrev = -1, tidyKey = '';
  // (2.18.0) програми на ПК немає, записи по днях розкладає сам застосунок: у Налаштуваннях видно, чи все вже на місці
  const code = c => c ? ` Код: ${c}` : '';  // за ним видно, що саме завадило, коли людина надішле знімок екрана
  const tidyLine = async s => {
    const p = $('#tidyline'), t = s.tidy, key = [s.status, s.pc, s.syncedAt, s.rrev, s.pending, s.trev, t && t.n + '/' + t.m].join('|'); if (key === tidyKey) return; tidyKey = key;
    let text = '';
    if (t && t.m > 1) text = `Впорядковую архів: ${t.n} з ${t.m}`;
    else if (!t && s.status === 'ok' && s.pc === false) {
      const r = await CLOUD.tidied(), at = r && new Date(r.t); if (key !== tidyKey) return;
      if (r) text = r.busy ? 'Архів зараз упорядковує інший твій пристрій.' : r.e === 'offline' ? 'Архів ще не впорядковано: немає зв’язку. Продовжу, щойно він з’явиться.' : r.e ? 'Архів ще не впорядковано. Спробую ще раз трохи пізніше.' + code(r.e) : r.left ? `Ще чекають свого дня записи: ${r.left}. Спробую ще раз трохи пізніше.` + code(r.why)
        : `Архів упорядковано ${isoDay(at) === isoDay(new Date()) ? 'сьогодні' : at.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' })} о ${pad(at.getHours())}:${pad(at.getMinutes())}.`;
    }
    p.hidden = !text; p.textContent = text;
  };
  const apply = s => {
    // повторний вхід (сесія Google закінчилась) — не новий: людина лишається там, де була (2.15.0)
    const out = s.status === 'signed_out' || (s.status === 'signing_in' && !CLOUD.hasSession());
    // нова людина бачить лише екран входу: без шапки, меню та «+». Якщо в телефоні чекають записи чи підключено Telegram, меню лишаємо
    const hello = out && dest() === 'drive' && !token() && !s.pending && !s.failed;
    if (hello && !document.body.classList.contains('hello')) showNav('arch');
    document.body.classList.toggle('hello', hello);
    if (out && !hello && prev !== s.status) cloudViewRef.drawChapters().catch(() => {});
    if (out) drawTip(false);
    if (OPEN && s.status === 'signed_out' && prev !== 'signed_out' && !CLOUD.hasSession()) OPEN.forget();  // вийшли з Google: своїх фото для анімації в телефоні не лишаємо
    if (s.status === 'signed_out' && prev && prev !== 'signed_out') { if (window.CSWide) CSWide.forget(); if (window.CSFrost) CSFrost.forget(); cloudViewRef.forget(); }  // і зі знімків календаря та «Хронології» в пам’яті браузера
    $('#gate').hidden = !out;
    $('#cbar').hidden = out;
    $('#arch-modes').hidden = out;
    if (out) { $('#timeline').hidden = true; $('#archive').hidden = true; }
    if (!out && (prev === '' || prev === 'signed_out' || prev === 'signing_in')) {
      cloudViewRef.show();
      if (OPEN) OPEN.soon();
    }
    if (OPEN && s.status === 'ok' && prev !== 'ok') OPEN.own(CLOUD);
    if (prev !== s.status || prevAsks !== asksIn(s)) { refreshBanner(); ping(); }
    prev = s.status; prevAsks = asksIn(s);
    $('#dest').value = ls.get('lf_dest', 'drive');
    $('#cloudline').textContent = s.status === 'ok' ? (s.email || 'Підключено') : s.status === 'signing_in' || s.renewing ? 'Входимо…' : asksIn(s) ? 'Google просить увійти ще раз. Увійди у вкладці «Архів».' : 'Не підключено. Увійди у вкладці «Архів».';
    const q = s.quota;
    if (q && q.limit != null && q.usage != null) {
      $('#quotaline').hidden = false;
      $('#quotatext').textContent = `Зайнято ${gib(q.usage)} з ${gib(q.limit)}`;
      $('#quotafill').style.width = Math.max(1, Math.min(100, q.usage / q.limit * 100)) + '%';
    } else {
      $('#quotaline').hidden = true;
    }
    // фото й відео, надіслані до 2.13.0: застосунок один раз прибирає з них службові дані
    $('#cleanline').hidden = !s.cleaning;
    if (s.cleaning) $('#cleanline').textContent = `Прибираю зі старих фото й відео місце зйомки та інші службові дані. Лишилося записів: ${s.cleaning}`;
    tidyLine(s);
    $('#crev').hidden = !(CLOUD.hasSession ? CLOUD.hasSession() : CLOUD.isSignedIn());
    // змінилась черга або прийшли записи з іншого пристрою (inbox/ у Google Drive, 2.5.0): тихо оновлюємо архів
    if (((prevPending !== -1 && prevPending !== s.pending) || (prevRrev !== -1 && prevRrev !== s.rrev)) && cloudViewRef) (cloudViewRef.syncQuiet ? cloudViewRef.syncQuiet() : cloudViewRef.refresh());
    prevPending = s.pending; prevRrev = s.rrev || 0;
    if (s.sending && s.sending.total > BIG_SEND) keepLit();
    render();
    if (OPEN && out) OPEN.ready();  // екран входу вже на місці: анімація відкриття може приземлятися
  };
  CLOUD.onChange(apply);
  if (!CLOUD.hasSession() && !/access_token=/.test(location.hash)) apply(CLOUD.state());  // нова людина одразу бачить екран входу
  const doManualSync = async () => {
    if (!CLOUD.isSignedIn()) { toast('Спочатку увійди в Google.'); showNav('arch'); return; }
    toast('Синхронізую…');
    try {
      await CLOUD.flush();
      await CLOUD.refresh();
      await cloudViewRef.refresh();
      toast('Синхронізацію завершено.');
    } catch (e) { toast(e.message || 'Не вдалося синхронізувати.'); }
  };
  $('#sync-top').onclick = doManualSync;
  $('#sync-now').onclick = doManualSync;
  $('#dest').onchange = e => { ls.set('lf_dest', e.target.value); drawPair(); refreshBanner(); ping(); drawTray(); toast(e.target.value === 'drive' ? 'Нові записи йдуть у Google Drive.' : 'Нові записи йдуть у Telegram.'); };
  $('#crev').onclick = async () => { if (await sure('Вийти й відкликати доступ до Google Drive?', 'Вийти')) CLOUD.signOut({ revoke: true }); };
  CLOUD.init().then(apply).catch(() => { try { apply(CLOUD.state()); } catch (e) {} });
  addEventListener('online', () => { CLOUD.setOnline(true); CLOUD.flush(); CLOUD.refresh().then(() => cloudViewRef && (cloudViewRef.syncQuiet ? cloudViewRef.syncQuiet() : cloudViewRef.refresh())).catch(() => {}); });
  addEventListener('offline', () => CLOUD.setOnline(false));
  // чи не додалося щось на іншому пристрої. Екран при цьому не смикається: змінюється лише те, що справді змінилося
  let looked = Date.now(), moved = Date.now();
  const lookNew = () => { looked = Date.now(); return CLOUD.refresh().then(() => cloudViewRef && (cloudViewRef.syncQuiet ? cloudViewRef.syncQuiet() : cloudViewRef.refresh())).catch(() => {}); };
  document.addEventListener('visibilitychange', async () => { if (!document.hidden) await CLOUD.keep(); if (!document.hidden && CLOUD.isSignedIn()) { CLOUD.flush(); lookNew(); } });
  for (const t of ['pointermove', 'pointerdown', 'keydown', 'wheel']) addEventListener(t, () => { moved = Date.now(); }, { passive: true });
  setInterval(async () => {
    await CLOUD.keep();
    if (document.hidden || !CLOUD.isSignedIn()) return;
    CLOUD.flush();
    // (2.17.0) на комп’ютері сторінка відкрита годинами: дивимось раз на хвилину, а якщо людина відійшла — раз на 5 хвилин.
    // Одна така перевірка — 6 коротких запитів до Google Drive
    const now = Date.now(); if (wide() && !CLOUD.state().sending && now - looked > (now - moved < 6e5 ? 55e3 : 29e4)) lookNew();
  }, 30000);
}
if (CLOUD && window.CSAuth && window.CSView) initCloud(); else if (OPEN) OPEN.ready();
howLink();
