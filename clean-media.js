/* Rozdily: чисті фото й відео (2.13.0).
   Телефони й фотоапарати дописують у сам файл службові дані: місце зйомки, модель і номер апарата, ім’я власника, приховану мініатюру,
   шматок відео з «живого» фото. Перед відправкою в Google Drive прибираємо їх. Нічого не перестискаємо: картинка і звук лишаються
   байт у байт ті самі, службові дані затираємо на місці (або відрізаємо, коли вони дописані в кінці файлу).
   У файлі лишається тільки потрібне архіву: дата зйомки, поворот кадру, кольори (профіль ICC) і яскравість HDR.
   Місце зйомки повертаємо окремо (geo): воно йде в закриту частину архіву, яку бачить лише власник.
   Що вміємо: JPEG, PNG, WebP, HEIC/AVIF, MOV/MP4/M4V/3GP, M4A. Інші файли лишаються як є.
   Той самий алгоритм — у програмі на ПК (cleanmedia.py). Обидва мають давати однаковий результат байт у байт: це звіряє
   tests/clean_test.py, тож зміни вносимо відразу в обидва файли. */
(function (root) {
'use strict';

/* ---------- дрібне ---------- */
const n2 = (u, a) => u[a] << 8 | u[a + 1];
const n4 = (u, a) => u[a] * 16777216 + (u[a + 1] << 16 | u[a + 2] << 8 | u[a + 3]);
const n8 = (u, a) => n4(u, a) * 4294967296 + n4(u, a + 4);
const lat1 = (u, a, b) => { let s = ''; b = Math.min(b, u.length); for (let i = a; i < b; i += 0x4000) s += String.fromCharCode.apply(null, u.subarray(i, Math.min(b, i + 0x4000))); return s; };
const raw = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
const is = (u, a, s) => { if (a + s.length > u.length) return false; for (let i = 0; i < s.length; i++) if (u[a + i] !== s.charCodeAt(i)) return false; return true; };
const cat = l => { const r = new Uint8Array(l.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of l) { r.set(x, p); p += x.length; } return r; };
const fit = (u, n, v) => { const r = new Uint8Array(n); if (v) r.fill(v); r.set(u); return r; };  // u, доповнене до n байтів
const w4 = v => [v >>> 24, v >> 16 & 255, v >> 8 & 255, v & 255];
const bad = m => new Error('clean: ' + m);
// правки: [місце, нові байти]. Записуємо лише те, що справді змінилося: уже чистий файл лишається собою
function edit(list, at, now, was) { for (let i = 0; i < now.length; i++) if (now[i] !== was[i]) { list.push([at, now]); return; } }
// з правок — новий файл: шматки старого [від, до] і нові байти. null — нічого не змінилося. end — новий кінець файлу
function pieces(list, size, end) {
  if (!list.length && end === size) return null;
  list.sort((x, y) => x[0] - y[0]);
  const out = []; let p = 0;
  for (const [at, b] of list) {
    if (at >= end) break;
    if (at < p) throw bad('правки перетинаються');
    if (at > p) out.push([p, at]);
    const x = at + b.length > end ? b.subarray(0, end - at) : b; out.push(x); p = at + x.length;
  }
  if (p < end) out.push([p, end]);
  return out;
}

/* ---------- місце зйомки ---------- */
function mkGeo(lat, lon, alt) {
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || (lat === 0 && lon === 0)) return null;  // 0,0 — так пишуть, коли місця не було
  const r = (x, k) => Math.floor(x * k + 0.5) / k, g = { lat: r(lat, 1e6), lon: r(lon, 1e6) };
  if (Math.abs(alt) < 20000) g.alt = r(alt, 10);
  return g;
}
// місце у відео — рядком ISO 6709: «+48.8584+002.2945+035.000/» (градуси; рідше градуси й хвилини)
const ISO = /([+-]\d{2}(?:\d{2}){0,2}(?:\.\d+)?)([+-]\d{3}(?:\d{2}){0,2}(?:\.\d+)?)([+-]\d+(?:\.\d+)?)?(?:CRS[\w.:]*)?\//;
function isoDeg(s, w) {
  const m = /^([+-])(\d+)(\.\d+)?$/.exec(s), d = m[2], f = m[3] || '';
  const v = d.length === w ? Number(d + f) : d.length === w + 2 ? Number(d.slice(0, w)) + Number(d.slice(w) + f) / 60
    : Number(d.slice(0, w)) + Number(d.slice(w, w + 2)) / 60 + Number(d.slice(w + 2) + f) / 3600;
  return m[1] === '-' ? -v : v;
}
function isoGeo(s) { const m = ISO.exec(s); return m ? mkGeo(isoDeg(m[1], 2), isoDeg(m[2], 3), m[3] ? Number(m[3]) : NaN) : null; }

/* ---------- EXIF: що потрібно лишити (поворот, дата, кольоровий простір) і де знімали ---------- */
const SZ = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
const DATE = /^(?!0000)\d{4}:\d\d:\d\d \d\d:\d\d:\d\d$/;
function tiffInfo(u) {  // u починається із заголовка TIFF; null — це не TIFF
  const le = is(u, 0, 'II');
  if (!le && !is(u, 0, 'MM')) return null;
  const g2 = a => a + 2 > u.length ? 0 : le ? u[a] | u[a + 1] << 8 : n2(u, a);
  const g4 = a => a + 4 > u.length ? 0 : le ? u[a + 3] * 16777216 + (u[a + 2] << 16 | u[a + 1] << 8 | u[a]) : n4(u, a);
  if (g2(2) !== 42) return null;
  const ifd = at => {
    const r = new Map(); if (at < 8 || at + 2 > u.length) return r;
    for (let i = 0, c = g2(at); i < c; i++) {
      const e = at + 2 + 12 * i; if (e + 12 > u.length) break;
      const tag = g2(e), t = g2(e + 2), n = g4(e + 4), len = (SZ[t] || 0) * n;
      if (!len || r.has(tag)) continue;
      const p = len <= 4 ? e + 8 : g4(e + 8);
      if (p + len <= u.length) r.set(tag, { t, n, p });
    }
    return r;
  };
  const num = x => !x ? 0 : x.t === 3 ? g2(x.p) : x.t === 4 || x.t === 13 ? g4(x.p) : u[x.p];
  const str = x => !x ? '' : lat1(u, x.p, x.p + x.n).replace(/\0[\s\S]*$/, '');
  const rat = (x, i) => { const d = g4(x.p + 8 * i + 4); return d ? g4(x.p + 8 * i) / d : i ? 0 : NaN; };
  const i0 = ifd(g4(4)), ex = ifd(num(i0.get(0x8769))), gps = ifd(num(i0.get(0x8825)));
  let date = null;
  for (const [tag, x] of [[0x9003, ex.get(0x9003)], [0x9004, ex.get(0x9004)], [0x0132, i0.get(0x0132)]]) {
    const s = str(x).trim(); if (!date && DATE.test(s)) date = [tag, s];
  }
  const deg = (v, ref, neg) => {
    if (!v || v.t !== 5) return NaN;
    let x = rat(v, 0); if (v.n > 1) x += rat(v, 1) / 60; if (v.n > 2) x += rat(v, 2) / 3600;
    return str(ref).trim().toUpperCase() === neg ? -x : x;
  };
  const al = gps.get(6), alt = al && al.t === 5 ? rat(al, 0) * (num(gps.get(5)) === 1 ? -1 : 1) : NaN;
  return { orient: num(i0.get(0x0112)), date, ver: str(ex.get(0x9000)), cs: ex.has(0xA001) ? num(ex.get(0xA001)) : 0,
    geo: mkGeo(deg(gps.get(2), gps.get(1), 'S'), deg(gps.get(4), gps.get(3), 'W'), alt) };
}
// найменший EXIF: лише поворот кадру, дата зйомки й кольоровий простір. null — лишати нічого
function miniTiff(i) {
  const or = i.orient >= 2 && i.orient <= 8, d = i.date, own = !!d && d[0] === 0x0132, ex = (!!d && !own) || i.cs > 1;
  if (!or && !d && !ex) return null;
  const e0 = [], e1 = [], ent = (tag, t, n, v) => [tag >> 8, tag & 255, 0, t, ...w4(n), ...v];
  const c0 = or + own + ex, c1 = ex ? (/^\d{4}$/.test(i.ver) ? 1 : 0) + (d && !own ? 1 : 0) + (i.cs ? 1 : 0) : 0;
  const p1 = 8 + 2 + 12 * c0 + 4, p2 = p1 + (ex ? 2 + 12 * c1 + 4 : 0);  // де лежить друга таблиця і де — дата
  if (or) e0.push(ent(0x0112, 3, 1, [0, i.orient, 0, 0]));
  if (own) e0.push(ent(0x0132, 2, 20, w4(p2)));
  if (ex) {
    e0.push(ent(0x8769, 4, 1, w4(p1)));
    if (/^\d{4}$/.test(i.ver)) e1.push(ent(0x9000, 7, 4, [...raw(i.ver)]));
    if (d && !own) e1.push(ent(d[0], 2, 20, w4(p2)));
    if (i.cs) e1.push(ent(0xA001, 3, 1, [i.cs >> 8 & 255, i.cs & 255, 0, 0]));
  }
  const table = e => [e.length >> 8, e.length & 255, ...e.flat(), 0, 0, 0, 0];
  return Uint8Array.from([0x4D, 0x4D, 0, 42, 0, 0, 0, 8, ...table(e0), ...(ex ? table(e1) : []), ...(d ? [...raw(d[1]), 0] : [])]);
}
const NO_TIFF = Uint8Array.from([0x4D, 0x4D, 0, 42, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0]);  // порожній EXIF (для HEIC, де саме місце під нього лишається)

/* ---------- XMP: лишаємо тільки те, без чого фото втратить яскравість HDR чи огляд на 360° (самі числа) ---------- */
const XMP_ID = 'http://ns.adobe.com/xap/1.0/\0';
const NS = [['hdrgm', 'http://ns.adobe.com/hdr-gain-map/1.0/'], ['HDRGainMap', 'http://ns.apple.com/HDRGainMap/1.0/'],
  ['apdi', 'http://ns.apple.com/pixeldatainfo/1.0/'], ['GPano', 'http://ns.google.com/photos/1.0/panorama/']];
const CONT = 'http://ns.google.com/photos/1.0/container/', ITEM = CONT + 'item/';
const SAFE = /^(?:[-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|True|False|true|false|equirectangular|cylindrical|fisheye|urn:com:apple:photo:[\w:]+)$/;
function hdrXmp(s) {
  const pre = uri => { const m = new RegExp('xmlns:([A-Za-z_][A-Za-z0-9_]*)\\s*=\\s*["\']' + uri.replace(/[.]/g, '\\.') + '["\']').exec(s); return m ? m[1] : ''; };
  let ns = '', attrs = '', body = '';
  const pc = pre(CONT), pi = pre(ITEM), items = [];
  if (pc && pi) for (const m of s.matchAll(new RegExp('<' + pc + ':Item\\b([^<>]*)>', 'g'))) {
    const at = k => { const x = new RegExp('\\b' + pi + ':' + k + '\\s*=\\s*["\']([^"\'<>]*)["\']').exec(m[1]); return x ? x[1] : ''; };
    const sem = at('Semantic'), mime = at('Mime'), len = at('Length'), gap = at('Padding');
    if (!/^(Primary|GainMap)$/.test(sem) || !/^image\/(jpeg|heic|heif|avif)$/.test(mime)) continue;
    items.push('<rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="' + sem + '" Item:Mime="' + mime + '"' + (/^\d+$/.test(len) ? ' Item:Length="' + len + '"' : '')
      + (/^\d+$/.test(gap) ? ' Item:Padding="' + gap + '"' : '') + '/></rdf:li>');
  }
  if (items.some(x => x.includes('"GainMap"'))) {
    ns += ' xmlns:Container="' + CONT + '" xmlns:Item="' + ITEM + '"';
    body += '<Container:Directory><rdf:Seq>' + items.join('') + '</rdf:Seq></Container:Directory>';
  }
  for (const [k, uri] of NS) {
    const p = pre(uri), got = new Map(); if (!p) continue;
    for (const m of s.matchAll(new RegExp('\\b' + p + ':([A-Za-z0-9_]+)\\s*=\\s*["\']([^"\'<>]*)["\']', 'g'))) if (!got.has(m[1]) && SAFE.test(m[2])) got.set(m[1], m[2]);
    for (const m of s.matchAll(new RegExp('<' + p + ':([A-Za-z0-9_]+)>([\\s\\S]*?)</' + p + ':\\1>', 'g'))) {
      if (got.has(m[1])) continue;
      const li = [...m[2].matchAll(/<rdf:li>([^<]*)<\/rdf:li>/g)].map(x => x[1].trim()), v = li.length ? li : [m[2].trim()];
      if (v.every(x => SAFE.test(x))) got.set(m[1], li.length ? li : v[0]);
    }
    if (!got.size) continue;
    ns += ' xmlns:' + k + '="' + uri + '"';
    for (const name of [...got.keys()].sort()) {
      const v = got.get(name);
      if (Array.isArray(v)) body += '<' + k + ':' + name + '><rdf:Seq>' + v.map(x => '<rdf:li>' + x + '</rdf:li>').join('') + '</rdf:Seq></' + k + ':' + name + '>';
      else attrs += ' ' + k + ':' + name + '="' + v + '"';
    }
  }
  if (!ns) return '';
  return '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description' + ns + attrs
    + (body ? '>' + body + '</rdf:Description>' : '/>') + '</rdf:RDF></x:xmpmeta>';
}

/* ---------- JPEG ---------- */
const ISO_HDR = 'urn:iso:std:iso:ts:21496:-1\0';
// усі сегменти однієї картинки JPEG від a: { segs: [[мітка, початок, кінець]], end: де вона закінчується }
function jpegSegs(u, a, lim) {
  const segs = []; let p = a + 2;
  while (p + 1 < lim) {
    const m = u[p + 1];
    if (u[p] !== 0xFF || m === 0xFF || m === 0) { p++; continue; }  // зайві байти між мітками програми для перегляду теж пропускають
    if (m === 0xD9) return { a, segs, end: p + 2 };
    if (m === 1 || (m >= 0xD0 && m <= 0xD7)) { p += 2; continue; }
    if (p + 4 > lim) break;
    const e = p + 2 + n2(u, p + 2);
    if (n2(u, p + 2) < 2 || e > lim) { if (segs.some(x => x[0] === 0xDA)) break; throw bad('jpeg'); }
    segs.push([m, p, e]); p = e;
    if (m === 0xDA) {  // далі сама картинка: шукаємо наступну мітку (FF00 і FFD0–FFD7 — її частина)
      for (;;) {
        const q = u.indexOf(0xFF, p);
        if (q < 0 || q + 1 >= lim) { p = lim; break; }
        const x = u[q + 1];
        if (x === 0 || (x >= 0xD0 && x <= 0xD7)) p = q + 2; else if (x === 0xFF) p = q + 1; else { p = q; break; }
      }
    }
  }
  return { a, segs, end: lim };  // файл обірвано: кінцівки немає
}
const xmpOf = (u, s) => s[0] === 0xE1 && is(u, s[1] + 4, XMP_ID) ? lat1(u, s[1] + 4 + XMP_ID.length, s[2]) : null;
const isGain = (u, j) => j.segs.some(s => (s[0] === 0xE2 && is(u, s[1] + 4, ISO_HDR)) || /hdr-gain-map\/1\.0|HDRGainMap\/1\.0|aux:hdrgainmap/.test(xmpOf(u, s) || ''));
// додаткові картинки всередині файлу за таблицею MPF: [[початок, розмір]]
function mpfList(u, s) {
  const b = s[1] + 8, le = is(u, b, 'II'), t = u.subarray(b, s[2]), out = [];
  const g2 = a => a + 2 > t.length ? 0 : le ? t[a] | t[a + 1] << 8 : n2(t, a), g4 = a => a + 4 > t.length ? 0 : le ? t[a + 3] * 16777216 + (t[a + 2] << 16 | t[a + 1] << 8 | t[a]) : n4(t, a);
  const d = g4(4);
  for (let i = 0, c = g2(d); i < c && d + 14 + 12 * i <= t.length; i++) {
    const e = d + 2 + 12 * i; if (g2(e) !== 0xB002) continue;
    for (let k = 1, at = g4(e + 8), n = Math.floor(g4(e + 4) / 16); k < n && at + 16 * k + 16 <= t.length; k++) {
      const size = g4(at + 16 * k + 4), off = g4(at + 16 * k + 8);
      if (size && off) out.push([b + off, size]);
    }
  }
  return out;
}
// прибрати зайве з однієї картинки. main — головна: її EXIF дає дату й місце; mpf — чи лишаємо таблицю додаткових картинок
function jpegClean(u, j, ed, mpf) {
  let info = null, x = 0, h = 0;
  const put = (at, b) => edit(ed, at, b, u.subarray(at, at + b.length));
  for (const s of j.segs) {
    const [m, a, e] = s, b = a + 4;
    if (!((m >= 0xE0 && m <= 0xEF) || m === 0xFE)) continue;
    if (m === 0xE0 && is(u, b, 'JFIF\0')) continue;
    if (m === 0xE2 && (is(u, b, 'ICC_PROFILE\0') || is(u, b, ISO_HDR) || (mpf && is(u, b, 'MPF\0')))) continue;
    if ((m === 0xEE && is(u, b, 'Adobe')) || (m === 0xEA && is(u, b, 'AROT'))) continue;
    if (m === 0xE1 && is(u, b, 'Exif\0') && e - b > 14) {
      const i = tiffInfo(u.subarray(b + 6, e)); if (i && !info) info = i;
      const t = i && !x ? miniTiff(i) : null;
      if (t && t.length <= e - b - 6) { x++; put(b + 6, fit(t, e - b - 6)); continue; }
    }
    const xt = xmpOf(u, s);
    if (xt !== null && !h) { const t = hdrXmp(xt); if (t && t.length <= xt.length) { h++; put(b + XMP_ID.length, fit(raw(t), xt.length, 32)); continue; } }
    // решта (коментарі, підписи, мініатюри, дані виробника): лишається порожній сегмент, який усі програми пропускають
    put(a + 1, Uint8Array.of(0xEF)); put(b, new Uint8Array(e - b));
  }
  return info;
}
function jpegPlan(u) {
  const main = jpegSegs(u, 0, u.length), ed = [];
  const mp = main.segs.find(s => s[0] === 0xE2 && is(u, s[1] + 4, 'MPF\0')), cand = mp ? mpfList(u, mp) : [];
  let q = main.end; while (q < u.length && u[q] === 0 && q < main.end + 65536) q++; cand.push([q, 0]);  // без таблиці чи з хибною — одразу за головною
  const maps = [];
  for (const [a, n] of cand.sort((x, y) => x[0] - y[0])) {
    const from = maps.length ? maps[maps.length - 1].lim : main.end;
    if (a < from || a + 4 > u.length || n2(u, a) !== 0xFFD8 || u[a + 2] !== 0xFF) continue;
    let j; try { j = jpegSegs(u, a, n ? Math.min(u.length, a + n) : u.length); } catch (e) { continue; }
    if (isGain(u, j)) { j.lim = n ? Math.min(u.length, a + n) : j.end; maps.push(j); }  // карта яскравості HDR — частина фото; решта (мініатюри, інші кадри) — ні
  }
  const info = jpegClean(u, main, ed, maps.length > 0);
  let end = main.end;
  const wipe = (a, e) => edit(ed, a, new Uint8Array(e - a), u.subarray(a, e));
  for (const j of maps) { wipe(end, j.a); jpegClean(u, j, ed, false); wipe(j.end, j.lim); end = j.lim; }
  return { list: ed, end, info };
}

/* ---------- PNG і WebP: зайві блоки просто викидаємо ---------- */
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'cICP', 'mDCV', 'mDCv', 'cLLI', 'cLLi', 'bKGD', 'hIST', 'pHYs', 'sPLT', 'acTL', 'fcTL', 'fdAT', 'gmAP', 'gdAT']);
let crcT = null;
function crc(u) {
  if (!crcT) { crcT = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcT[i] = c >>> 0; } }
  let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = crcT[(c ^ u[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function sameAt(u, a, e, b) { if (e - a !== b.length) return false; for (let i = 0; i < b.length; i++) if (u[a + i] !== b[i]) return false; return true; }
function pngPlan(u) {
  const out = []; let p = 8, run = 0, changed = false, info = null, seen = false;
  const drop = (a, e, b) => { if (a > run) out.push([run, a]); if (b) out.push(b); run = e; changed = true; };
  while (p + 12 <= u.length && !seen) {
    const n = n4(u, p), t = lat1(u, p + 4, p + 8), e = p + 12 + n;
    if (e > u.length) throw bad('png');
    if (t === 'eXIf') {
      const i = tiffInfo(u.subarray(p + 8, e - 4)), m = i ? miniTiff(i) : null; if (i && !info) info = i;
      const body = m ? cat([raw(t), m]) : null, b = m ? cat([Uint8Array.from(w4(m.length)), body, Uint8Array.from(w4(crc(body)))]) : null;
      if (!b || !sameAt(u, p, e, b)) drop(p, e, b);
    } else if (!PNG_KEEP.has(t) && (u[p + 4] & 0x20)) drop(p, e);  // підписи, час зміни, дані Apple; невідомі обов’язкові блоки лишаємо
    p = e; seen = t === 'IEND';
  }
  if (!seen) p = u.length; else if (p < u.length) changed = true;  // за кінцем картинки може ховатися необрізаний знімок
  if (p > run) out.push([run, p]);
  return { parts: changed ? out : null, info };
}
const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);
function webpPlan(u) {
  const l4 = a => u[a + 3] * 16777216 + (u[a + 2] << 16 | u[a + 1] << 8 | u[a]), e4 = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const lim = Math.min(u.length, 8 + l4(4)), ch = []; let p = 12, info = null, changed = lim < u.length;
  while (p + 8 <= lim) {
    const t = lat1(u, p, p + 4), n = l4(p + 4), e = Math.min(lim, p + 8 + n + (n & 1));
    if (p + 8 + n > lim) throw bad('webp');
    if (t === 'EXIF') {
      const d = u.subarray(p + 8, p + 8 + n), i = tiffInfo(is(d, 0, 'Exif\0\0') ? d.subarray(6) : d), m = i ? miniTiff(i) : null; if (i && !info) info = i;
      if (m) { const b = cat([raw('EXIF'), Uint8Array.from(e4(m.length)), m, new Uint8Array(m.length & 1)]); if (sameAt(u, p, e, b)) ch.push([t, [p, e]]); else { ch.push([t, b]); changed = true; } } else changed = true;
    } else if (WEBP_KEEP.has(t)) ch.push([t, [p, e]]); else changed = true;
    p = e;
  }
  if (!changed) return { parts: null, info };
  const len = x => x instanceof Uint8Array ? x.length : x[1] - x[0], exif = ch.some(x => x[0] === 'EXIF');
  const out = [cat([raw('RIFF'), Uint8Array.from(e4(4 + ch.reduce((s, x) => s + len(x[1]), 0))), raw('WEBP')])];
  for (const [t, x] of ch) {
    if (t !== 'VP8X') { out.push(x); continue; }
    const b = u.slice(x[0], x[1]); b[8] = b[8] & ~0x0C | (exif ? 8 : 0); out.push(b);  // прапорці «є EXIF», «є XMP»
  }
  return { parts: out, info };
}

/* ---------- MP4, MOV, HEIC: файл складається з «коробок» (4 байти довжини, 4 букви назви, вміст) ---------- */
const NAME = /^[\x20-\x7e\xa9]{4}$/;
function kids(u, a, e) {
  const r = [];
  while (a + 8 <= e) {
    let n = n4(u, a), h = 8; const t = lat1(u, a + 4, a + 8);
    if (n === 1 && a + 16 <= e) { n = n8(u, a + 8); h = 16; } else if (n === 0) n = e - a;
    if (n < h || a + n > e) break;
    r.push({ t, a, b: a + h, e: a + n }); a += n;
  }
  return r;
}
const TOP = new Set(['ftyp', 'styp', 'moov', 'moof', 'mdat', 'mfra', 'sidx', 'ssix', 'pdin', 'wide', 'pnot', 'PICT']);
const MOOV = new Set(['mvhd', 'trak', 'mvex', 'iods', 'ctab', 'clip', 'rmra', 'pssh']);
const TRAK = new Set(['tkhd', 'mdia', 'edts', 'tref', 'load', 'trgr', 'tapt', 'clip', 'matt', 'txas', 'imap']);
const EXTRA = new Set(['udta', 'meta', 'uuid']);  // службові коробки, яким не місце всередині доріжки
const TRACKS = new Set(['vide', 'soun', 'auxv', 'pict', 'tmcd', 'clcp', 'subp', 'hint']);  // доріжки, що лишаються; субтитри — якщо в них немає GPS
const TEXT = new Set(['text', 'sbtl', 'subt']);
const SPHERE = '\xff\xcc\x82\x63\xf8\x55\x4a\x93\x88\x14\x58\x7a\x02\x52\x1f\xdd';  // відео на 360°: без цієї позначки огляд не працює
const OWNER = new Set(['apID', 'ownr', 'akID', 'purd', 'xid ']);  // куплена музика: пошта, ім’я й обліковий запис покупця
function boxGeo(u, k) {
  const g = isoGeo(lat1(u, k.b, Math.min(k.e, k.b + 1000000))); if (g) return g;
  for (const x of kids(u, k.b, k.e)) {
    if (x.t !== 'loci') continue;  // так місце записують 3GP і деякі Android
    let a = x.b + 6; while (a < x.e && u[a]) a++;
    a += 2; if (a + 12 > x.e) continue;
    const f = i => (n4(u, i) | 0) / 65536; return mkGeo(f(a + 4), f(a), f(a + 8));
  }
  return null;
}
const hdlrOf = (u, tr) => { for (const m of kids(u, tr.b, tr.e)) if (m.t === 'mdia') for (const h of kids(u, m.b, m.e)) if (h.t === 'hdlr') return lat1(u, h.b + 8, h.b + 12); return ''; };
/* (2.13.3) Дата зйомки з підпису iPhone — у секундах від 1904 року, як рахує сам файл. У звичайному полі дати (mvhd) після пересилання
   буває день пересилання, а справжня дата лишається тільки в підписі. 0 — підпису немає або дата в ньому незрозуміла */
const WHEN = /^(19[7-9]\d|20\d\d)-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d+)?(?:Z|([+-])(\d\d):?(\d\d))$/;
function shotAt(u, k) {
  const l = kids(u, k.b, k.e), names = l.find(x => x.t === 'keys'), il = l.find(x => x.t === 'ilst'); if (!names || !il) return 0;
  const i = kids(u, names.b + 8, names.e).findIndex(x => lat1(u, x.b, x.e) === 'com.apple.quicktime.creationdate') + 1; if (!i) return 0;
  for (const x of kids(u, il.b, il.e)) {
    if (n4(u, x.a + 4) !== i) continue;
    const d = kids(u, x.b, x.e).find(y => y.t === 'data'), m = d && WHEN.exec(lat1(u, d.b + 8, d.e)); if (!m) return 0;
    const [y, mo, da, h, mi, s] = m.slice(1, 7).map(Number), zone = m[7] ? (Number(m[8]) * 60 + Number(m[9])) * (m[7] === '-' ? -1 : 1) : 0;
    if (mo < 1 || mo > 12 || da < 1 || da > 31 || h > 23 || mi > 59 || s > 59 || Math.abs(zone) > 900) return 0;
    const v = Date.UTC(y, mo - 1, da, h, mi, s) / 1000 - zone * 60 + 2082844800; return v < 4294967296 ? v : 0;
  }
  return 0;
}
// де у файлі лежать дані доріжки: [[від, до], …]
function samples(u, tr) {
  let l = kids(u, tr.b, tr.e);
  for (const t of ['mdia', 'minf', 'stbl']) { const x = l.find(k => k.t === t); if (!x) return []; l = kids(u, x.b, x.e); }
  const get = t => l.find(k => k.t === t), sz = get('stsz'), sc = get('stsc'), co = get('stco') || get('co64');
  if (!sz || !sc || !co) return [];
  const one = n4(u, sz.b + 4), count = n4(u, sz.b + 8), wide = co.t === 'co64' ? 8 : 4, nc = n4(u, co.b + 4), ns = n4(u, sc.b + 4), out = [];
  if ((!one && sz.b + 12 + 4 * count > sz.e) || co.b + 8 + wide * nc > co.e || sc.b + 8 + 12 * ns > sc.e) return [];
  let i = 0, r = 0;
  for (let c = 0; c < nc && i < count; c++) {
    while (r + 1 < ns && n4(u, sc.b + 8 + 12 * (r + 1)) <= c + 1) r++;
    let n = 0; const k = Math.min(ns ? n4(u, sc.b + 12 + 12 * r) : 0, count - i);  // стільки кадрів у цьому шматку
    if (one) n = one * k; else for (let j = i; j < i + k; j++) n += n4(u, sz.b + 12 + 4 * j);
    i += k;
    const at = wide === 8 ? n8(u, co.b + 8 + 8 * c) : n4(u, co.b + 8 + 4 * c), last = out[out.length - 1];
    if (last && last[1] === at) last[1] += n; else if (n) out.push([at, at + n]);
  }
  return out;
}
async function bmffPlan(rd) {
  const size = rd.size, top = [], ed = []; let p = 0, end = size, geo = null, info = null;
  while (p + 8 <= size) {
    const h = await rd.read(p, Math.min(size, p + 16)), t = lat1(h, 4, 8); let n = n4(h, 0), hl = 8;
    if (n === 1 && h.length === 16) { n = n8(h, 8); hl = 16; } else if (n === 0) n = size - p;
    if (!NAME.test(t) || n < hl) break;
    if (p + n > size) { if (t !== 'mdat') break; n = size - p; }  // файл обірвано
    top.push({ t, a: p, b: p + hl, e: p + n }); p += n;
  }
  const has = t => top.some(x => x.t === t);
  if (p < size) { if (!has('mdat') || !(has('moov') || has('meta'))) throw bad('mp4'); end = p; }  // хвіст, дописаний за кінцем відео (так робить Samsung)
  // затерти нулями шматок файлу, не тримаючи його цілим у пам’яті
  const wipe = async (a, e) => { for (; a < e; a += 4194304) { const b = Math.min(e, a + 4194304), was = await rd.read(a, b); edit(ed, a, new Uint8Array(b - a), was); } };
  const inData = r => top.some(x => x.t === 'mdat' && r[0] >= x.b && r[1] <= x.e);
  for (const x of top) {
    if (x.t === 'moov') {
      if (x.e - x.a > 1e8) throw bad('moov');
      const m = await rd.read(x.a, x.e), w = m.slice(), ks = kids(m, x.b - x.a, m.length);
      if (ks.some(k => k.t === 'cmov')) throw bad('cmov');
      const blank = k => { if (k.t !== 'free' && k.t !== 'skip') w.set(raw('free'), k.a + 4); w.fill(0, k.b, k.e); };
      const video = ks.some(k => k.t === 'trak' && /^(vide|pict)$/.test(hdlrOf(m, k))); let when = 0;
      const extra = k => {  // службова коробка: місце зйомки забираємо собі, саму коробку затираємо
        const g = k.t === 'free' || k.t === 'skip' ? null : boxGeo(m, k); if (g && !geo) geo = g;
        // звук: теги музики (виконавець, альбом) — не службові дані. Затираємо, лише коли там місце запису чи це «Диктофон» (його назва — адреса)
        if (video || g || k.t === 'free' || k.t === 'skip' || /VoiceMemos|quicktime\.location/.test(lat1(m, k.b, Math.min(k.e, k.b + 1000000)))) { if (k.t === 'meta' && !when) when = shotAt(m, k); blank(k); return; }
        if (k.t !== 'udta' && k.t !== 'meta') return;
        const walk = q => { for (const y of q) { if (OWNER.has(y.t)) blank(y); else if (y.t === 'ilst') walk(kids(m, y.b, y.e)); else if (y.t === 'meta') walk(kids(m, y.b + 4, y.e)); } };
        walk(k.t === 'meta' ? kids(m, k.b + 4, k.e) : kids(m, k.b, k.e));
      };
      for (const k of ks) {
        if (k.t !== 'trak') { if (!MOOV.has(k.t)) extra(k); continue; }
        const h = hdlrOf(m, k); let kill = !TRACKS.has(h) && !TEXT.has(h) && h !== '';
        const data = kill || TEXT.has(h) ? samples(m, k).filter(inData) : [];
        if (TEXT.has(h) && video) {  // дрони пишуть координати кожної секунди субтитрами
          let s = ''; for (const r of data.slice(0, 5)) s += lat1(await rd.read(r[0], Math.min(r[1], r[0] + 2048)), 0, 2048);
          kill = /GPS|latitude|longitude/i.test(s);
        }
        if (kill) { blank(k); for (const r of data) await wipe(r[0], r[1]); continue; }  // доріжка датчиків: місце щосекунди, обличчя, нахил
        for (const y of kids(m, k.b, k.e)) {
          if (y.t === 'uuid' && is(m, y.b, SPHERE)) continue;
          if (!TRAK.has(y.t)) { extra(y); continue; }
          if (y.t === 'mdia') for (const z of kids(m, y.b, y.e)) { if (EXTRA.has(z.t)) extra(z); else if (z.t === 'minf') for (const q of kids(m, z.b, z.e)) if (EXTRA.has(q.t)) extra(q); }
        }
      }
      // справжня дата зйомки — у звичайне поле дати: відео, кожної доріжки та її даних (час за Гринвічем, без часового поясу)
      const stamp = b => { const long = m[b.b] === 1; if (b.e - b.b < (long ? 20 : 12)) return; if (long) w.fill(0, b.b + 4, b.b + 8); w.set(w4(when), b.b + (long ? 8 : 4)); };
      if (when) for (const k of ks) {
        if (k.t === 'mvhd') stamp(k);
        if (k.t !== 'trak' || is(w, k.a + 4, 'free')) continue;
        for (const y of kids(m, k.b, k.e)) { if (y.t === 'tkhd') stamp(y); else if (y.t === 'mdia') for (const z of kids(m, y.b, y.e)) if (z.t === 'mdhd') stamp(z); }
      }
      edit(ed, x.a, w, m);
    } else if (x.t === 'meta') {
      const m = await rd.read(x.a, x.e), ks = kids(m, x.b - x.a + 4, m.length), inf = ks.find(k => k.t === 'iinf'), loc = ks.find(k => k.t === 'iloc'), dat = ks.find(k => k.t === 'idat');
      if (!inf || !loc) {  // підписи до відео, а не фото
        const g = boxGeo(m, { b: x.b - x.a, e: m.length }); if (g && !geo) geo = g;
        edit(ed, x.a + 4, raw('free'), m.subarray(4)); edit(ed, x.b, new Uint8Array(x.e - x.b), m.subarray(x.b - x.a)); continue;
      }
      const want = new Map();  // HEIC, AVIF: номери частин, де лежать EXIF і XMP
      for (const k of kids(m, inf.b + (m[inf.b] ? 8 : 6), inf.e)) {
        const v = m[k.b]; if (k.t !== 'infe' || v < 2) continue;
        const id = v === 2 ? n2(m, k.b + 4) : n4(m, k.b + 4); let a = k.b + (v === 2 ? 8 : 10); const t = lat1(m, a, a + 4);
        if (t === 'Exif') want.set(id, 'e');
        else if (t === 'mime') { a += 4; while (a < k.e && m[a]) a++; if (/^\0[^\0]*rdf\+xml/.test(lat1(m, a, k.e))) want.set(id, 'x'); }
      }
      const v = m[loc.b]; let a = loc.b + 4; const os = m[a] >> 4, ls = m[a] & 15, bs = m[a + 1] >> 4, xs = v ? m[a + 1] & 15 : 0; a += 2;
      const num = n => { let r = 0; while (n-- > 0) r = r * 256 + (a < loc.e ? m[a] : 0), a++; return r; };
      for (let c = num(v < 2 ? 2 : 4); c > 0 && a < loc.e; c--) {
        const id = num(v < 2 ? 2 : 4), how = v ? num(2) & 15 : 0; num(2);
        const base = num(bs), ex = []; for (let k = num(2); k > 0 && a < loc.e; k--) { num(xs); const o = num(os); ex.push([base + o, num(ls)]); }
        const what = want.get(id); if (!what || how > 1 || (how === 1 && !dat)) continue;
        const sh = how === 1 ? x.a + dat.b : 0, lens = ex.map(y => [sh + y[0], sh + y[0] + y[1]]).filter(y => y[1] > y[0] && y[1] <= size);
        if (lens.length !== 1) { for (const y of lens) await wipe(y[0], y[1]); continue; }
        const [f, t] = lens[0], d = await rd.read(f, t); let now;
        if (what === 'x') { const s = hdrXmp(lat1(d, 0, d.length)); now = fit(raw(s.length <= d.length ? s : ''), d.length, 32); }
        else {
          const o = 4 + n4(d, 0), i = d.length > 12 && o + 14 <= d.length ? tiffInfo(d.subarray(o)) : null, mt = i ? miniTiff(i) || NO_TIFF : null; if (i && !info) info = i;
          now = mt && mt.length <= d.length - o ? cat([d.subarray(0, 4), new Uint8Array(o - 4), fit(mt, d.length - o)]) : new Uint8Array(d.length);
          if (mt && o >= 10) now.set(raw('Exif\0\0'), o - 6);
        }
        edit(ed, f, now, d);
      }
    } else if (!TOP.has(x.t)) {  // вільне місце, XMP, підписи, дописане відео «живого» фото
      if (x.t !== 'free' && x.t !== 'skip') edit(ed, x.a + 4, raw('free'), raw(x.t));
      await wipe(x.b, x.e);
    }
  }
  return { list: ed, end, info, geo };
}

/* ---------- спільне ---------- */
/* rd: { size, read(від, до) → Promise<Uint8Array> }. Повертає { parts, geo, date }: parts — з чого скласти чистий файл
   (шматки старого [від, до] і нові байти) або null, якщо файл уже чистий чи такі файли ми не чистимо. Не вийшло прочитати — помилка */
async function plan(rd) {
  const h = await rd.read(0, Math.min(16, rd.size)); let r = { parts: null, info: null };
  if (h[0] === 0xFF && h[1] === 0xD8 && h[2] === 0xFF) { r = jpegPlan(await rd.read(0, rd.size)); r.parts = pieces(r.list, rd.size, r.end); }
  else if (is(h, 0, '\x89PNG\r\n\x1a\n')) r = pngPlan(await rd.read(0, rd.size));
  else if (is(h, 0, 'RIFF') && is(h, 8, 'WEBP')) r = webpPlan(await rd.read(0, rd.size));
  else if (/^(ftyp|moov|mdat|wide|free|skip|pnot)$/.test(lat1(h, 4, 8))) { r = await bmffPlan(rd); r.parts = pieces(r.list, rd.size, r.end); }
  const parts = r.parts && r.parts.map(x => x instanceof Uint8Array && x.length !== x.buffer.byteLength ? x.slice() : x);  // без хвостів спільної пам’яті: частини зберігає база телефона
  return { parts, geo: r.geo || (r.info && r.info.geo) || null, date: r.info && r.info.date ? r.info.date[1] : '' };
}
const reader = blob => ({ size: blob.size, read: async (a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer()) });
const build = (blob, parts, type) => new Blob(parts.map(x => x instanceof Uint8Array ? x : blob.slice(x[0], x[1])), { type: type || blob.type || '' });
// те саме з перевіркою: складений файл ще раз розбираємо — він має прочитатися й бути вже чистим. Інакше щось не так: краще лишити старий
async function make(blob, parts, type) { const b = build(blob, parts, type); if ((await plan(reader(b))).parts) throw new Error('файл склався не так'); return b; }
/* Чистий файл: { blob, parts, geo, date, changed, ok }. Файл, який не вдалося розібрати, лишається як є (ok: false): запис важливіший.
   УВАГА: у базу телефона (IndexedDB) blob не класти, лише сам файл і parts. Safari зберігає шматок файлу як увесь файл, без меж
   (WebKit, BlobRegistryImpl.cpp, populateBlobsForFileWriting), і складений з них чистий файл зіпсувався б. Далі — build(файл, parts) */
async function clean(blob) {
  try {
    const p = await plan(reader(blob));
    return { blob: p.parts ? await make(blob, p.parts) : blob, parts: p.parts || null, geo: p.geo, date: p.date, changed: !!p.parts, ok: true };
  } catch (e) { return { blob, parts: null, geo: null, date: '', changed: false, ok: false }; }
}
// фото, яке телефон сам перетворив на JPEG (з HEIC): повертаємо в нього дату зйомки
async function dated(blob, date) {
  const u = new Uint8Array(await blob.slice(0, 20).arrayBuffer());
  if (!DATE.test(date || '') || n2(u, 0) !== 0xFFD8) return blob;
  const at = is(u, 6, 'JFIF\0') ? 4 + n2(u, 4) : 2, t = miniTiff({ orient: 1, date: [0x9003, date], ver: '0232', cs: 0 });
  const all = new Uint8Array(await blob.arrayBuffer());  // цілим шматком пам’яті: такий файл база телефона зберігає правильно
  return new Blob([cat([all.subarray(0, at), Uint8Array.from([0xFF, 0xE1, t.length + 8 >> 8, t.length + 8 & 255]), raw('Exif\0\0'), t, all.subarray(at)])], { type: blob.type });
}
// місце зйомки з чужих рук (запис з Google Drive): лише числа потрібного вигляду або null
const okGeo = g => g && typeof g === 'object' && typeof g.lat === 'number' && typeof g.lon === 'number' ? mkGeo(g.lat, g.lon, typeof g.alt === 'number' ? g.alt : NaN) : null;

const api = { clean, plan, build, make, dated, okGeo };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CleanMedia = api;
})(typeof window !== 'undefined' ? window : globalThis);
