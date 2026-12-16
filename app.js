'use strict';
/* Chapters (мобільний): швидкі записи в закритий Telegram-канал через безпечний шлюз (Cloudflare Worker).
   Токен бота в цьому коді відсутній. Є лише ключ сеансу, який телефон отримує після підтвердження коду з Telegram. */
const VERSION = '1.0';
const CFG = window.CHAPTERS_CONFIG || {};
const GW = String(CFG.gateway || '').replace(/\/+$/, '');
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
const sz = b => (b >= 1e6 ? (b / 1e6).toFixed(1) + ' МБ' : Math.max(1, Math.round(b / 1e3)) + ' КБ');
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);

/* ---------- Google Drive (хмарне дзеркало) ---------- */
const CLOUD = window.GoogleDriveProvider ? window.GoogleDriveProvider.create({ clientId: CFG.googleClientId || '', redirectUri: CFG.googleRedirectUri || '' }) : null;
const DRIVE_MAX_FILE = (CLOUD && CLOUD.MAX_FILE) || 200e6;
const dest = () => (CLOUD && ls.get('lf_dest', 'telegram') === 'drive') ? 'drive' : 'telegram';

let toastT;
function toast(t) { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { e.hidden = true; }, 4000); }

/* ---------- черга в IndexedDB ---------- */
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

/* ---------- підключення ---------- */
function banner(html, onBtn, btnText) {
  const b = $('#banner');
  if (!html) { b.hidden = true; return; }
  b.hidden = false; b.textContent = '';
  const p = document.createElement('div'); p.textContent = html; b.append(p);
  if (onBtn) { const x = document.createElement('button'); x.className = 'chip'; x.type = 'button'; x.textContent = btnText; x.onclick = onBtn; b.append(x); }
}
function setNet(s) { const d = $('#net'); d.className = 'dot' + (s === 'ok' ? ' ok' : s === 'off' ? ' off' : ''); }
function refreshBanner() {
  if (dest() === 'drive') {
    if (!CLOUD) return banner('');
    const cs = CLOUD.state();
    if (cs.status === 'signed_out') return banner('Обрано Google Drive, але авторизація відсутня. Увійдіть у вкладці «Архів», щоб надсилати записи.', () => showTab('arch'), 'Увійти');
    if (cs.status === 'expired') return banner('Сесія Google Drive завершилась. Повторно авторизуйтесь, щоб надіслати записи.', () => CLOUD.resume().catch(() => showTab('arch')), 'Продовжити');
    if (cs.folder === 'missing') return banner('Немає доступу до папки «Chapters» у Google Drive. Перевірте синхронізацію на ПК або увійдіть іншим акаунтом у вкладці «Архів».', () => showTab('arch'), 'Архів');
    if (!cs.online || !navigator.onLine) return banner('Немає інтернету. Нові записи зберігаються на пристрої і підуть у Google Drive після відновлення зв’язку.');
    return banner('');
  }
  if (!GW || GW.includes('ВАШ-')) return banner('Не вказано адресу Worker. Відкрийте файл config.js і вставте адресу вашого Worker.');
  if (isIOS && !standalone) return banner('Спочатку додайте застосунок на екран «Додому»: кнопка «Поділитися» → «На екран “Додому”». Відкрийте його з іконки й тоді підключайте телефон: у Safari і в іконці окреме сховище.');
  if (!token()) return banner('Телефон не підключено.', openSheet, 'Підключити');
  banner('');
}
async function ping() {
  if (dest() === 'drive') {
    const cs = CLOUD ? CLOUD.state() : { status: 'signed_out', online: false };
    setNet(cs.status === 'ok' ? (cs.online ? 'ok' : 'off') : '');
    return;
  }
  if (!GW || !token()) { setNet(''); return; }
  try {
    const r = await fetch(GW + '/ping', { headers: { Authorization: 'Bearer ' + token() } });
    if (r.status === 401) { ls.del('lf_token'); setNet(''); refreshBanner(); drawPair(); return; }
    setNet(r.ok ? 'ok' : 'off');
  } catch (e) { setNet('off'); }
}

/* ---------- файли: типи, назви, стиснення, перевірка лімітів ---------- */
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
function fileLimitError(it) {
  const f = it.file, name = f.name || 'без назви';
  if (dest() === 'drive') {
    if (f.size > DRIVE_MAX_FILE) return `Файл «${name}» (${sz(f.size)}) перевищує ліміт Google Drive Sync (200 МБ).`;
    const q = CLOUD && CLOUD.getQuota ? CLOUD.getQuota() : null;
    if (q && q.limit != null && q.available != null && f.size > q.available) return `У Google Drive недостатньо місця для «${name}» (потрібно ${sz(f.size)}, доступно ${sz(q.available)}).`;
    return '';
  }
  const compressible = it.kind === 'image' && ls.get('lf_pmode', 'original') === 'compressed' && extOf(f.name, f.type) !== 'gif';
  if (f.size > TG_MAX_FILE && !compressible) return `Файл «${name}» (${sz(f.size)}) перевищує ліміт Telegram-бота (50 МБ). Оберіть Google Drive у налаштуваннях або інший файл.`;
  return '';
}

/* ---------- чернетка запису ---------- */
let tray = []; // {file, kind, url}
function drawTray() {
  const t = $('#tray'); t.textContent = '';
  tray.forEach((it, i) => {
    const warn = fileLimitError(it);
    const row = document.createElement('div'); row.className = 'ti' + (warn ? ' warn' : '');
    if (it.kind === 'image') { const im = document.createElement('img'); im.src = it.url; im.alt = ''; row.append(im); }
    else { const ic = document.createElement('div'); ic.className = 'ic'; ic.textContent = it.kind === 'video' ? 'Відео' : it.kind === 'audio' ? 'Аудіо' : 'Файл'; row.append(ic); }
    const sp = document.createElement('span'); sp.textContent = it.file.name || 'файл';
    const sm = document.createElement('small'); sm.textContent = ' · ' + sz(it.file.size); sp.append(sm);
    if (warn) { const tw = document.createElement('small'); tw.className = 'tw'; tw.textContent = warn; sp.append(tw); }
    row.append(sp);
    const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Прибрати');
    x.onclick = () => { if (it.url) URL.revokeObjectURL(it.url); tray.splice(i, 1); drawTray(); };
    row.append(x); t.append(row);
  });
}
function addFiles(files) {
  let firstErr = '';
  for (const f of files) {
    const kind = classify(f);
    const it = { file: f, kind, url: kind === 'image' ? URL.createObjectURL(f) : '' };
    tray.push(it);
    if (!firstErr) firstErr = fileLimitError(it);
  }
  drawTray();
  if (firstErr) toast(firstErr);
}
$('#bph').onclick = () => $('#iph').click();
$('#bfi').onclick = () => $('#ifi').click();
['#iph', '#ifi'].forEach(s => { $(s).onchange = e => { addFiles(Array.from(e.target.files)); e.target.value = ''; }; });

/* ---------- голос ---------- */
let rec = null;
async function toggleRec() {
  if (rec) { rec.mr.stop(); return; }
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast('Запис голосу тут недоступний.'); return; }
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mt = MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : (MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '');
    const mr = new MediaRecorder(s, mt ? { mimeType: mt } : undefined), chunks = [];
    mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    mr.onstop = () => {
      clearInterval(rec.t); s.getTracks().forEach(x => x.stop());
      const type = mr.mimeType || mt || 'audio/mp4', ext = type.includes('webm') ? 'webm' : 'm4a';
      rec = null; $('#brec').classList.remove('on'); $('#rlab').textContent = 'Голос';
      if (chunks.length) addFiles([new File(chunks, `voice_${hms(new Date())}.${ext}`, { type })]);
    };
    mr.start();
    rec = { mr, t0: Date.now(), t: setInterval(() => { const x = Math.floor((Date.now() - rec.t0) / 1000); $('#rlab').textContent = `Стоп ${Math.floor(x / 60)}:${pad(x % 60)}`; }, 500) };
    $('#brec').classList.add('on'); $('#rlab').textContent = 'Стоп 0:00';
  } catch (e) { toast('Немає доступу до мікрофона. Дозвольте його в налаштуваннях iPhone.'); }
}
$('#brec').onclick = toggleRec;

/* ---------- збереження в чергу ---------- */
async function filePart(it, caption, date, mode, i) {
  const f = it.file; let blob = f, name = niceName(f, it.kind === 'video' ? 'video' : it.kind === 'audio' ? 'audio' : it.kind === 'image' ? 'photo' : 'file', i), type = f.type || 'application/octet-stream', kind = 'document';
  const e = extOf(name, type);
  if (it.kind === 'image') {
    if (mode === 'compressed' && e !== 'gif') {
      try { const b = await Promise.race([compress(f), new Promise((_, rj) => setTimeout(() => rj(new Error('timeout')), 15000))]); if (b.size <= TG_MAX_PHOTO) { blob = b; type = 'image/jpeg'; name = name.replace(/\.[^.]+$/, '') + '.jpg'; kind = 'photo'; } } catch (x) { /* лишаємо оригінал */ }
    }
  } else if (it.kind === 'video') { if (type === 'video/mp4' || e === 'mp4' || e === 'm4v') { kind = 'video'; type = 'video/mp4'; } }
  else if (it.kind === 'audio') { if (['m4a', 'mp3', 'mp4'].includes(e) || /audio\/(mp4|mpeg|x-m4a)/.test(type)) kind = 'audio'; }
  const fd = $('#fdate').checked && f.lastModified ? isoDay(new Date(f.lastModified)) : date;
  return { rid: uid(), kind, name, type, blob, size: blob.size, caption: caption || '', date: fd && fd !== isoDay(new Date()) ? fd : null, status: 'wait', error: '' };
}
async function save() {
  const text = $('#txt').value.trim(), files = tray.slice();
  if (!text && !files.length) { toast('Додайте текст або файл.'); return; }
  if (dest() === 'drive') return saveDrive(text, files);
  if (!token()) { toast('Спочатку підключіть телефон.'); openSheet(); return; }
  for (const it of files) { const err = fileLimitError(it); if (err) { toast(err); return; } }
  $('#send').disabled = true;
  try {
    const day = $('#day').value || isoDay(new Date()), date = day !== isoDay(new Date()) ? day : null, mode = ls.get('lf_pmode', 'original');
    const e = { id: uid(), created: Date.now(), parts: [] };
    const single = files.length === 1 && text && text.length <= 900; // підпис до єдиного файлу
    if (text && !single) e.parts.push({ rid: uid(), kind: 'text', text, name: `note_${hms(new Date())}.md`, date, status: 'wait', error: '' });
    for (let i = 0; i < files.length; i++) {
      const part = await filePart(files[i], single ? text : '', date, mode, i + 1);
      if (part.size > TG_MAX_FILE) { toast(`Файл «${part.name}» (${sz(part.size)}) перевищує ліміт Telegram-бота (50 МБ). Оригінал збережено у чернетці.`); return; }
      e.parts.push(part);
    }
    await dbPut(e);
    files.forEach(it => it.url && URL.revokeObjectURL(it.url));
    tray = []; drawTray(); $('#txt').value = ''; $('#day').value = isoDay(new Date());
    await render(); flush();
  } catch (x) { toast('Не вдалося зберегти запис на телефоні. Спробуйте ще раз.'); }
  finally { $('#send').disabled = false; }
}
async function saveDrive(text, files) {
  for (const it of files) { const err = fileLimitError(it); if (err) { toast(err); return; } }
  const q = CLOUD.getQuota ? CLOUD.getQuota() : null;
  if (q && q.limit != null && q.available != null) {
    const total = files.reduce((s, it) => s + it.file.size, 0) + new Blob([text]).size;
    if (total > q.available) { toast(`У Google Drive недостатньо місця (потрібно ${sz(total)}, доступно ${sz(q.available)}).`); return; }
  }
  $('#send').disabled = true;
  try {
    await CLOUD.saveEntry({ date: $('#day').value || isoDay(new Date()), text, files: files.map(x => x.file), useFileDate: $('#fdate').checked });
    files.forEach(it => it.url && URL.revokeObjectURL(it.url));
    tray = []; drawTray(); $('#txt').value = ''; $('#day').value = isoDay(new Date());
    const cs = CLOUD.state();
    if (cs.status === 'signed_out') toast('Запис збережено на пристрої. Увійдіть у Google Drive у вкладці «Архів», щоб надіслати його.');
    else if (cs.status === 'expired') toast('Запис збережено на пристрої. Сесія Google Drive завершилась — повторно авторизуйтесь у вкладці «Архів».');
    else if (!navigator.onLine || !cs.online) toast('Запис збережено на пристрої. Піде в Google Drive, щойно з’явиться інтернет.');
    else toast('Збережено і поставлено в чергу Google Drive.');
    refreshBanner();
    await render();
  } catch (x) { toast(x.message || 'Не вдалося зберегти запис.'); }
  finally { $('#send').disabled = false; }
}
$('#send').onclick = save;

/* ---------- відправка черги Telegram ---------- */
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
  let r; try { r = await fetch(url, init); } catch (e) { p.status = 'wait'; p.error = 'Немає зв’язку із сервером. Повторимо автоматично, коли з’явиться інтернет.'; return 'retry'; }
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (r.ok && j.ok) { p.status = 'done'; p.blob = null; p.error = ''; return 'ok'; }
  if (r.status === 401 && j.code === 'auth') { ls.del('lf_token'); p.status = 'wait'; p.error = 'Сесія Telegram завершилась. Підключіть телефон знову в налаштуваннях.'; return 'auth'; }
  if (r.status === 413) { p.status = 'fail'; p.error = j.error || 'Файл перевищує ліміт Telegram (50 МБ). Зменште файл або надішліть через Google Drive.'; return 'fail'; }
  if ([400, 411, 415, 422].includes(r.status)) { p.status = 'fail'; p.error = j.error || 'Сервер не прийняв запит (помилка даних). Перевірте запис і спробуйте повторити.'; return 'fail'; }
  if (r.status === 409 || r.status === 429 || r.status >= 500) { p.status = 'wait'; p.error = j.error || (r.status === 429 ? 'Забагато запитів. Повторимо автоматично за мить.' : 'Сервер тимчасово недоступний. Повторимо автоматично.'); return 'retry'; }
  p.status = 'fail'; p.error = j.error || `Помилка відправки (${r.status}).`; return 'fail';
}
async function flush() {
  if (busy || !token() || !GW) return;
  busy = true; $('#retry').hidden = true;
  try {
    while (token() && GW) {
      const all = (await dbAll()).sort((a, b) => a.created - b.created);
      const hasWait = all.some(e => e.parts.some(p => p.status === 'wait'));
      if (!hasWait) break;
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
  } catch (x) { /* спробуємо знову пізніше */ }
  finally { busy = false; await trim(); await render(); }
}
async function retryEntry(e) {
  for (const p of e.parts) if (p.status === 'fail') { p.status = 'wait'; p.error = ''; }
  await dbPut(e); await render(); flush();
}
async function trim() {
  const done = (await dbAll()).filter(e => e.parts.every(p => p.status === 'done')).sort((a, b) => b.created - a.created);
  for (const e of done.slice(30)) await dbDel(e.id);
}

/* ---------- список надісланого ---------- */
function summary(e) {
  const t = e.parts.find(p => p.kind === 'text'), cap = e.parts.find(p => p.caption);
  const files = e.parts.filter(p => p.kind !== 'text').map(p => p.name);
  const text = (t ? t.text : cap ? cap.caption : '').slice(0, 160);
  return { text, files: files.join(', ') };
}
function tgStatus(e) {
  if (e.parts.some(p => p.status === 'sending')) return { icon: '↻', text: 'Надсилається…', kind: 'sending' };
  if (e.parts.some(p => p.status === 'fail')) return { icon: '⚠️', text: 'Помилка відправки', kind: 'fail' };
  if (e.parts.some(p => p.status === 'wait')) {
    const offlineOrNoAuth = !navigator.onLine || !token() || !GW;
    return { icon: offlineOrNoAuth ? '💾' : '⏳', text: offlineOrNoAuth ? 'Збережено на пристрої' : 'Очікує відправки', kind: 'wait' };
  }
  return { icon: '✓', text: 'Успішно збережено в Telegram', kind: 'done' };
}
function driveStatus(x) {
  if (x.state === 'sending') return { icon: '↻', text: 'Надсилається…', kind: 'sending' };
  if (x.state === 'failed') return { icon: '⚠️', text: 'Помилка відправки', kind: 'fail' };
  if (x.state === 'queued') {
    const cs = CLOUD ? CLOUD.state() : { status: 'signed_out', online: false };
    const savedOnly = !navigator.onLine || !cs.online || cs.status !== 'ok';
    return { icon: savedOnly ? '💾' : '⏳', text: savedOnly ? 'Збережено на пристрої' : 'Очікує відправки', kind: 'wait' };
  }
  return { icon: '✓', text: 'Успішно збережено в Google Drive', kind: 'done' };
}
async function render() {
  const tgAll = (await dbAll()).map(e => ({ src: 'tg', created: e.created, raw: e }));
  const gdOps = CLOUD ? (await CLOUD.listOps().catch(() => [])).filter(x => x.op && x.op.op === 'add').map(x => ({ src: 'gd', created: x.created, raw: x })) : [];
  const all = tgAll.concat(gdOps).sort((a, b) => b.created - a.created);
  const box = $('#list'); box.textContent = '';
  if (!all.length) { const d = document.createElement('div'); d.className = 'empty'; d.textContent = 'Тут з’являтимуться записи, надіслані з цього телефона.'; box.append(d); $('#retry').hidden = true; return; }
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
    mt.textContent = new Date(item.created).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
      + (s.files ? ' · ' + s.files : '')
      + ' · ' + info.text;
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
      if ((info.kind === 'wait' || info.kind === 'fail' || info.kind === 'sending') && !confirm('Запис ще не надіслано. Видалити його з телефона?')) return;
      if (isTg) await dbDel(item.raw.id);
      else await CLOUD.dropOp(item.raw.opid);
      render();
    };
    acts.append(x); el.append(acts); box.append(el);
  }
  $('#retry').hidden = !waiting;
}
$('#retry').onclick = () => { ping(); flush(); if (CLOUD && CLOUD.isSignedIn()) CLOUD.flush(); };

/* ---------- налаштування і підключення ---------- */
function openSheet() { $('#sheet').hidden = false; drawPair(); }
function closeSheet() { $('#sheet').hidden = true; }
$('#cfgb').onclick = openSheet; $('#shx').onclick = closeSheet;
$('#sheet').onclick = e => { if (e.target.id === 'sheet') closeSheet(); };
let pairId = '';
function drawPair() {
  const box = $('#pair'); box.textContent = '';
  const p = (t, cls) => { const e = document.createElement('p'); e.className = cls || 'hint'; e.textContent = t; return e; };
  const btn = (t, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = t; b.onclick = fn; return b; };
  if (token()) {
    box.append(p('Телефон підключено. Записи йдуть у ваш закритий канал.'));
    box.append(btn('Відключити телефон', async () => {
      if (!confirm('Відключити телефон? Незавершена черга лишиться, але не піде, доки ви знову не підключитесь.')) return;
      try { await fetch(GW + '/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token() } }); } catch (e) {}
      ls.del('lf_token'); setNet(''); refreshBanner(); drawPair(); render();
    }));
    return;
  }
  if (isIOS && !standalone) { box.append(p('Підключайте телефон лише після додавання застосунку на екран «Додому» й відкриття його з іконки.')); return; }
  if (!pairId) {
    box.append(p('Бот надішле шестизначний код у ваш Telegram. Він дійсний 5 хвилин.'));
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
  box.append(p('Введіть код із повідомлення від бота в Telegram.'));
  const inp = document.createElement('input'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.maxLength = 6; inp.autocomplete = 'one-time-code'; inp.placeholder = '······'; box.append(inp);
  box.append(btn('Підтвердити', async () => {
    try {
      const r = await fetch(GW + '/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pairId, code: inp.value }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) { toast(j.error || 'Не вдалося підтвердити код.'); if (/застарів|Забагато/.test(j.error || '')) { pairId = ''; drawPair(); } return; }
      ls.set('lf_token', j.token); pairId = ''; toast('Телефон підключено.'); refreshBanner(); drawPair(); ping(); flush();
    } catch (e) { toast('Немає зв’язку із сервером.'); }
  }));
  box.append(btn('Запросити новий код', () => { pairId = ''; drawPair(); }));
}
function pmHint() { $('#pmhint').textContent = $('#pmode').value === 'original' ? 'Фото надходить у канал файлом без втрати якості. Ліміт Telegram-бота: 50 МБ на файл.' : 'Фото зменшується до 2560 пікселів і надходить як фото Telegram. Займає менше місця.'; }
$('#pmode').value = ls.get('lf_pmode', 'original'); pmHint();
$('#pmode').onchange = e => { ls.set('lf_pmode', e.target.value); pmHint(); drawTray(); };
$('#ver').textContent = 'Версія ' + VERSION;

/* ---------- запуск ---------- */
const today = isoDay(new Date()); $('#day').value = today; $('#day').max = today;
async function recoverSending() {
  for (const e of await dbAll().catch(() => [])) {
    let changed = false;
    for (const p of e.parts) if (p.status === 'sending') { p.status = 'wait'; changed = true; }
    if (changed) await dbPut(e).catch(() => {});
  }
}
refreshBanner();
recoverSending().then(() => render()).then(() => ping()).then(flush);
addEventListener('online', () => { ping(); flush(); render(); });
addEventListener('offline', () => { ping(); render(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { ping(); flush(); } });
setInterval(() => { if (!document.hidden) flush(); }, 30000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- Google Drive: вкладки, вхід, архів, налаштування ---------- */
function showTab(t) {
  $('#tab-write').hidden = t !== 'write'; $('#tab-arch').hidden = t !== 'arch';
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  if (t === 'arch' && window.CSView) window.scrollTo(0, 0);
}
function initCloud() {
  $('#tabs').hidden = false; $('#cloudset').hidden = false;
  document.querySelectorAll('#tabs button').forEach(b => { b.onclick = () => showTab(b.dataset.t); });
  CSAuth.mount({ cloud: CLOUD, gate: $('#gate'), bar: $('#cbar') });
  const view = CSView.mount({ cloud: CLOUD, root: $('#archive'), openComposer: d => { $('#day').value = d; showTab('write'); $('#txt').focus(); } });
  let prev = '';
  const apply = s => {
    const out = s.status === 'signed_out' || s.status === 'signing_in';
    $('#gate').hidden = !out; $('#archive').hidden = out; $('#cbar').hidden = out;
    if (!out && (prev === '' || prev === 'signed_out' || prev === 'signing_in')) {
      view.show();
      if (prev && ls.get('lf_dest', null) === null) { toast('Готово. Нові записи можна надсилати в Google Drive: Налаштування → Куди надсилати.'); }
    }
    if (prev !== s.status) { refreshBanner(); ping(); }
    prev = s.status;
    $('#dest').value = ls.get('lf_dest', 'telegram');
    $('#cloudline').textContent = s.status === 'ok' ? `Google Drive: ${s.email || 'підключено'}` : s.status === 'expired' ? 'Google Drive: потрібно знову увійти у вкладці «Архів».' : 'Google Drive: не підключено. Увійди у вкладці «Архів».';
    $('#crev').hidden = !(CLOUD.hasSession ? CLOUD.hasSession() : CLOUD.isSignedIn());
    render();
  };
  CLOUD.onChange(apply);
  $('#dest').onchange = e => { ls.set('lf_dest', e.target.value); refreshBanner(); ping(); drawTray(); toast(e.target.value === 'drive' ? 'Нові записи йдуть у Google Drive.' : 'Нові записи йдуть у Telegram.'); };
  $('#crev').onclick = () => { if (confirm('Вийти й відкликати доступ застосунку до Google Drive? Наступного разу доведеться підтверджувати доступ заново.')) { CLOUD.signOut({ revoke: true }); } };
  CLOUD.init().then(apply);
  addEventListener('online', () => { CLOUD.setOnline(true); CLOUD.flush(); CLOUD.refresh().then(() => view.refresh()).catch(() => {}); });
  addEventListener('offline', () => CLOUD.setOnline(false));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && CLOUD.isSignedIn()) { CLOUD.flush(); CLOUD.refresh().then(() => view.refresh()).catch(() => {}); } });
  setInterval(() => { if (!document.hidden && CLOUD.isSignedIn()) CLOUD.flush(); }, 30000);
}
if (CLOUD && window.CSAuth && window.CSView) initCloud();
