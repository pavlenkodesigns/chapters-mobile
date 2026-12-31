/* Rozdily: копії відео силами самого телефона чи браузера (WebCodecs, 2.19.0).
   Легка копія, щоб відео швидко відкривалося: await LiteVideo.copy(file, { onProgress, signal }) -> { blob, w, h } або null, коли не вийшла чи не потрібна.
   Хороша копія замість завеликого оригіналу (2.25.0): await LiteVideo.plan(file) -> { size, sec } — скільки вона приблизно важитиме, або null;
   await LiteVideo.good(file, { disk, top, onProgress, signal }) -> { blob, w, h, sec } або null. top — важчою за стільки байтів копія бути не може.
   Для проби (video-check.html): const v = LiteVideo.open(); await v.make(file, { onProgress }) -> { blob, w, h, sec, … }; v.close().
   Працює в окремому потоці: це цей самий файл, відкритий як Worker, тому екран не завмирає.
   Легка копія така, як робить програма на комп’ютері (cloudsync.py, make_lite_file): H.264 до 1280 точок по довшому боці, до 30 кадрів за секунду,
   звук без змін, без місця зйомки й інших службових даних. Читає MP4 і MOV з H.264 або HEVC — те, що пишуть телефони.
   Хороша копія (GOOD): до 1920 точок і до 60 кадрів, з датою зйомки. Вона важить сотні мегабайтів, тому пишемо її не в пам’ять,
   а одразу у файл на диску телефона (disk): make(file, { ...LiteVideo.GOOD, disk: 'назва.mp4' }).
   Не вийшло — помилка з кодом (code): format, codec, edits, audio, big, stuck, broken, full, stop.
   Чотири особливості Safari, через які код саме такий:
   - кадри з розкодувальника можуть прийти не по порядку (WebKit 287516): порядок беремо з самого файлу і чекаємо на потрібний кадр (drain);
   - телефон заблокували або згорнули сторінку — відеочип забувають, кодувальник падає: продовжуємо з останнього опорного кадру (work);
   - склеєний із шматків файл Safari неправильно кладе в базу: звук читаємо в пам’ять, а не беремо шматком оригіналу (sound);
   - скільки даних на секунду віддає кодувальник, Safari міряє за годинником, а не за самим відео. Швидкий телефон кодує хвилину за двадцять
     секунд, тому отримує лише половину того, що просили, і картинка гірша. Просимо стільки, щоб вийшло те, що треба (ask). */
(function (root) {
'use strict';
class LiteError extends Error { constructor(code, msg) { super(msg || code); this.name = 'LiteError'; this.code = code; } }
const errOf = e => ({ code: e instanceof LiteError ? e.code : (e && e.name) || 'Error', msg: String((e && e.message) || e).slice(0, 200) });

/* ---------- читання MP4 і MOV ---------- */
const str = (d, p) => String.fromCharCode(d.getUint8(p), d.getUint8(p + 1), d.getUint8(p + 2), d.getUint8(p + 3));
const bytes = (d, a, b) => new Uint8Array(d.buffer, d.byteOffset + a, b - a);
const read = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());
async function topBoxes(blob) {
  const out = [];
  for (let p = 0; p + 8 <= blob.size;) {
    const u = await read(blob, p, Math.min(p + 16, blob.size)), h = new DataView(u.buffer), type = str(h, 4); let size = h.getUint32(0), hd = 8;
    if (size === 1 && u.length >= 16) { size = Number(h.getBigUint64(8)); hd = 16; } else if (size === 0) size = blob.size - p;
    if (size < hd) break;
    out.push({ type, p, hd, size }); p += size;
  }
  return out;
}
function* kids(d, a, b) {
  for (let p = a; p + 8 <= b;) {
    let size = d.getUint32(p), hd = 8; const type = str(d, p + 4);
    if (size === 1 && p + 16 <= b) { size = Number(d.getBigUint64(p + 8)); hd = 16; } else if (size === 0) size = b - p;
    if (size < hd || p + size > b) break;
    yield { type, a: p + hd, b: p + size }; p += size;
  }
}
const kid = (d, box, type) => { for (const k of kids(d, box.a, box.b)) if (k.type === type) return k; return null; };
const path = (d, box, ...names) => names.reduce((x, n) => x && kid(d, x, n), box);

function readTrack(d, trak) {
  const tk = kid(d, trak, 'tkhd'), md = path(d, trak, 'mdia', 'mdhd'), hd = path(d, trak, 'mdia', 'hdlr'), st = path(d, trak, 'mdia', 'minf', 'stbl');
  if (!tk || !md || !hd || !st) return null;
  const t = { kind: str(d, hd.a + 8), on: d.getUint8(tk.a + 3) & 1, n: 0, media: 0, empty: 0, shown: 0, total: 0 }, v1 = d.getUint8(tk.a) === 1, m1 = d.getUint8(md.a) === 1;
  t.matrix = bytes(d, tk.a + (v1 ? 52 : 40), tk.a + (v1 ? 88 : 76)).slice(); t.scale = d.getUint32(md.a + (m1 ? 20 : 12));
  // монтажний список: з якого місця і скільки показувати. Кілька шматків чи змінена швидкість — не наш випадок (cut)
  const el = path(d, trak, 'edts', 'elst');
  if (el) {
    t.elst = bytes(d, el.a, el.b).slice(); const w = d.getUint8(el.a) === 1, n = d.getUint32(el.a + 4); let real = 0;
    for (let i = 0, p = el.a + 8; i < n; i++, p += w ? 20 : 12) {
      const dur = w ? Number(d.getBigUint64(p)) : d.getUint32(p), mt = w ? Number(d.getBigInt64(p + 8)) : d.getInt32(p + 4), rate = d.getInt32(p + (w ? 16 : 8)); t.total += dur;
      if (mt < 0) { if (!real) t.empty += dur; } else if (++real > 1 || rate !== 0x10000) t.cut = true; else { t.media = mt; t.shown = dur; }
    }
  }
  const tab = n => kid(d, st, n), sd = tab('stsd'), sz = tab('stsz'), sc = tab('stsc'), tts = tab('stts'), ct = tab('ctts'), ss = tab('stss'), co = tab('stco') || tab('co64');
  if (sz) t.n = d.getUint32(sz.a + 8);
  if (!sd || !d.getUint32(sd.a + 4) || !sz || !sc || !tts || !co) return t;
  const e = { p: sd.a + 8, size: d.getUint32(sd.a + 8), type: str(d, sd.a + 12) }; t.codec = e.type;
  if (t.kind === 'vide') {
    t.w = d.getUint16(e.p + 32); t.h = d.getUint16(e.p + 34);
    for (const k of kids(d, e.p + 86, e.p + e.size)) {
      if (k.type === 'avcC' || k.type === 'hvcC') { t.cfgType = k.type; t.cfg = bytes(d, k.a, k.b).slice(); }
      else if (k.type === 'pasp') t.pasp = bytes(d, k.a, k.b).slice();
      else if (k.type === 'colr' && /^ncl[cx]$/.test(str(d, k.a))) t.trc = d.getUint16(k.a + 6);
    }
    t.bits = t.cfgType === 'hvcC' ? 8 + (t.cfg[17] & 7) : 8; t.hdr = t.trc === 16 || t.trc === 18;
  } else if (t.kind === 'soun' && e.type === 'mp4a') {
    const ver = d.getUint16(e.p + 16), from = e.p + 36 + (ver === 1 ? 16 : ver === 2 ? 36 : 0);
    t.ch = d.getUint16(e.p + 24); t.rate = d.getUint32(e.p + 32) >>> 16;
    const find = (a, b) => { for (const k of kids(d, a, b)) { if (k.type === 'esds') return bytes(d, k.a, k.b).slice(); if (k.type === 'wave') { const x = find(k.a, k.b); if (x) return x; } } return null; };
    t.esds = find(from, e.p + e.size);
  }
  // таблиці: де лежить кожен кадр, скільки важить і коли показується
  const n = t.n, one = d.getUint32(sz.a + 4), size = new Uint32Array(n), off = new Float64Array(n), cts = new Float64Array(n), dur = new Uint32Array(n), key = new Uint8Array(n);
  for (let i = 0; i < n; i++) size[i] = one || d.getUint32(sz.a + 12 + i * 4);
  { let i = 0, tm = 0; const c = d.getUint32(tts.a + 4); for (let k = 0; k < c; k++) { const q = d.getUint32(tts.a + 8 + k * 8), dt = d.getUint32(tts.a + 12 + k * 8); for (let j = 0; j < q && i < n; j++, i++) { cts[i] = tm; dur[i] = dt; tm += dt; } } }
  if (ct) { let i = 0; const c = d.getUint32(ct.a + 4); for (let k = 0; k < c; k++) { const q = d.getUint32(ct.a + 8 + k * 8), o = d.getInt32(ct.a + 12 + k * 8); for (let j = 0; j < q && i < n; j++, i++) cts[i] += o; } }
  if (ss) { const c = d.getUint32(ss.a + 4); for (let k = 0; k < c; k++) { const i = d.getUint32(ss.a + 8 + k * 4) - 1; if (i < n) key[i] = 1; } } else key.fill(1);
  { const big = co.type === 'co64', cn = d.getUint32(co.a + 4), sn = d.getUint32(sc.a + 4); let i = 0, s = 0;
    for (let c = 0; c < cn && i < n; c++) { while (s + 1 < sn && d.getUint32(sc.a + 8 + (s + 1) * 12) - 1 <= c) s++;
      let p = big ? Number(d.getBigUint64(co.a + 8 + c * 8)) : d.getUint32(co.a + 8 + c * 4); const per = d.getUint32(sc.a + 12 + s * 12); if (d.getUint32(sc.a + 16 + s * 12) > 1) t.cut = true;
      for (let j = 0; j < per && i < n; j++, i++) { off[i] = p; p += size[i]; } } }
  t.ok = true; return Object.assign(t, { size, off, cts, dur, key });
}
async function parse(blob) {
  const top = await topBoxes(blob), mv = top.find(x => x.type === 'moov');
  if (!mv) throw new LiteError('format', 'не MP4 і не MOV'); if (mv.size > 200e6) throw new LiteError('format', 'завеликий зміст файлу');
  const u = await read(blob, mv.p, mv.p + mv.size), d = new DataView(u.buffer), box = { a: mv.hd, b: mv.size }, mh = kid(d, box, 'mvhd');
  if (!mh || kid(d, box, 'mvex')) throw new LiteError('format', 'файл записано шматками');
  const tr = []; for (const k of kids(d, box.a, box.b)) if (k.type === 'trak') { const t = readTrack(d, k); if (t && t.n) tr.push(t); }
  const best = f => tr.filter(f).sort((a, b) => b.on - a.on || (b.w * b.h || 0) - (a.w * a.h || 0))[0] || null;
  const vid = best(t => t.kind === 'vide' && t.ok && t.cfg), aud = best(t => t.kind === 'soun' && t.ok && t.esds);
  if (!vid) throw new LiteError('codec', 'немає відео H.264 чи HEVC: ' + tr.map(t => t.kind + '/' + t.codec).join(', '));
  if (vid.cut) throw new LiteError('edits', 'відео складене з кількох шматків');
  if (!aud && tr.some(t => t.kind === 'soun')) throw new LiteError('audio', 'звук не AAC: ' + tr.filter(t => t.kind === 'soun').map(t => t.codec).join(', '));
  const long = d.getUint8(mh.a) === 1;  // made — коли знято (секунди від 1904 року, як у самому файлі)
  return { mscale: d.getUint32(mh.a + (long ? 20 : 12)), made: d.getUint32(mh.a + (long ? 8 : 4)), vid, aud };
}
const hex2 = b => b.toString(16).padStart(2, '0').toUpperCase();
function codecOf(v) {
  const c = v.cfg; if (v.cfgType === 'avcC') return 'avc1.' + hex2(c[1]) + hex2(c[2]) + hex2(c[3]);
  let f = ((c[2] << 24) | (c[3] << 16) | (c[4] << 8) | c[5]) >>> 0, r = 0; for (let i = 0; i < 32; i++) { r = (r << 1) | (f & 1); f >>>= 1; }
  const cons = [...c.subarray(6, 12)]; while (cons.length && !cons[cons.length - 1]) cons.pop();
  return `hvc1.${['', 'A', 'B', 'C'][c[1] >> 6]}${c[1] & 31}.${(r >>> 0).toString(16).toUpperCase()}.${c[1] & 32 ? 'H' : 'L'}${c[12]}${cons.map(b => '.' + b.toString(16).toUpperCase()).join('')}`;
}

/* ---------- що саме показувати ---------- */
/* t — момент показу кожного кадру файлу в мікросекундах; idx — кадри, які беремо, у порядку показу (не частіше за fps); key — де поставити опорний
   кадр: з нього починається перемотка, з нього ж продовжуємо обірвану роботу; depth — скільки кадрів щонайбільше чекають на пізніший за ними у файлі */
function planOf({ vid, mscale }, o) {
  const n = vid.n, t = new Float64Array(n), lag = vid.empty / mscale * 1e6, at = o.from * 1e6, end = Math.min(vid.shown ? vid.shown / mscale * 1e6 : Infinity, o.limit ? at + o.limit * 1e6 : Infinity), all = [];
  for (let i = 0; i < n; i++) { const x = Math.round((vid.cts[i] - vid.media) / vid.scale * 1e6), ok = x > at - 500 && x < end - 500; t[i] = Math.round((ok && x < 0 ? 0 : x) + lag); if (ok) all.push(i); }
  if (!all.length) throw new LiteError('broken', 'у відео немає кадрів');
  all.sort((a, b) => t[a] - t[b]);
  // 60 чи 59,94 кадру — беремо рівно кожен другий, 120 — кожен четвертий: так рух лишається рівним
  const most = 1e6 / o.fps, span = all.length > 1 ? (t[all[all.length - 1]] - t[all[0]]) / (all.length - 1) : most, thin = span < most * 0.97, nth = Math.round(most / span), step = Math.abs(nth * span / most - 1) < 0.03 ? nth * span : most, idx = [], key = []; let next = null, lastKey = -1e12, last = 0;
  for (const i of all) {
    const x = t[i]; if (thin && next !== null && x < next - step * 0.4) continue;
    next = next === null ? x + step : Math.max(next + step, x + step * 0.5);
    const k = x - lastKey >= o.keySec * 1e6 - 1000; if (k) lastKey = x; idx.push(i); key.push(k); if (i > last) last = i;
  }
  let depth = 0; for (let i = 1; i < n; i++) { let c = 0; for (let j = Math.max(0, i - 32); j < i; j++) if (t[j] > t[i]) c++; if (c > depth) depth = c; }
  return { t, idx, key, last, depth, fps: 1e6 / span };
}
const syncOf = (vid, t, i) => { let s = i; while (s > 0 && !(vid.key[s] && t[s] <= t[i])) s--; return s; };  // звідки почати розкодовувати, щоб дістати кадр i

/* ---------- запис MP4 ---------- */
const U = (n, w) => { const a = new Uint8Array(w), d = new DataView(a.buffer); if (w === 1) a[0] = n; else if (w === 2) d.setUint16(0, n); else d.setUint32(0, n); return a; };
const cat = parts => { let n = 0; for (const p of parts) n += p.length; const a = new Uint8Array(n); n = 0; for (const p of parts) { a.set(p, n); n += p.length; } return a; };
const asc = s => Uint8Array.from(s, c => c.charCodeAt(0));
const box = (type, ...parts) => { const b = cat(parts); return cat([U(b.length + 8, 4), asc(type), b]); };
const full = (type, flags, ...parts) => box(type, U(flags, 4), ...parts);
const list = arr => { const a = new Uint8Array(arr.length * 4), d = new DataView(a.buffer); for (let i = 0; i < arr.length; i++) d.setUint32(i * 4, arr[i]); return a; };
const runs = arr => { const out = []; for (let i = 0; i < arr.length; i++) { const k = out.length; if (k && out[k - 1] === arr[i]) out[k - 2]++; else out.push(1, arr[i]); } return out; };
const zero = n => new Uint8Array(n), sum = a => { let s = 0; for (const x of a) s += x; return s; };
const IDENT = list([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000]);
const PRI = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 }, TRC = { bt709: 1, smpte170m: 6, linear: 8, 'iec61966-2-1': 13, pq: 16, hlg: 18 }, MTX = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9 };
// у якій системі кольорів записав кодувальник. Не сказав — мовчимо й ми: програвач прочитає це з самого відео
const colr = c => c && PRI[c.primaries] && TRC[c.transfer] && c.matrix in MTX ? [box('colr', asc('nclx'), U(PRI[c.primaries], 2), U(TRC[c.transfer], 2), U(MTX[c.matrix], 2), U(c.fullRange ? 0x80 : 0, 1))] : [];
function trakBox(t, id, mscale, chunkOff, made) {
  const video = t.kind === 'vide', total = sum(t.durs), dur = t.long(mscale);
  const entry = video
    ? box(t.hevc ? 'hvc1' : 'avc1', zero(6), U(1, 2), zero(16), U(t.w, 2), U(t.h, 2), U(0x480000, 4), U(0x480000, 4), U(0, 4), U(1, 2), zero(32), U(24, 2), U(0xffff, 2), box(t.hevc ? 'hvcC' : 'avcC', t.cfg), ...colr(t.col), ...(t.pasp ? [box('pasp', t.pasp)] : []))
    : box('mp4a', zero(6), U(1, 2), zero(8), U(t.ch || 2, 2), U(16, 2), U(0, 4), U((t.rate << 16) >>> 0, 4), box('esds', t.esds));
  const sc = []; t.chunks.forEach((n, i) => { if (!i || t.chunks[i - 1] !== n) sc.push(i + 1, n, 1); });
  const tt = runs(t.durs), keys = video ? t.keys.reduce((a, k, i) => (k && a.push(i + 1), a), []) : [], late = t.late ? runs(t.late) : [];
  return box('trak',
    full('tkhd', 3, U(made, 4), U(made, 4), U(id, 4), U(0, 4), U(dur, 4), zero(8), U(0, 2), U(0, 2), U(video ? 0 : 0x100, 2), U(0, 2), video ? t.matrix : IDENT, U(video ? (t.w << 16) >>> 0 : 0, 4), U(video ? (t.h << 16) >>> 0 : 0, 4)),
    ...(t.elst ? [box('edts', box('elst', t.elst))] : []),
    box('mdia', full('mdhd', 0, U(made, 4), U(made, 4), U(t.scale, 4), U(total, 4), U(0x55c4, 2), U(0, 2)),
      full('hdlr', 0, U(0, 4), asc(t.kind), zero(12), asc(video ? 'Video\0' : 'Sound\0')),
      box('minf', video ? full('vmhd', 1, zero(8)) : full('smhd', 0, zero(4)), box('dinf', full('dref', 0, U(1, 4), full('url ', 1))),
        box('stbl', full('stsd', 0, U(1, 4), entry), full('stts', 0, U(tt.length / 2, 4), list(tt)), ...(late.length ? [full('ctts', 0, U(late.length / 2, 4), list(late))] : []),
          ...(video ? [full('stss', 0, U(keys.length, 4), list(keys))] : []),
          full('stsc', 0, U(sc.length / 3, 4), list(sc)), full('stsz', 0, U(0, 4), U(t.sizes.length, 4), list(t.sizes)), full('stco', 0, U(chunkOff.length, 4), list(chunkOff))))));
}
/* video: { w, h, cfg, hevc, col, matrix, pasp, tail, samples: [{ data, size, key, t }] } у тому порядку, як віддав кодувальник; t — мікросекунди.
   audio: доріжка з parse() і bytes — самі звукові дані підряд. disk: кадри й звук уже лежать на диску (store), лишилося дописати зміст файлу.
   made — дата зйомки, 0 — не писати */
function write(video, audio, mscale, disk, made = 0) {
  const SC = 90000, at = video.samples.map(s => Math.round(s.t * SC / 1e6)), sorted = at.slice().sort((a, b) => a - b), n = at.length;
  const first = sorted[0]; for (const a of [at, sorted]) for (let i = 0; i < n; i++) if (a[i] === first) a[i] = 0;  // перший кадр видно від самого початку, інакше звук випередить картинку
  let delay = 0; for (let i = 0; i < n; i++) delay = Math.max(delay, sorted[i] - at[i]);  // кодувальник переставив кадри: показуємо їх трохи пізніше, ніж вони лежать у файлі
  const durs = sorted.map((x, i) => Math.max(1, i + 1 < n ? sorted[i + 1] - x : Math.round(video.tail * SC / 1e6))), all = sum(durs), secs = ms => Math.round(all / SC * ms);
  const v = { kind: 'vide', w: video.w, h: video.h, scale: SC, cfg: video.cfg, hevc: video.hevc, col: video.col, matrix: video.matrix, pasp: video.pasp, durs, sizes: video.samples.map(s => s.size || s.data.length), keys: video.samples.map(s => s.key), chunks: [], at: [], long: secs };
  if (delay) { v.late = at.map((x, i) => x - sorted[i] + delay); v.elst = cat([U(0, 4), U(1, 4), U(secs(mscale), 4), U(delay, 4), U(0x10000, 4)]); }
  const a = audio && { kind: 'soun', ch: audio.ch, rate: audio.rate, esds: audio.esds, scale: audio.scale, elst: audio.elst, durs: audio.dur, sizes: audio.size, chunks: [], at: [],
    long: ms => audio.total || Math.round(sum(audio.dur) / audio.scale * ms) };
  // зображення і звук чергуємо шматками по секунді: відео починає грати, не дочекавшись кінця файлу
  const data = []; let pos = 0, vi = 0, ai = 0, vt = 0, au = 0, ab = 0;
  if (disk) { Object.assign(v, disk.video); if (a) Object.assign(a, disk.audio); pos = disk.pos(); }
  else for (let sec = 1; vi < n || (a && ai < a.sizes.length); sec++) {
    const from = vi; while (vi < n && vt < sec * SC) vt += v.durs[vi++];
    if (vi > from) { const b = cat(video.samples.slice(from, vi).map(s => s.data)); for (let i = from; i < vi; i++) video.samples[i].data = null; data.push(b); v.at.push(pos); v.chunks.push(vi - from); pos += b.length; }
    if (a) { const k = ai, p = ab; while (ai < a.sizes.length && au < sec * a.scale) { ab += a.sizes[ai]; au += a.durs[ai++]; } if (ai > k) { data.push(audio.bytes.subarray(p, ab)); a.at.push(pos); a.chunks.push(ai - k); pos += ab - p; } }
  }
  const ftyp = box('ftyp', asc('isom'), U(0x200, 4), asc(video.hevc ? 'isomiso2hvc1mp41' : 'isomiso2avc1mp41'));
  const moov = base => { const off = t => t.at.map(x => x + base);
    return box('moov', full('mvhd', 0, U(made, 4), U(made, 4), U(mscale, 4), U(Math.max(v.long(mscale), a ? a.long(mscale) : 0), 4), U(0x10000, 4), U(0x100, 2), zero(10), IDENT, zero(24), U(a ? 3 : 2, 4)), trakBox(v, 1, mscale, off(v), made), ...(a ? [trakBox(a, 2, mscale, off(a), made)] : [])); };
  const mdat = cat([U(pos + 8, 4), asc('mdat')]), base = disk ? disk.room : ftyp.length + moov(0).length + 8; if (base + pos + 5e6 > 0xffffffff) throw new LiteError('big');
  if (!disk) return new Blob([ftyp, moov(base), mdat, ...data], { type: 'video/mp4' });
  // зміст — у місце, лишене спереду; решту місця позначаємо вільною. Не вмістився — кладемо його в кінець файлу, так теж можна
  const m = moov(base), gap = base - 8 - ftyp.length - m.length;
  if (!gap || gap >= 8) disk.put(cat([ftyp, m, ...(gap ? [box('free', zero(gap - 8))] : []), mdat]), 0);
  else { disk.put(cat([ftyp, box('free', zero(base - 16 - ftyp.length)), mdat]), 0); disk.put(m, base + pos); }
  return null;
}
/* Файл на диску телефона (OPFS, це місце бачить лише сам сайт). Кадри лягають туди шматками від опорного до опорного, слідом — звук за той самий час.
   room — місце спереду на зміст файлу: його складаємо наприкінці, коли відомі розміри всіх кадрів */
async function store(name, room, aud) {
  const h = await (await (await navigator.storage.getDirectory()).getFileHandle(name, { create: true })).createSyncAccessHandle(); await h.truncate(0);
  const d = { room, video: { chunks: [], at: [] }, audio: { chunks: [], at: [] }, kept: 0 }; let pos = 0, ai = 0, ab = 0, at = 0;
  d.pos = () => pos; d.put = (u, p) => { for (let i = 0; i < u.length;) { const n = h.write(i ? u.subarray(i) : u, { at: p + i }); if (!(n > 0)) throw new LiteError('full', 'на диску немає місця'); i += n; } };
  const add = (t, u, n) => { d.put(u, room + pos); t.at.push(pos); t.chunks.push(n); pos += u.length; };
  d.frames = (out, to) => { if (to <= d.kept) return; const part = out.slice(d.kept, to); add(d.video, cat(part.map(s => s.data)), part.length); for (const s of part) s.data = null; d.kept = to; };
  // звук до секунди sec; ready — скільки звукових кадрів уже прочитано підряд
  d.sound = (sec, ready) => { if (!aud) return; const from = ai, p = ab; while (ai < ready && at < sec) { ab += aud.size[ai]; at += aud.dur[ai++] / aud.scale; } if (ai > from) add(d.audio, aud.bytes.subarray(p, ab), ai - from); };
  d.rest = () => { while (aud && ai < aud.n) d.sound(at + 1, aud.n); };
  d.again = () => { d.video.chunks.length = d.video.at.length = d.audio.chunks.length = d.audio.at.length = 0; d.kept = pos = ai = ab = at = 0; };
  d.close = async () => { await h.flush(); await h.close(); };
  return d;
}

/* ---------- сама робота ---------- */
// from, limit — з якої секунди і скільки секунд узяти (проба); 0 — усе відео
const BASE = { side: 1280, fps: 30, rate: 1.8e6, keySec: 2, from: 0, limit: 0, mute: false, how: 'canvas', stuck: 20, codec: 'avc', disk: '', room: 0, date: false };
/* Хороша копія: 5 Мбіт/с для Full HD із 60 кадрами, 3,8 — із 30, менше для меншого кадру (rateOf). Стільки вийшло в копії на справжньому iPhone,
   у якій людина не помітила різниці з оригіналом (31.12.2026) */
const GOOD = { side: 1920, fps: 60, rate: 0, date: true }, rateOf = (w, h, fps) => Math.round(50 * Math.pow(w * h / 2073600, 0.75) * Math.pow(Math.min(fps, 60) / 60, 0.4)) * 1e5;
const APPLE = /Apple/.test((root.navigator || {}).vendor || '');
/* Скільки просити в кодувальника. t — пробна копія на кілька секунд, look — її звірка з оригіналом. Дрібних деталей багато (вода, листя, рух) —
   даємо більше, до 1,6 раза (most — якщо стільки не можна). adj — яку частку віддає Safari за такої швидкості роботи (WebKit, BitrateAdjuster); новіший Safari може віддавати все */
function ask(t, look, apple, most = 1.6) {
  const part = t.blob.size * 8 / t.len / t.rate, adj = Math.min(0.95, Math.max(0.5, 1.5 / (1 + 0.5 * t.len / (t.ms / 1000)))), more = Math.min(1.6, most, Math.max(1, 1.6 - (look.psnr - 33) * 0.15));
  return Math.round(t.rate * more / (apple && part < adj * 1.25 ? Math.max(0.5, Math.min(adj, part)) : 1));
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fit = (w, h, side) => { const k = Math.min(1, side / Math.max(w, h)), e = x => Math.max(2, Math.round(x * k / 2) * 2); return [e(w), e(h)]; };
const level = (w, h, fps) => { const m = Math.ceil(w / 16) * Math.ceil(h / 16), s = m * fps; return m <= 3600 && s <= 108000 ? '1F' : m <= 5120 && s <= 216000 ? '20' : m <= 8192 && s <= 245760 ? '28' : m <= 8704 && s <= 522240 ? '2A' : '33'; };
const levelH = (w, h, fps) => { const m = w * h, s = m * fps; return m <= 2228224 && s <= 66846720 ? 120 : m <= 2228224 && s <= 133693440 ? 123 : 150; };  // те саме для HEVC
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const plain = c => c ? { primaries: c.primaries, transfer: c.transfer, matrix: c.matrix, fullRange: c.fullRange } : null;
const away = { on: false, wait: [] };  // сторінку згорнули чи телефон заблокували: нової роботи не починаємо
const setAway = on => { away.on = on; if (!on) for (const f of away.wait.splice(0)) f(); };
const back = () => away.on ? new Promise(r => away.wait.push(r)) : null;
const decoderFor = vid => ({ codec: codecOf(vid), description: vid.cfg, codedWidth: vid.w, codedHeight: vid.h });

// файл читаємо шматками по 8 МБ: усього в пам’яті не тримаємо. Звук лежить між кадрами, тож забираємо його дорогою
function reader(blob, aud) {
  let buf = null, a = 0, b = 0, ai = 0, put = 0; const lost = [];
  if (aud) aud.bytes = new Uint8Array(sum(aud.size));
  const near = () => { while (aud && ai < aud.n && aud.off[ai] + aud.size[ai] <= b) { const p = aud.off[ai], z = aud.size[ai]; if (p >= a) aud.bytes.set(buf.subarray(p - a, p - a + z), put); else lost.push([p, z, put, ai]); put += z; ai++; } };
  return {
    ready: () => !aud ? 0 : lost.length ? lost[0][3] : ai,
    async at(p, size) { const e = p + size; if (!buf || p < a || e > b) { a = p; b = Math.min(blob.size, Math.max(e, p + 8e6)); buf = await read(blob, a, b); near(); } if (e > b) throw new LiteError('broken', 'файл обірваний'); return buf.subarray(p - a, e - a); },
    async sound() {  // решта звуку: те, що лежить за останнім кадром чи перед першим
      if (!aud) return; for (; ai < aud.n; ai++) { lost.push([aud.off[ai], aud.size[ai], put, ai]); put += aud.size[ai]; }
      for (let i = 0; i < lost.length;) { const p = lost[i][0]; let j = i, e = p; while (j < lost.length && lost[j][0] >= e && lost[j][0] - e < 65536 && lost[j][0] + lost[j][1] - p < 8e6) { e = lost[j][0] + lost[j][1]; j++; }
        if (j === i) { e = p + lost[i][1]; j = i + 1; } if (e > blob.size) throw new LiteError('broken', 'файл обірваний'); const u = await read(blob, p, e); for (; i < j; i++) aud.bytes.set(u.subarray(lost[i][0] - p, lost[i][0] - p + lost[i][1]), lost[i][2]); }
    }
  };
}

// якою буде копія і чи вміє це браузер
async function setup(vid, pl, o) {
  if (!root.VideoDecoder || !root.VideoEncoder) throw new LiteError('codec', 'браузер не вміє WebCodecs');
  const [w, h] = fit(vid.w, vid.h, o.side), dc = decoderFor(vid), hevc = o.codec === 'hevc', fps = Math.min(o.fps, Math.max(1, Math.round(pl.fps))), rate = o.rate || rateOf(w, h, fps) * (hevc ? 0.625 : 1);  // HEVC за тієї самої якості легший
  const ec = { codec: hevc ? `hvc1.1.6.L${levelH(w, h, o.fps)}.B0` : 'avc1.6400' + level(w, h, o.fps), width: w, height: h, bitrate: rate, framerate: fps, latencyMode: 'quality', ...(hevc ? { hevc: { format: 'hevc' } } : { avc: { format: 'avc' } }) };
  if (!(await VideoDecoder.isConfigSupported(dc)).supported) throw new LiteError('codec', 'не читає ' + dc.codec);
  if (!(await VideoEncoder.isConfigSupported(ec)).supported) throw new LiteError('codec', 'не пише ' + ec.codec);
  return { w, h, dc, ec, hevc, fps, rate };
}
async function make(blob, opt, tell) {
  const o = Object.assign({}, BASE, opt), t0 = performance.now();
  const film = await parse(blob), { vid, mscale } = film, aud = o.mute ? null : film.aud, pl = planOf(film, o), K = pl.idx.length, { w, h, dc, ec, hevc, fps, rate } = await setup(vid, pl, o);
  const disk = o.disk ? await store(o.disk, o.room || Math.ceil((8192 + K * 20 + (aud ? aud.n * 12 : 0)) / 4096) * 4096, aud) : null;
  try {
  const src = reader(blob, aud), num = new Map(pl.idx.map((i, k) => [pl.t[i], k]));  // за моментом показу впізнаємо номер кадру
  const canvas = o.how === 'canvas' ? new OffscreenCanvas(w, h) : null, g = canvas && canvas.getContext('2d', { alpha: false }); if (g) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'medium'; }
  // скільки кадрів одночасно в роботі: у 4K один кадр займає 12–25 МБ, тому їх менше
  const maxDec = Math.max(4, Math.min(12, Math.floor(1.6e8 / (vid.w * vid.h * 1.5 * (vid.bits > 8 ? 2 : 1))))) + pl.depth, maxEnc = 8;
  const out = [], stops = [], lag = [0, 0]; let cfg = null, col = null, idle = 0, missed = 0, from = 0, told = -1;

  // один прохід від кадру з номером from (він опорний) до кінця. Обірвалося — кидає помилку, а готові кадри лишаються в out
  const pass = async () => {
    let fed = 0, got = 0, sent = 0, done = 0, next = from, needKey = true, fail = null, wake = null, off = null; const wait = new Map(), queue = [], broke = new Promise((_, no) => { off = no; }); broke.catch(() => {});
    const ring = () => { if (wake) { const f = wake; wake = null; f(); } }, nap = ms => new Promise(r => { const t = setTimeout(ring, ms); wake = () => { clearTimeout(t); r(); }; });
    const stop = e => { if (!fail) { fail = e; off(e); } ring(); };
    const enc = new VideoEncoder({ error: stop, output: (ch, meta) => { try {
      const m = meta && meta.decoderConfig;
      if (m && m.colorSpace) col = plain(m.colorSpace);
      if (m && m.description) { const x = m.description, u = ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength).slice() : new Uint8Array(x.slice(0)); if (!cfg) cfg = u; else if (!same(cfg, u)) throw new LiteError('cfg', 'кодувальник змінив налаштування'); }
      const data = new Uint8Array(ch.byteLength), key = ch.type === 'key'; ch.copyTo(data); out.push({ data, size: data.length, key, t: ch.timestamp });
      if (disk && key && out.length - 1 > disk.kept && ch.timestamp - out[disk.kept].t >= 1e6) { disk.frames(out, out.length - 1); disk.sound(ch.timestamp / 1e6, src.ready()); }  // усе до цього опорного кадру вже не зміниться
      while (queue.length && queue[0] <= ch.timestamp) { queue.shift(); done++; } ring();  // пропущений кодувальником кадр теж рахуємо, бо його вже не буде
    } catch (e) { stop(e); } } });
    // кадри йдуть у кодувальник строго в порядку показу. Потрібного ще немає — чекаємо; не прийшов зовсім — обходимося без нього
    const drain = all => { while (wait.size) {
      if (!wait.has(next)) { if (!all && wait.size <= pl.depth + 1) return; let k = Infinity; for (const x of wait.keys()) if (x < k) k = x; for (let i = next; i < k; i++) { missed++; if (pl.key[i]) needKey = true; } next = k; }
      const f = wait.get(next), key = needKey || pl.key[next]; wait.delete(next); try { enc.encode(f, { keyFrame: key }); } finally { f.close(); } needKey = false; queue.push(pl.t[pl.idx[next]]); sent++; next++;
    } };
    const dec = new VideoDecoder({ error: stop, output: fr => {
      let mine = fr; got++;
      try { const k = num.get(fr.timestamp); if (fail || k === undefined || k < next) return;
        if (g) { g.drawImage(fr, 0, 0, w, h); wait.set(k, new VideoFrame(canvas, { timestamp: fr.timestamp })); } else { wait.set(k, fr); mine = null; }
        drain(false); if (tell && k - told > K / 200) { told = k; tell(k / K); }
      } catch (e) { stop(e); } finally { if (mine) mine.close(); ring(); } } });
    // нічого не рухається довше за stuck секунд — чип завис. Рахуємо свої кроки, а не час: поки телефон заблокований, годинник іде, а ми стоїмо
    let seen = -1, still = 0, was = performance.now(); const dog = setInterval(() => { const now = performance.now(), x = fed + got + sent + done; if (now - was > 3000 || away.on || x !== seen) still = 0; else if (++still > o.stuck) stop(new LiteError('stuck', `завмерло: ${fed}/${got}/${sent}/${done}`)); was = now; seen = x; }, 1000);
    try {
      enc.configure(ec); dec.configure(dc);
      for (let i = syncOf(vid, pl.t, pl.idx[from]); i <= pl.last; i++) {
        if (away.on) await back(); if (fail) throw fail;
        const data = await src.at(vid.off[i], vid.size[i]); if (fail) throw fail;
        dec.decode(new EncodedVideoChunk({ type: vid.key[i] ? 'key' : 'delta', timestamp: pl.t[i], duration: Math.round(vid.dur[i] / vid.scale * 1e6), data })); fed++;
        // не даємо більше, ніж треба. Safari може притримати до 16 кадрів, перш ніж віддати перший: якщо тихо, даємо ще один і запам’ятовуємо цей запас (lag)
        for (;;) { const d = fed - got > maxDec + lag[0], e = sent - done > maxEnc + lag[1], x = got + done; if (fail || (!d && !e)) break; await nap(250); if (away.on) { await back(); continue; } if (x !== got + done) continue; if (d && lag[0] < 20) lag[0]++; else if (e && lag[1] < 20) lag[1]++; else idle++; }
      }
      await Promise.race([dec.flush(), broke]); drain(true); await Promise.race([enc.flush(), broke]); if (fail) throw fail;
      for (let i = next; i < K; i++) missed++;
    } finally { clearInterval(dog); for (const f of wait.values()) f.close(); wait.clear(); for (const c of [dec, enc]) try { if (c.state !== 'closed') c.close(); } catch (e) {} }
  };
  for (let same0 = 0, best = -1; ;) {
    try { await pass(); break; } catch (e) {
      const x = errOf(e); stops.push({ at: Math.round(out.length / K * 100), code: x.code, msg: x.msg, away: away.on }); if (stops.length > 20 || ['broken', 'full', 'QuotaExceededError'].includes(x.code)) throw e;
      if (out.length > best) { best = out.length; same0 = 0; } if (++same0 > 3 || (!out.length && x.code === 'NotSupportedError')) throw e;
      if (x.code === 'cfg') { out.length = 0; cfg = null; if (disk) disk.again(); }  // нові налаштування: доведеться спочатку
      let k = out.length - 1; while (k > 0 && !out[k].key) k--; from = out.length ? num.get(out[k].t) || 0 : 0; out.length = Math.max(0, k); told = -1;
      await sleep(300 * same0); await back();
    }
  }
  if (!out.length || !cfg) throw new LiteError('broken', 'порожньо');
  await src.sound(); if (disk) { disk.frames(out, out.length); disk.rest(); }
  // матриця повороту лишається, а зсув у ній (якщо є) рахували для старого розміру — міняємо на новий
  const m = vid.matrix.slice(), md = new DataView(m.buffer), k = w / vid.w; for (const p of [24, 28]) md.setInt32(p, Math.round(md.getInt32(p) / 65536 * k) * 65536);
  const li = pl.idx[K - 1], frames = out.length, keys = out.filter(s => s.key).length, turned = out.some((s, i) => i && s.t < out[i - 1].t);
  const file = write({ w, h, cfg, hevc, col, matrix: m, pasp: vid.pasp, tail: Math.max(1000, vid.dur[li] / vid.scale * 1e6), samples: out }, aud, mscale, disk, o.date ? film.made : 0), over = pl.t[li] + vid.dur[li] / vid.scale * 1e6;
  return { blob: file, disk: o.disk, w, h, fps, rate, codec: ec.codec, sec: over / 1e6, len: (over - pl.t[pl.idx[0]]) / 1e6, frames, want: K, from: vid.n, keys, missed, idle, lag, stops, turned, col, how: o.how, depth: pl.depth, audio: !!aud, ms: Math.round(performance.now() - t0) };
  } finally { if (disk) await disk.close(); }
}

// що за файл обрали: розміри, кадри, кольори, звук. opt — яка копія потрібна: est — скільки вона приблизно важитиме, 0 — цей браузер її не зробить
async function info(blob, opt) {
  const f = await parse(blob), p = planOf(f, BASE), v = f.vid, a = f.aud, li = p.idx[p.idx.length - 1], sec = (p.t[li] + v.dur[li] / v.scale * 1e6) / 1e6; let est = 0;
  if (opt && root.FileSystemFileHandle && root.FileSystemFileHandle.prototype.createSyncAccessHandle) try { const s = await setup(v, p, Object.assign({}, BASE, opt)); est = Math.round(s.rate / 8 * sec + (a ? sum(a.size) : 0) + v.n * 12); await navigator.storage.getDirectory(); } catch (e) { est = 0; }
  return { est, size: blob.size, w: v.w, h: v.h, codec: codecOf(v), bits: v.bits, hdr: !!v.hdr, trc: v.trc || 0, fps: +p.fps.toFixed(2), sec, depth: p.depth, turn: Math.round(Math.atan2(new DataView(v.matrix.buffer).getInt32(4), new DataView(v.matrix.buffer).getInt32(0)) * 180 / Math.PI), sound: a ? `${a.ch}×${a.rate}` : '', rate: Math.round(sum(v.size) * 8 / Math.max(0.1, sec)) };
}

/* Наскільки копія схожа на оригінал: у трьох місцях беремо той самий кадр з обох файлів, зменшуємо й порівнюємо.
   Повертає { diff, light }: середня різниця й різниця яскравості, у відсотках від повної шкали. fine: ще й psnr — наскільки збереглися дрібні деталі:
   беремо середину кадру точка в точку, без зменшення. Понад 40 — різниці не видно, 35 — дуже близько */
async function snap(blob, vid, t, i, cut) {
  const S = cut ? cut.s : 48, c = new OffscreenCanvas(S, S), g = c.getContext('2d', { willReadFrequently: true }), dc = decoderFor(vid); let bad = null, px = null;
  const dec = new VideoDecoder({ error: e => { bad = e; }, output: f => { try { if (f.timestamp === t[i]) { if (cut) g.drawImage(f, (S - cut.w) / 2, (S - cut.h) / 2, cut.w, cut.h); else g.drawImage(f, 0, 0, S, S); px = g.getImageData(0, 0, S, S).data; } } catch (e) { bad = e; } finally { f.close(); } } });
  try {
    dec.configure(dc); let e = i; for (let j = i + 1; j < Math.min(vid.n, i + 33); j++) if (t[j] < t[i]) e = j;
    for (let j = syncOf(vid, t, i), k = 0; j <= e && !bad; j++, k++) { dec.decode(new EncodedVideoChunk({ type: vid.key[j] ? 'key' : 'delta', timestamp: t[j], data: await read(blob, vid.off[j], vid.off[j] + vid.size[j]) })); while (!bad && dec.decodeQueueSize > 6) await sleep(5); }
    await Promise.race([dec.flush(), sleep(8000)]); if (!px) throw bad || new LiteError('stuck', 'кадр не прийшов'); return px;
  } finally { try { if (dec.state !== 'closed') dec.close(); } catch (e) {} }
}
async function compare(orig, copy, opt) {
  const o = Object.assign({}, BASE, opt), A = await parse(orig), B = await parse(copy), pa = planOf(A, o), pb = planOf(B, Object.assign({}, o, { fps: 1000, from: 0, limit: 0 })), K = pb.idx.length, cut = { w: B.vid.w, h: B.vid.h, s: Math.min(512, B.vid.w, B.vid.h) & ~1 }; let diff = 0, light = 0, n = 0, err = 0, m = 0;
  if (Math.abs(K - pa.idx.length) > Math.max(2, pa.idx.length * 0.05)) return { diff: 100, light: 0, frames: [pa.idx.length, K] };
  for (const q of [0.1, 0.5, 0.9]) {
    const kb = Math.min(K - 1, Math.floor(K * q)), tb = pb.t[pb.idx[kb]]; let ka = 0; while (ka + 1 < pa.idx.length && Math.abs(pa.t[pa.idx[ka + 1]] - tb) <= Math.abs(pa.t[pa.idx[ka]] - tb)) ka++;
    const a = await snap(orig, A.vid, pa.t, pa.idx[ka]), b = await snap(copy, B.vid, pb.t, pb.idx[kb]);
    for (let i = 0; i < a.length; i++) if (i % 4 !== 3) { const x = b[i] - a[i]; diff += Math.abs(x); light += x; n++; }
    if (o.fine) { const c = await snap(orig, A.vid, pa.t, pa.idx[ka], cut), d = await snap(copy, B.vid, pb.t, pb.idx[kb], cut); for (let i = 0; i < c.length; i += 4) { const x = (d[i] - c[i]) * 0.2126 + (d[i + 1] - c[i + 1]) * 0.7152 + (d[i + 2] - c[i + 2]) * 0.0722; err += x * x; m++; } }
  }
  return { diff: +(diff / n / 2.55).toFixed(2), light: +(light / n / 2.55).toFixed(2), ...(m ? { psnr: +(10 * Math.log10(65025 / Math.max(err / m, 0.0065))).toFixed(1) } : {}) };
}

/* Копія без необов’язкових частин заголовка: colr — запис про кольори (програвач прочитає їх із самого відео), edts — зсув звуку (кілька сотих секунди),
   pasp — пропорції точки, якщо точка квадратна. Частину не вирізаємо, а перейменовуємо на free: розміри не міняються, тож кадри лишаються на місцях */
async function strip(blob, names) {
  const top = await topBoxes(blob), mv = top.find(x => x.type === 'moov'), u = await read(blob, 0, mv.p + mv.size), d = new DataView(u.buffer), hide = k => d.setUint32(k.a - 4, 0x66726565);
  for (const tr of [...kids(d, mv.p + mv.hd, u.length)].filter(k => k.type === 'trak')) {
    const sound = str(d, path(d, tr, 'mdia', 'hdlr').a + 8) === 'soun', sd = path(d, tr, 'mdia', 'minf', 'stbl', 'stsd');
    if (sound) { const e = kid(d, tr, 'edts'); if (e && names.includes('edts')) hide(e); }
    else for (const k of [...kids(d, sd.a + 94, sd.b)]) if (names.includes(k.type) && (k.type === 'colr' || (k.type === 'pasp' && d.getUint32(k.a) === d.getUint32(k.a + 4)))) hide(k);
  }
  return new Blob([u, blob.slice(u.length)], { type: 'video/mp4' });
}

/* ---------- окремий потік ---------- */
const JOBS = { make, info, compare };
if (typeof root.document === 'undefined') {
  root.onmessage = async ev => {
    const { id, job, args, hidden } = ev.data; if (hidden !== undefined) return setAway(hidden);
    try { root.postMessage({ id, done: await JOBS[job](...args, p => root.postMessage({ id, p })) }); } catch (e) { root.postMessage({ id, bad: errOf(e) }); }
  };
} else {
  const here = document.currentScript && document.currentScript.src;
  // телефон, який заблокували або згорнули, забирає в сторінки відеочип: робота чекає. Схована вкладка на комп’ютері працює далі
  const PHONE = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (/Mac/.test(navigator.platform || '') && navigator.maxTouchPoints > 1);
  // чи відкриває цей файл програвач. Не відповів за вісім секунд — вважаємо, що ні
  const load = blob => new Promise(done => {
    const v = document.createElement('video'), u = URL.createObjectURL(blob), end = ok => { clearTimeout(t); v.onloadedmetadata = v.onerror = null; v.removeAttribute('src'); try { v.load(); } catch (e) {} v.remove(); URL.revokeObjectURL(u); done(ok); }, t = setTimeout(() => end(false), 8000);
    v.muted = v.defaultMuted = v.playsInline = true; v.preload = 'metadata'; v.style.cssText = 'position:fixed;left:0;bottom:0;width:48px;height:48px;opacity:.01;pointer-events:none;z-index:-1';
    v.onloadedmetadata = () => end(v.videoWidth > 0 && v.duration > 0); v.onerror = () => end(false); document.body.append(v); v.src = u;
  });
  // файл, який потік поклав на диск телефона
  const fileOf = async name => { const f = await (await (await navigator.storage.getDirectory()).getFileHandle(name)).getFile(); return f.type === 'video/mp4' ? f : f.slice(0, f.size, 'video/mp4'); };
  // спосіб: у Safari швидше, коли кадр зменшує сам кодувальник (на iPhone втричі), у решти — через полотно. HDR — лише через полотно: воно перераховує кольори
  const ways = f => f.hdr || f.bits > 8 ? ['canvas'] : APPLE ? ['direct', 'canvas'] : ['canvas', 'direct'];
  const CAN = !!(root.VideoEncoder && root.VideoDecoder && root.OffscreenCanvas);
  root.LiteVideo = { LiteError, GOOD, fileOf, open() {
    const w = new Worker(here), jobs = new Map(); let n = 0; const seen = () => w.postMessage({ hidden: PHONE && document.hidden });
    const over = e => { for (const j of jobs.values()) j.no(e); jobs.clear(); };
    w.onmessage = ev => { const { id, p, done, bad } = ev.data, j = jobs.get(id); if (!j) return; if (p !== undefined) return j.tell && j.tell(p); jobs.delete(id); if (bad) j.no(new LiteError(bad.code, bad.msg)); else j.ok(done); };
    w.onerror = e => { e.preventDefault(); over(new LiteError('broken', 'потік зупинився: ' + (e.message || ''))); };
    document.addEventListener('visibilitychange', seen); seen();
    const ask = (job, args, tell) => new Promise((ok, no) => { jobs.set(++n, { ok, no, tell }); w.postMessage({ id: n, job, args }); });
    return { info: (f, o) => ask('info', [f, o || null]), make: (f, { onProgress, ...o } = {}) => ask('make', [f, o], onProgress).then(async r => { if (r.disk) r.blob = await fileOf(r.disk); return r; }), compare: (a, b, o) => ask('compare', [a, b, o || {}]),
      close() { document.removeEventListener('visibilitychange', seen); w.terminate(); over(new LiteError('stop')); } };
  },
  // Схована сторінка відео не відкриває. На телефоні чекаємо, поки людина повернеться; на комп’ютері віримо звірці кадрів (compare)
  async opens(blob) {
    for (;;) {
      if (document.hidden && !PHONE) return true;
      while (document.hidden) await new Promise(r => document.addEventListener('visibilitychange', r, { once: true }));
      let left = false; const mark = () => { left = true; }; document.addEventListener('visibilitychange', mark);
      const yes = await load(blob); document.removeEventListener('visibilitychange', mark); if (yes || !left) return yes;
    }
  },
  /* Програвач iPhone буває вибагливий (30.12.2026 одну копію він не відкрив). Тоді ту саму копію пробуємо ще: складену наново в пам’яті сторінки
     і без необов’язкових частин заголовка. Повертає копію, яка відкривається, або null */
  async playable(blob) {
    const opens = root.LiteVideo.opens; if (await opens(blob)) return blob;
    const own = new Blob([await blob.arrayBuffer()], { type: 'video/mp4' }); if (await opens(own)) return own;
    for (const names of [['colr'], ['edts'], ['pasp'], ['colr', 'edts', 'pasp']]) { const b = await strip(own, names); if (await opens(b)) return b; }
    return null;
  },
  /* Копія для архіву. Віддаємо її лише тоді, коли певні: кадри такі самі, як в оригіналі, і програвач її відкриває. Інакше null — гратиме оригінал.
     Відео, яке й так стиснене, не чіпаємо: копія вийшла б майже така сама завбільшки */
  async copy(file, { onProgress, signal } = {}) {
    if (!CAN || (signal && signal.aborted)) return null;
    let lv = null; const stop = () => { if (lv) lv.close(); };
    try {
      lv = root.LiteVideo.open(); if (signal) signal.addEventListener('abort', stop);
      const f = await lv.info(file); if (f.sec * (BASE.rate / 8 + 16e3) > file.size * 0.6) return null;
      for (const how of ways(f)) try {
        const r = await lv.make(file, { how, onProgress }), look = await lv.compare(file, r.blob), good = look.diff < 6 && r.blob.size < file.size * 0.8 && await root.LiteVideo.playable(r.blob);
        if (good) return { blob: good, w: r.w, h: r.h, sec: r.sec, how, diff: look.diff };
      } catch (e) { if (signal && signal.aborted) return null; }
      return null;
    } catch (e) { return null; }
    finally { if (signal) signal.removeEventListener('abort', stop); stop(); }
  },
  // чи варто робити хорошу копію цього відео і скільки вона приблизно важитиме
  async plan(file) {
    if (!CAN) return null;
    const lv = root.LiteVideo.open();
    try { const f = await Promise.race([lv.info(file, GOOD), sleep(15000)]); return f && f.est && f.est < file.size * 0.7 ? { size: f.est, sec: f.sec } : null; } catch (e) { return null; } finally { lv.close(); }
  },
  /* Хороша копія — одразу у файл disk на диску телефона. Спершу три секунди із середини: з них видно, чи впорається цей спосіб і скільки просити
     в кодувальника (ask). Готову звіряємо з оригіналом і перевіряємо, що програвач її відкриває. Не вийшло — null, тоді надсилаємо оригінал */
  async good(file, { disk, top, onProgress, signal } = {}) {
    if (!CAN || (signal && signal.aborted)) return null;
    const lv = root.LiteVideo.open(), stop = () => lv.close(); if (signal) signal.addEventListener('abort', stop);
    try {
      const f = await lv.info(file, GOOD); if (!f.est) return null;
      for (const how of ways(f)) try {
        const part = { ...GOOD, how, from: Math.max(0, f.sec / 2 - 1.5), limit: 3 }, t = await lv.make(file, { ...part, mute: true }), look = await lv.compare(file, t.blob, { ...part, fine: true });
        if (look.diff >= 6) continue;
        const r = await lv.make(file, { ...GOOD, how, disk, rate: ask(t, look, APPLE, top ? Math.max(0.5, top * 0.95 / f.est) : 1.6), onProgress });
        if (r.blob.size < file.size * 0.8 && (await lv.compare(file, r.blob, GOOD)).diff < 6 && await root.LiteVideo.opens(r.blob)) return { blob: r.blob, w: r.w, h: r.h, sec: r.sec, how, rate: r.rate };
      } catch (e) { if (signal && signal.aborted) return null; }
      return null;
    } catch (e) { return null; }
    finally { if (signal) signal.removeEventListener('abort', stop); stop(); }
  } };
  root.LiteVideo._test = { ask };
}
})(typeof self !== 'undefined' ? self : this);
