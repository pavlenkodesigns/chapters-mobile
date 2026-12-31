/* Rozdily: чиста копія PDF для посилання (2.23.0).
   У файлі PDF, крім сторінок, буває багато зайвого для чужих очей: хто й у якій програмі його зробив, дати, приховані примітки з іменами,
   вкладені файли, підпис із даними людини, місце зйомки всередині фотографій і навіть попередні версії документа.
   Тому за посиланням читач отримує не сам файл, а нову копію: беремо лише те, з чого складаються видимі сторінки, і пишемо чистий файл.
   Самих сторінок не чіпаємо: текст, картинки й шрифти лишаються ті самі. Оригінал автора не змінюється ніколи.
   PdfClean.make(blob) → { blob, pages, how }: how — 'clean' (чиста копія), 'again' (спершу файл переписала PDF.js: захищені від змін і пошкоджені
   файли), 'shots' (сторінки знімками: у файлі є вимкнені шари, яких на сторінці не видно, або інакше не вийшло). Копію щоразу звіряємо
   з оригіналом (pdf-doc.js): сторінок стільки ж і вигляд той самий. Файл із паролем не чистимо: помилка з code 'password'. */
window.PdfClean = (() => {
  'use strict';
  const bad = (m, code = 'bad') => Object.assign(new Error('pdf-clean: ' + m), { code }), nap = ms => new Promise(r => setTimeout(r, ms));
  const lat = (b, a, z) => { let s = ''; for (let i = a; i < z; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, Math.min(z, i + 8192))); return s; };
  const bytes = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };

  /* ---------- з чого складається PDF: назва (/Name), посилання на інший об’єкт (12 0 R), рядок (лишаємо, як записано), словник (Map) і потік: словник і байти ---------- */
  class Name { constructor(s) { this.s = s; } }
  class Ref { constructor(n) { this.n = n; } }
  class Str { constructor(raw) { this.raw = raw; } }
  class Stream { constructor(d, data) { this.d = d; this.data = data; } }
  class Op { constructor(s) { this.s = s; } }
  const END = { end: 1 }, SHUT = { shut: 1 }, SHUT2 = { shut: 2 }, N = s => new Name(s);
  const WS = new Uint8Array(256), CUT = new Uint8Array(256); for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = CUT[c] = 1; for (const c of '()<>[]{}/%') CUT[c.charCodeAt(0)] = 1;
  const hex = c => c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1, digit = c => c >= 48 && c <= 57;

  class Reader {
    constructor(b, p) { this.b = b; this.p = p || 0; }
    ws() { const b = this.b, n = b.length; for (;;) { while (this.p < n && WS[b[this.p]]) this.p++; if (this.p < n && b[this.p] === 37) { while (this.p < n && b[this.p] !== 10 && b[this.p] !== 13) this.p++; } else return; } }
    word() { const b = this.b, n = b.length, s = this.p; while (this.p < n && !CUT[b[this.p]]) this.p++; return lat(b, s, this.p); }
    name() { const b = this.b, n = b.length; let s = ''; while (this.p < n && !CUT[b[this.p]]) { const c = b[this.p++]; if (c === 35) { const h = hex(b[this.p]), l = hex(b[this.p + 1]); if (h >= 0 && l >= 0) { s += String.fromCharCode(h * 16 + l); this.p += 2; continue; } } s += String.fromCharCode(c); } return s; }
    text() { const b = this.b, n = b.length, s = this.p; let deep = 0; for (; this.p < n; this.p++) { const c = b[this.p]; if (c === 92) this.p++; else if (c === 40) deep++; else if (c === 41 && !--deep) { this.p++; break; } } return new Str(b.subarray(s, Math.min(this.p, n))); }
    int() { const b = this.b, s = this.p; let v = 0; while (digit(b[this.p])) v = v * 10 + b[this.p++] - 48; return this.p > s ? v : -1; }
    num() {
      const b = this.b, s = this.p; if (digit(b[s])) {  // може бути посиланням: «12 0 R»
        const v = this.int(), p = this.p, c = b[p]; if (WS[c]) { this.ws(); if (digit(b[this.p]) && this.int() >= 0 && WS[b[this.p]]) { this.ws(); if (b[this.p] === 82 && (this.p + 1 >= b.length || CUT[b[this.p + 1]])) { this.p++; return new Ref(v); } } this.p = p; return v; }
        if (c !== 46 && (CUT[c] || p >= b.length)) return v; this.p = s;
      }
      const w = this.word(), m = /^[+-]*(\d*\.?\d*)/.exec(w), v = parseFloat(m[1]); return isFinite(v) ? (w[0] === '-' ? -v : v) : 0;
    }
    obj() {
      this.ws(); const b = this.b, c = b[this.p]; if (this.p >= b.length) return END;
      if (c === 47) { this.p++; return N(this.name()); } if (c === 40) return this.text();
      if (c === 60) { if (b[this.p + 1] === 60) { this.p += 2; return this.dict(); } const s = this.p; while (this.p < b.length && b[this.p] !== 62) this.p++; this.p++; return new Str(b.subarray(s, this.p)); }
      if (c === 91) { this.p++; const a = []; for (;;) { const v = this.obj(); if (v === END || v === SHUT) return a; if (v === SHUT2) continue; if (v instanceof Op) { if (/^(endobj|obj|stream|endstream)$/.test(v.s)) { this.p -= v.s.length; return a; } continue; } a.push(v); } }
      if (c === 93) { this.p++; return SHUT; } if (c === 62) { if (b[this.p + 1] === 62) { this.p += 2; return SHUT2; } this.p++; return this.obj(); }
      if (digit(c) || c === 45 || c === 43 || c === 46) return this.num(); if (CUT[c]) { this.p++; return this.obj(); }
      const w = this.word(); return w === 'true' ? true : w === 'false' ? false : w === 'null' ? null : new Op(w);
    }
    dict() {
      const m = new Map(); for (;;) {
        const k = this.obj(); if (k === SHUT2 || k === END) return m; if (k instanceof Op && /^(endobj|stream)$/.test(k.s)) { this.p -= k.s.length; return m; } if (!(k instanceof Name)) continue;
        const v = this.obj(); if (v === SHUT2 || v === END) return m; if (v instanceof Op) { if (/^(endobj|stream)$/.test(v.s)) { this.p -= v.s.length; return m; } continue; } if (v !== SHUT) m.set(k.s, v);
      }
    }
  }

  /* ---------- розпакувати (deflate, RFC 1951): потрібно лише для службових таблиць файлу. Терпимо до обірваного хвоста й сміття в кінці ---------- */
  const LEN = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DST = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  function table(l) {  // довжини кодів → таблиця: наступні біти → (довжина << 16 | знак)
    let max = 0; for (const x of l) if (x > max) max = x; const t = new Int32Array(1 << max), size = 1 << max;
    for (let n = 1, code = 0, step = 2; n <= max; n++, code <<= 1, step <<= 1) for (let v = 0; v < l.length; v++) if (l[v] === n) { let r = 0, c = code; for (let i = 0; i < n; i++) { r = r << 1 | c & 1; c >>= 1; } for (let i = r; i < size; i += step) t[i] = n << 16 | v; code++; }
    return [t, max];
  }
  let FIX = null;
  function inflate(src) {
    let p = (src[0] & 15) === 8 && ((src[0] << 8) + src[1]) % 31 === 0 ? 2 : 0, buf = 0, have = 0, out = new Uint8Array(Math.max(4096, src.length * 4)), o = 0;
    const bits = n => { while (have < n) { if (p >= src.length) throw END; buf |= src[p++] << have; have += 8; } const v = buf & ((1 << n) - 1); buf >>>= n; have -= n; return v; };
    const code = ([t, max]) => { while (have < max && p < src.length) { buf |= src[p++] << have; have += 8; } const c = t[buf & ((1 << max) - 1)], n = c >> 16; if (n < 1 || have < n) throw END; buf >>>= n; have -= n; return c & 65535; };
    const room = n => { if (o + n <= out.length) return; if (o + n > 3e8) throw bad('завеликий'); const x = new Uint8Array(Math.max(out.length * 2, o + n)); x.set(out.subarray(0, o)); out = x; };
    try {
      for (let last = 0; !last;) {
        last = bits(1); const type = bits(2);
        if (type === 0) { have = buf = 0; const n = src[p] | src[p + 1] << 8; p += 4; if (p > src.length) throw END; const x = src.subarray(p, p + n); room(x.length); out.set(x, o); o += x.length; p += n; if (x.length < n) throw END; continue; }
        if (type === 3) throw END; let lt, dt;
        if (type === 1) { if (!FIX) { const l = new Uint8Array(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280); FIX = [table(l), table(new Uint8Array(30).fill(5))]; } [lt, dt] = FIX; }
        else {
          const nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = new Uint8Array(19); for (let i = 0; i < nc; i++) cl[ORDER[i]] = bits(3); const ct = table(cl), l = new Uint8Array(nl + nd);
          for (let i = 0, was = 0; i < nl + nd;) { const c = code(ct); if (c < 16) { l[i++] = was = c; continue; } let n; if (c === 16) n = 3 + bits(2); else { n = c === 17 ? 3 + bits(3) : 11 + bits(7); was = 0; } while (n-- && i < nl + nd) l[i++] = was; }
          lt = table(l.subarray(0, nl)); dt = table(l.subarray(nl));
        }
        for (;;) {
          const c = code(lt); if (c < 256) { if (o >= out.length) room(1); out[o++] = c; continue; } if (c === 256) break; if (c > 285) throw END;
          const n = LEN[c - 257] + bits(LX[c - 257]), d = code(dt), x = DST[d] + bits(d < 4 ? 0 : (d >> 1) - 1); room(n); for (let i = 0; i < n; i++, o++) out[o] = out[o - x];
        }
      }
    } catch (e) { if (e !== END) throw e; }  // обірвано: беремо, що встигли
    return out.subarray(0, o);
  }
  // рядки таблиці бувають записані різницею з попереднім рядком (предиктор PNG або TIFF)
  function unpredict(b, get) {
    const kind = get('Predictor', 1); if (kind < 2) return b; const n = get('Colors', 1), bit = get('BitsPerComponent', 8), bpp = Math.max(1, n * bit >> 3), row = get('Columns', 1) * n * bit + 7 >> 3;
    if (kind === 2) { if (bit !== 8) throw bad('предиктор'); const r = b.slice(); for (let i = 0; i < r.length; i++) if (i % row >= bpp) r[i] += r[i - bpp]; return r; }
    const rows = Math.ceil(b.length / (row + 1)), r = new Uint8Array(rows * row);
    for (let y = 0; y < rows; y++) {
      const f = b[y * (row + 1)], s = y * (row + 1) + 1, d = y * row; for (let i = 0; i < row && s + i < b.length; i++) {
        const a = i >= bpp ? r[d + i - bpp] : 0, u = y ? r[d + i - row] : 0, c = y && i >= bpp ? r[d + i - row - bpp] : 0; let v = b[s + i];
        if (f === 1) v += a; else if (f === 2) v += u; else if (f === 3) v += a + u >> 1; else if (f === 4) { const q = a + u - c, x = Math.abs(q - a), y2 = Math.abs(q - u), z = Math.abs(q - c); v += x <= y2 && x <= z ? a : y2 <= z ? u : c; } r[d + i] = v;
      }
    }
    return r;
  }

  /* ---------- прочитати файл: де який об’єкт лежить. Спершу за змістом файлу, а коли він зіпсований — переглядаємо весь файл ---------- */
  const find = (b, s, a, z) => { const c0 = s.charCodeAt(0); out: for (let i = Math.max(0, a); i <= z - s.length; i++) { if (b[i] !== c0) continue; for (let k = 1; k < s.length; k++) if (b[i + k] !== s.charCodeAt(k)) continue out; return i; } return -1; };
  const isMap = v => v instanceof Map, nm = v => v instanceof Name ? v.s : '';
  function read(all) {
    const h = find(all, '%PDF-', 0, Math.min(all.length, 1024)), b = h > 0 ? all.subarray(h) : all, xref = new Map(), have = new Map(), packs = new Map(); let top = null;
    const get = n => { if (have.has(n)) return have.get(n); have.set(n, null); const e = xref.get(n); let v = null; if (e) v = e.s ? pack(e.s).get(n) : at(e.o, n); if (v === undefined || v instanceof Op) v = null; have.set(n, v); return v; };
    const val = v => { for (let i = 0; v instanceof Ref && i < 20; i++) v = get(v.n); return v instanceof Ref ? null : v; };
    function at(o, n) {
      const r = new Reader(b, o), a = r.obj(), g = r.obj(), w = r.obj(); if ((n !== undefined && a !== n) || typeof g !== 'number' || !(w instanceof Op) || w.s !== 'obj') throw bad('зміст');
      const v = r.obj(); if (!isMap(v)) return v === SHUT || v === SHUT2 || v === END ? null : v;
      r.ws(); if (find(b, 'stream', r.p, r.p + 6) !== r.p) return v; let p = r.p + 6; while (p < b.length && b[p] !== 10 && b[p] !== 13 && WS[b[p]]) p++; if (b[p] === 13) p++; if (b[p] === 10) p++;
      let len = v.get('Length'); if (len instanceof Ref) { try { len = val(len); } catch (_) { len = null; } } let z = -1;
      if (typeof len === 'number' && len >= 0 && p + len <= b.length) { let q = p + len; while (q < b.length && WS[b[q]] && q < p + len + 4) q++; if (find(b, 'endstream', q, q + 9) === q) z = p + len; }
      if (z < 0) { z = find(b, 'endstream', p, b.length); if (z < 0) { z = find(b, 'endobj', p, b.length); if (z < 0) z = b.length; } if (b[z - 1] === 10) z--; if (b[z - 1] === 13) z--; if (z < p) z = p; }
      return new Stream(v, b.subarray(p, z));
    }
    function unpack(s) {
      let f = val(s.d.get('Filter')), q = val(s.d.get('DecodeParms')); if (Array.isArray(f)) { if (f.length > 1) throw bad('фільтр'); f = val(f[0]); if (Array.isArray(q)) q = val(q[0]); }
      if (!f) return s.data; if (!/^(FlateDecode|Fl)$/.test(nm(f))) throw bad('фільтр'); return unpredict(inflate(s.data), (k, d) => { const v = isMap(q) ? val(q.get(k)) : d; return typeof v === 'number' ? v : d; });
    }
    // об’єкти, складені в один стиснутий потік
    function pack(n) {
      let m = packs.get(n); if (m) return m; m = new Map(); packs.set(n, m); const s = get(n); if (!(s instanceof Stream)) return m; const u = unpack(s), first = val(s.d.get('First')), cnt = val(s.d.get('N')), r = new Reader(u), l = [];
      for (let i = 0; i < cnt; i++) { const a = r.obj(), o = r.obj(); if (typeof a !== 'number' || typeof o !== 'number') break; l.push([a, o]); }
      for (const [a, o] of l) { r.p = first + o; const v = r.obj(); if (!m.has(a)) m.set(a, v === SHUT || v === SHUT2 || v === END || v instanceof Op ? null : v); } return m;
    }
    function section(p, seen) {
      for (const list = [p]; list.length;) {
        p = list.shift(); if (typeof p !== 'number' || seen.has(p) || p < 0 || p >= b.length) continue; seen.add(p); const r = new Reader(b, p); r.ws(); let d;
        if (find(b, 'xref', r.p, r.p + 4) === r.p) {
          r.p += 4; for (;;) {
            r.ws(); if (!digit(b[r.p])) break; let first = r.int(); r.ws(); const cnt = r.int(); if (cnt < 0) throw bad('зміст');
            for (let i = 0; i < cnt; i++) { r.ws(); const o = r.int(); r.ws(); const g = r.int(); r.ws(); const w = r.word(); if (o < 0 || g < 0 || !/^[nf]$/.test(w)) throw bad('зміст'); if (!i && w === 'f' && first === 1) first = 0; if (w === 'n' && !xref.has(first + i)) xref.set(first + i, { o }); else if (w === 'f' && !xref.has(first + i)) xref.set(first + i, null); }
          }
          const w = r.word(); if (w !== 'trailer') throw bad('зміст'); d = r.obj(); if (!isMap(d)) throw bad('зміст'); if (typeof d.get('XRefStm') === 'number') list.push(d.get('XRefStm'));
        } else {
          const s = at(r.p); if (!(s instanceof Stream)) throw bad('зміст'); d = s.d; const u = unpack(s), w = d.get('W'); if (!Array.isArray(w)) throw bad('зміст'); const idx = d.get('Index') || [0, d.get('Size')]; let q = 0; const f = n => { let v = 0; while (n--) v = v * 256 + u[q++]; return v; };
          for (let i = 0; i + 1 < idx.length; i += 2) for (let k = 0; k < idx[i + 1] && q < u.length; k++) { const t = w[0] ? f(w[0]) : 1, x = f(w[1]), y = f(w[2]), n = idx[i] + k; if (xref.has(n)) continue; xref.set(n, t === 1 ? { o: x } : t === 2 ? { s: x, i: y } : null); }
        }
        if (!top) top = new Map(d); else for (const k of ['Root', 'Encrypt']) if (!top.has(k) && d.has(k)) top.set(k, d.get(k));
        const prev = d.get('Prev'); list.push(prev instanceof Ref ? prev.n : prev);
      }
    }
    // зміст зіпсовано: шукаємо в усьому файлі «12 0 obj»; пізніший запис головніший
    function scan() {
      xref.clear(); have.clear(); packs.clear(); top = null; const tops = [], streams = [];
      for (let i = find(b, 'obj', 0, b.length); i >= 0; i = find(b, 'obj', i + 3, b.length)) {
        let p = i - 1; if (!WS[b[p]] && !digit(b[p])) continue; while (WS[b[p]]) p--; if (!digit(b[p])) continue; while (digit(b[p])) p--; if (!WS[b[p]]) continue; while (WS[b[p]]) p--; if (!digit(b[p])) continue; while (digit(b[p])) p--; p++;
        const r = new Reader(b, p), n = r.int(); if (n < 1e7) xref.set(n, { o: p });
      }
      for (let i = find(b, 'trailer', 0, b.length); i >= 0; i = find(b, 'trailer', i + 7, b.length)) { const d = new Reader(b, i + 7).obj(); if (isMap(d)) tops.push(d); }
      for (const n of [...xref.keys()]) { let v = null; try { v = get(n); } catch (_) { xref.delete(n); continue; } if (v instanceof Stream) { const t = nm(v.d.get('Type')); if (t === 'XRef') tops.push(v.d); else if (t === 'ObjStm') streams.push(n); } }
      for (const n of streams) { try { for (const k of pack(n).keys()) { const e = xref.get(k); if (!e || e.s) { xref.set(k, { s: n }); have.delete(k); } } } catch (_) {} }
      for (const d of tops.reverse()) { const r = val(d.get('Root')); if (isMap(r) && isMap(val(r.get('Pages')))) { top = new Map(d); break; } }
      for (const d of tops) if (d.has('Encrypt')) { top = top || new Map(); top.set('Encrypt', d.get('Encrypt')); }
      if (!top || !top.get('Root')) for (const n of xref.keys()) { const v = get(n); if (isMap(v) && nm(v.get('Type')) === 'Catalog' && isMap(val(v.get('Pages')))) { top = top || new Map(); top.set('Root', new Ref(n)); } }
      if (!top || !top.get('Root')) throw bad('немає сторінок');
    }
    const good = () => { const r = top && val(top.get('Root')); return isMap(r) && isMap(val(r.get('Pages'))); };
    let where = -1; for (let i = b.length - 9; i >= 0 && i > b.length - 4096; i--) if (find(b, 'startxref', i, i + 9) === i) { const r = new Reader(b, i + 9); r.ws(); where = r.int(); break; }
    const doc = { get, val, unpack, scanned: false, scan() { doc.scanned = true; scan(); }, get root() { return val(top.get('Root')); }, get locked() { return !!(top && top.get('Encrypt')); }, get top() { return top; } };
    try { if (where < 0) throw bad('зміст'); section(where, new Set()); if (!doc.locked && !good()) throw bad('зміст'); } catch (_) { doc.scan(); }
    return doc;
  }

  /* ---------- картинки всередині файлу: прибираємо з них місце зйомки, апарат, автора. Саму картинку не чіпаємо ---------- */
  function jpeg(u) {
    let p = 0, end = u.length; while (p + 1 < end && !(u[p] === 255 && u[p + 1] === 216)) p++; if (p + 1 >= end) return u; const cut = []; p += 2;
    while (p + 4 <= u.length) {
      if (u[p] !== 255) { p++; continue; } const m = u[p + 1]; if (m === 255) { p++; continue; } if (m < 2 || (m >= 208 && m <= 216)) { p += 2; continue; }
      if (m === 217) { end = p + 2; break; }  // кінець картинки. Далі телефони іноді дописують ще щось своє
      const z = Math.min(u.length, p + 2 + (u[p + 2] << 8 | u[p + 3])), is = t => lat(u, p + 4, p + 4 + t.length) === t;
      if (m === 254 || (m >= 224 && m <= 239 && !(m === 238 || (m === 224 && is('JFIF\0')) || (m === 226 && is('ICC_PROFILE\0'))))) cut.push([p, z]); p = z;
    }
    if (!cut.length && end === u.length) return u; let n = 0, q = 0; const r = new Uint8Array(end - cut.reduce((k, [x, y]) => k + y - x, 0)); for (const [x, y] of [...cut, [end, end]]) { r.set(u.subarray(q, x), n); n += x - q; q = y; } return r;
  }
  function jpx(u) {  // JPEG 2000: коробки xml і uuid
    const n4 = p => u[p] * 16777216 + (u[p + 1] << 16 | u[p + 2] << 8 | u[p + 3]); if (n4(4) !== 0x6A502020) return u; const keep = []; let n = 0;
    for (let p = 0; p + 8 <= u.length;) { let l = n4(p); const t = lat(u, p + 4, p + 8); if (l === 1) l = n4(p + 8) * 4294967296 + n4(p + 12); if (l === 0 || p + l > u.length) l = u.length - p; if (l < 8) return u; if (!/^(xml |uuid|uinf)$/.test(t)) { keep.push([p, p + l]); n += l; } p += l; }
    if (n === u.length) return u; const r = new Uint8Array(n); n = 0; for (const [a, z] of keep) { r.set(u.subarray(a, z), n); n += z - a; } return r;
  }

  /* ---------- скласти нове: беремо лише те, до чого можна дійти від видимих сторінок ---------- */
  // усе, що за правилами PDF буває у шрифтів, картинок, кольорів, візерунків і позначок і впливає на вигляд. Решту ключів не беремо: це службове або чиєсь
  // своє (наприклад, LaTeX кладе в кожен рисунок його автора, дату й шлях до файлу на комп’ютері)
  const KNOWN = new Set(('Type Subtype Name Filter DecodeParms Length Predictor Colors Columns BitsPerComponent EarlyChange K EndOfLine EncodedByteAlign Rows EndOfBlock BlackIs1 DamagedRowsBeforeError JBIG2Globals ColorTransform ' +
    'BaseFont FirstChar LastChar Widths FontDescriptor Encoding ToUnicode DescendantFonts CIDSystemInfo DW W DW2 W2 CIDToGIDMap FontBBox FontMatrix CharProcs Resources FontName FontFamily FontStretch FontWeight Flags ItalicAngle Ascent Descent Leading CapHeight XHeight StemV StemH AvgWidth MaxWidth MissingWidth FontFile FontFile2 FontFile3 CharSet Style Panose Lang CIDSet Registry Ordering Supplement BaseEncoding Differences CMapName WMode UseCMap Length1 Length2 Length3 ' +
    'Width Height ColorSpace Intent ImageMask Mask Decode Interpolate SMask SMaskInData Matte OC H CS BPC IM DP FormType BBox Matrix Group S I G BC ' +
    'LW LC LJ ML D RI OP op OPM Font BG BG2 UCR UCR2 TR TR2 FL SM SA BM CA ca AIS TK WhitePoint BlackPoint Gamma Range N Alternate Colorants Process Components FunctionType Domain Size BitsPerSample Order Encode C0 C1 Functions Bounds ' +
    'PatternType PaintType TilingType XStep YStep Shading ExtGState ShadingType Background AntiAlias Function Coords Extend BitsPerCoordinate BitsPerFlag VerticesPerRow OCGs P VE ViewState PrintState ExportState min max Event Category').split(' '));
  const BAN = /^(Page|Pages|Catalog|StructTreeRoot|StructElem|MCR|OBJR|Filespec|F|EmbeddedFile|Sig|DocTimeStamp|Metadata|Action|Annot|Bead|Thread|Outlines|ObjStm|XRef)$/;
  const LOOK = new Set(['Link', 'FreeText', 'Line', 'Square', 'Circle', 'Polygon', 'PolyLine', 'Highlight', 'Underline', 'Squiggly', 'StrikeOut', 'Stamp', 'Caret', 'Ink', 'Watermark', 'Redact', 'Widget']);  // що намальовано на сторінці. Наліпки з текстом, вкладення, звуки — ні
  const KEEP = ['Rect', 'C', 'Border', 'BS', 'BE', 'IC', 'CA', 'ca', 'QuadPoints', 'InkList', 'L', 'LE', 'Vertices', 'RD', 'BM', 'OC'];
  const RES = new Set(['Font', 'XObject', 'ExtGState', 'ColorSpace', 'Pattern', 'Shading']);
  function rebuild(doc, only) {  // only — лише стільки перших сторінок
    const { get, val } = doc, out = [], seen = new Map(), todo = [], sheet = new Map(), odd = new Set(), add = v => new Ref(out.push(v));  // odd — сторінки, з яких прибрали видимий значок (наліпку, скріпку)
    const type = v => { v = val(v); return nm(isMap(v) ? val(v.get('Type')) : v instanceof Stream ? val(v.d.get('Type')) : null); };
    // way: map — словник, де назви придумав сам файл (їх лишаємо всі), res — ресурси сторінки, any — решта
    const copy = (v, way) => {
      if (v instanceof Ref) { const n = v.n, was = seen.get(n); if (was) return was; const x = get(n); if (x === null || x === undefined || BAN.test(type(x))) return null; const r = add(null); seen.set(n, r); todo.push([x, way, r.n]); return r; }
      if (Array.isArray(v)) return v.map(x => copy(x, 'any')); if (isMap(v)) return BAN.test(type(v)) ? null : dict(v, way); return v;
    };
    function dict(d, way) {
      const r = new Map();
      if (way === 'map') { for (const [k, v] of d) r.set(k, copy(v, 'any')); return r; }
      if (way === 'res') {
        for (const [k, v] of d) { if (RES.has(k)) r.set(k, copy(v, 'map')); else if (k === 'ProcSet') r.set(k, copy(v, 'any')); else if (k === 'Properties') { const m = val(v), q = new Map(); if (isMap(m)) for (const [n, x] of m) q.set(n, /^OC(G|MD)$/.test(type(x)) ? copy(x, 'any') : new Map()); r.set(k, q); } } return r;
      }
      const t = nm(val(d.get('Type')));
      if (t === 'OCG') { r.set('Type', N(t)); r.set('Name', new Str(bytes('(Layer)'))); if (d.has('Intent')) r.set('Intent', copy(d.get('Intent'), 'any')); const u = val(d.get('Usage')); if (isMap(u)) { const q = new Map(); for (const k of ['View', 'Print', 'Export', 'Zoom']) if (u.has(k)) q.set(k, copy(u.get(k), 'any')); r.set('Usage', q); } return r; }
      for (const [k, v] of d) if (KNOWN.has(k)) r.set(k, copy(v, k === 'Resources' ? 'res' : k === 'CharProcs' || k === 'Colorants' ? 'map' : 'any')); return r;
    }
    function stream(s) {
      const d = new Map(s.d); for (const k of ['Length', 'F', 'FFilter', 'FDecodeParms', 'DL']) d.delete(k); let data = s.data; const image = nm(val(d.get('Subtype'))) === 'Image'; if (image || nm(val(d.get('Subtype'))) === 'Form') for (const k of ['ID', 'Ref', 'Name']) d.delete(k);
      if (image) {
        const f = val(d.get('Filter')), l = (Array.isArray(f) ? f : [f]).map(x => nm(val(x))), last = l[l.length - 1];
        if (l.length === 1) { if (/^(DCTDecode|DCT)$/.test(last)) data = jpeg(data); else if (last === 'JPXDecode') data = jpx(data); }
        else if (l.length === 2 && /^(DCTDecode|DCT|JPXDecode)$/.test(last) && /^(FlateDecode|Fl)$/.test(l[0])) {  // картинка, ще раз стиснута: розпаковуємо, інакше всередину не зазирнути
          let q = val(d.get('DecodeParms')); q = Array.isArray(q) ? q.map(val) : [q, null]; if (!isMap(q[0]) || !(val(q[0].get('Predictor')) > 1)) { const u = inflate(data); data = last === 'JPXDecode' ? jpx(u) : jpeg(u); d.set('Filter', N(last)); if (isMap(q[1])) d.set('DecodeParms', q[1]); else d.delete('DecodeParms'); }
        }
      }
      const r = dict(d, 'any'); r.set('Length', data.length); return new Stream(r, data);
    }

    // сторінки: по дереву, з тим, що вони успадковують
    const list = [], pass = new Set();
    (function walk(ref, up, deep) {
      const n = val(ref); if (!isMap(n) || pass.has(n) || deep > 60) return; pass.add(n); const own = new Map(up); for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) if (n.has(k)) own.set(k, n.get(k)); const kids = val(n.get('Kids'));
      if (Array.isArray(kids) && nm(val(n.get('Type'))) !== 'Page') { for (const k of kids) walk(k, own, deep + 1); return; } list.push([ref instanceof Ref ? ref.n : -1, n, own]);
    })(doc.root.get('Pages'), new Map(), 0);
    if (only) list.splice(only); if (!list.length) throw bad('немає сторінок'); const root = add(null), tree = add(null), pages = list.map(([n]) => { const r = add(null); if (n >= 0 && !sheet.has(n)) sheet.set(n, r); return r; });

    // куди веде посилання всередині файлу: назви місць замінюємо самими місцями
    let names = null; const plain = s => { if (s instanceof Name) return s.s; if (!(s instanceof Str)) return ''; const u = s.raw; if (u[0] === 60) { let r = '', h = -1; for (const c of u) { const v = hex(c); if (v < 0) continue; if (h < 0) h = v; else { r += String.fromCharCode(h * 16 + v); h = -1; } } return h < 0 ? r : r + String.fromCharCode(h * 16); }
      return lat(u, 1, u.length - 1).replace(/\\(\r\n|\r|\n|[0-7]{1,3}|[\s\S])/g, (m, c) => /^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8) & 255) : /[\r\n]/.test(c) ? '' : { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[c] || c); };
    function place(d) {
      d = val(d); if (d instanceof Name || d instanceof Str) {
        if (!names) { names = new Map(); const old = val(doc.root.get('Dests')), tr = val(doc.root.get('Names')), was = new Set(); if (isMap(old)) for (const [k, v] of old) names.set(k, v); (function walk(n, deep) { n = val(n); if (!isMap(n) || was.has(n) || deep > 40) return; was.add(n); const l = val(n.get('Names')), k = val(n.get('Kids')); if (Array.isArray(l)) for (let i = 0; i + 1 < l.length; i += 2) names.set(plain(val(l[i])), l[i + 1]); if (Array.isArray(k)) for (const x of k) walk(x, deep + 1); })(isMap(tr) ? tr.get('Dests') : null, 0); }
        d = val(names.get(plain(d)));
      }
      if (isMap(d)) d = val(d.get('D')); if (!Array.isArray(d)) return null; const to = d[0] instanceof Ref ? sheet.get(d[0].n) : pages[d[0]]; if (!to) return null; return [to, ...d.slice(1).map(x => { const v = val(x); return typeof v === 'number' || v instanceof Name ? v : null; })];
    }
    function note(a, i) {
      a = val(a); if (!isMap(a)) return null; const sub = nm(val(a.get('Subtype'))), f = val(a.get('F')) | 0; if (f & 34) return null;  // 2 і 32 — приховане: його на сторінці не видно
      if (!LOOK.has(sub)) { odd.add(i); return null; }
      const r = new Map([['Type', N('Annot')], ['Subtype', N(sub === 'Widget' ? 'Stamp' : sub)]]); if (f) r.set('F', f); for (const k of KEEP) if (a.has(k)) r.set(k, copy(a.get(k), 'any'));
      const ap = val(a.get('AP')); let n = isMap(ap) ? ap.get('N') : null, v = val(n); if (isMap(v)) { n = v.get(nm(val(a.get('AS')))) || null; v = val(n); } if (v instanceof Stream && n instanceof Ref) r.set('AP', new Map([['N', copy(n, 'any')]])); else if (sub === 'Widget') return null;
      if (sub === 'FreeText' && !r.has('AP')) for (const k of ['Contents', 'DA', 'Q', 'DS']) if (a.has(k)) r.set(k, copy(a.get(k), 'any'));
      if (sub === 'Link') {
        const act = val(a.get('A')), kind = isMap(act) ? nm(val(act.get('S'))) : '', url = kind === 'URI' ? val(act.get('URI')) : null, to = a.has('Dest') ? place(a.get('Dest')) : kind === 'GoTo' ? place(act.get('D')) : null;
        if (url instanceof Str && /^\s*(https?:|mailto:|tel:|www\.)/i.test(plain(url))) r.set('A', new Map([['S', N('URI')], ['URI', url]])); else if (to) r.set('Dest', to);
      }
      return add(r);
    }
    list.forEach(([, p, own], i) => {
      const r = new Map([['Type', N('Page')], ['Parent', tree]]); for (const k of ['MediaBox', 'CropBox', 'Rotate']) if (own.has(k)) r.set(k, copy(own.get(k), 'any')); for (const k of ['UserUnit', 'Group', 'Contents']) if (p.has(k)) r.set(k, copy(p.get(k), 'any'));
      r.set('Resources', own.has('Resources') ? copy(own.get('Resources'), 'res') || new Map() : new Map()); const an = val(p.get('Annots')), l = Array.isArray(an) ? an.map(a => note(a, i)).filter(Boolean) : []; if (l.length) r.set('Annots', l); out[pages[i].n - 1] = r;
    });
    out[tree.n - 1] = new Map([['Type', N('Pages')], ['Count', pages.length], ['Kids', pages]]); const cat = new Map([['Type', N('Catalog')], ['Pages', tree]]);
    // вимкнені шари: на сторінці їх не видно, а у файлі вони є (veil)
    const oc = val(doc.root.get('OCProperties')); let veil = false; if (isMap(oc) && oc.has('OCGs')) { const d = val(oc.get('D')), q = new Map(), off = isMap(d) && val(d.get('OFF')); veil = (Array.isArray(off) && off.length > 0) || (isMap(d) && nm(val(d.get('BaseState'))) === 'OFF'); if (isMap(d)) for (const k of ['BaseState', 'ON', 'OFF', 'AS', 'Intent']) if (d.has(k)) q.set(k, copy(d.get(k), 'any')); cat.set('OCProperties', new Map([['OCGs', copy(oc.get('OCGs'), 'any')], ['D', q]])); } out[root.n - 1] = cat;
    while (todo.length) { const [x, way, n] = todo.pop(); out[n - 1] = x instanceof Stream ? stream(x) : Array.isArray(x) ? x.map(v => copy(v, 'any')) : isMap(x) ? dict(x, way) : x; }
    return { out, root, pages: pages.length, odd, veil };
  }

  /* ---------- записати новий файл ---------- */
  const number = n => Number.isInteger(n) ? String(n) : n.toFixed(8).replace(/\.?0+$/, '') || '0';
  const safe = s => s.replace(/[^!-~]|[#()<>[\]{}/%]/g, c => '#' + c.charCodeAt(0).toString(16).padStart(2, '0'));
  function put(v, w) {  // w — список шматків: рядки й байти
    if (v === null || v === undefined) w.push('null'); else if (typeof v === 'number') w.push(number(v)); else if (typeof v === 'boolean') w.push(String(v)); else if (v instanceof Name) w.push('/' + safe(v.s)); else if (v instanceof Ref) w.push(v.n + ' 0 R'); else if (v instanceof Str) w.push(v.raw);
    else if (Array.isArray(v)) { w.push('['); v.forEach((x, i) => { if (i) w.push(' '); put(x, w); }); w.push(']'); } else if (isMap(v)) { w.push('<<'); for (const [k, x] of v) { if (x === null || x === undefined) continue; w.push('/' + safe(k) + ' '); put(x, w); } w.push('>>'); }
  }
  const join = w => { const l = []; let s = ''; for (const x of w) if (typeof x === 'string') s += x; else { if (s) { l.push(bytes(s)); s = ''; } l.push(x); } if (s) l.push(bytes(s)); let n = 0; for (const x of l) n += x.length; const r = new Uint8Array(n); n = 0; for (const x of l) { r.set(x, n); n += x.length; } return r; };
  async function deflate(u) { if (typeof CompressionStream === 'undefined') return null; try { return new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()); } catch (_) { return null; } }
  async function write({ out, root }) {
    const parts = [], where = [null]; let p = 0; const push = x => { const u = typeof x === 'string' ? bytes(x) : x; parts.push(u); p += u.length; }; push('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n');
    const small = []; for (let i = 0; i < out.length; i++) { const v = out[i]; if (v instanceof Stream) { where[i + 1] = { o: p }; const w = [`${i + 1} 0 obj\n`]; put(v.d, w); w.push('\nstream\n'); push(join(w)); push(v.data); push('\nendstream\nendobj\n'); } else small.push(i + 1); }
    let num = out.length;
    if (typeof CompressionStream !== 'undefined') for (let i = 0; i < small.length; i += 200) {  // дрібні об’єкти — пачками, стиснуті
      const ids = small.slice(i, i + 200), body = [], head = []; let at = 0; for (const n of ids) { const w = []; put(out[n - 1], w); w.push('\n'); const u = join(w); head.push(n + ' ' + at); at += u.length; body.push(u); } const h = bytes(head.join(' ') + '\n'), raw = join([h, ...body]), z = await deflate(raw); if (!z) break;
      const id = ++num; where[id] = { o: p }; ids.forEach((n, k) => { where[n] = { s: id, i: k }; }); push(`${id} 0 obj\n<</Type/ObjStm/N ${ids.length}/First ${h.length}/Filter/FlateDecode/Length ${z.length}>>\nstream\n`); push(z); push('\nendstream\nendobj\n');
    }
    for (const n of small) if (!where[n]) { where[n] = { o: p }; const w = [`${n} 0 obj\n`]; put(out[n - 1], w); w.push('\nendobj\n'); push(join(w)); }
    if (num > out.length) {  // зміст файлу
      const id = ++num, at = p, u = new Uint8Array((num + 1) * 7); where[id] = { o: p }; for (let i = 1; i <= num; i++) { const e = where[i], k = i * 7, x = e.s || e.o; u[k] = e.s ? 2 : 1; u[k + 1] = x >>> 24; u[k + 2] = x >> 16; u[k + 3] = x >> 8; u[k + 4] = x; u[k + 5] = (e.i || 0) >> 8; u[k + 6] = e.i || 0; }
      const z = await deflate(u), d = z || u; push(`${id} 0 obj\n<</Type/XRef/Size ${num + 1}/W[1 4 2]/Root ${root.n} 0 R${z ? '/Filter/FlateDecode' : ''}/Length ${d.length}>>\nstream\n`); push(d); push(`\nendstream\nendobj\nstartxref\n${at}\n%%EOF\n`);
    } else { const at = p; push(`xref\n0 ${num + 1}\n0000000000 65535 f \n` + where.slice(1).map(e => String(e.o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size ${num + 1}/Root ${root.n} 0 R>>\nstartxref\n${at}\n%%EOF\n`); }
    return new Blob(parts, { type: 'application/pdf' });
  }
  async function bare(u, only) {
    let doc = read(u); if (doc.locked) throw bad('захищений'); let r;
    try { r = rebuild(doc, only); } catch (e) { if (doc.scanned) throw e; doc.scan(); if (doc.locked) throw bad('захищений'); r = rebuild(doc, only); }
    return { blob: await write(r), pages: r.pages, odd: r.odd, veil: r.veil };
  }

  /* ---------- звірити копію з оригіналом: сторінок стільки ж, розміри ті самі, малюнок той самий ---------- */
  const LOOKS = 12, SHOTS = [[60, 2000, .86], [150, 1600, .82], [300, 1400, .78]];  // скільки сторінок звіряємо; знімки: до скількох сторінок, якого розміру і якої якості
  async function shot(d, i, w, plain) {
    const cv = document.createElement('canvas'), t = d.draw(cv, i, w, null, plain);
    try { await Promise.race([t.done, nap(20000).then(() => { t.stop(); d.hung(); throw bad('довго', 'slow'); })]); return cv.getContext('2d').getImageData(0, 0, cv.width, cv.height); } finally { cv.width = cv.height = 0; }
  }
  async function same(a, b, odd) {
    if (a.n !== b.n) return false; const list = new Set(); for (let k = 0; k < Math.min(LOOKS, a.n); k++) list.add(Math.round(k * (a.n - 1) / Math.max(1, Math.min(LOOKS, a.n) - 1)));
    for (const i of list) {
      const [w, h] = await a.size(i), [w2, h2] = await b.size(i); if (Math.abs(w - w2) > .1 || Math.abs(h - h2) > .1) return false;
      const px = Math.max(16, Math.round(Math.min(260, 420 * w / h))), plain = odd.has(i); let x, y; try { x = await shot(a, i, px, plain); } catch (_) { continue; } try { y = await shot(b, i, px, plain); } catch (_) { return false; }  // сторінку, яку не намалювати і в оригіналі, пропускаємо
      if (x.width !== y.width || x.height !== y.height) return false; let sum = 0, far = 0; const p = x.data, q = y.data, n = x.width * x.height;
      for (let k = 0; k < p.length; k += 4) { const e = Math.abs(p[k] - q[k]) + Math.abs(p[k + 1] - q[k + 1]) + Math.abs(p[k + 2] - q[k + 2]); sum += e; if (e > 90) far++; } if (sum / n > .15 || far / n > .0003) return false;
    }
    return true;
  }
  // сторінки знімками: видно рівно те, що на них видно, і більше нічого. Посилання на сайти лишаються
  async function shots(d) {
    const how = SHOTS.find(x => d.n <= x[0]); if (!how) throw bad('забагато сторінок', 'many'); const [, side, q] = how, out = [], add = v => new Ref(out.push(v)), root = add(null), tree = add(null), kids = [], cv = document.createElement('canvas');
    try {
      for (let i = 0; i < d.n; i++) {
        const [w, h] = await d.size(i), t = d.draw(cv, i, Math.max(16, Math.round(side * Math.min(1, w / h)))); await Promise.race([t.done, nap(30000).then(() => { t.stop(); d.hung(); throw bad('довго', 'slow'); })]);
        const b = await new Promise(r => cv.toBlob(r, 'image/jpeg', q)); if (!b) throw bad('знімок'); const u = new Uint8Array(await b.arrayBuffer()), k = Math.min(1, 14400 / Math.max(w, h)), W = +(w * k).toFixed(2), H = +(h * k).toFixed(2);
        const im = add(new Stream(new Map([['Type', N('XObject')], ['Subtype', N('Image')], ['Width', cv.width], ['Height', cv.height], ['ColorSpace', N('DeviceRGB')], ['BitsPerComponent', 8], ['Filter', N('DCTDecode')], ['Length', u.length]]), u)), body = bytes(`q ${W} 0 0 ${H} 0 0 cm /I Do Q`);
        const say = s => new Str(bytes('(' + s.replace(/[^!-~]/g, encodeURIComponent).replace(/[\\()]/g, '\\$&') + ')')), links = (await d.links(i).catch(() => [])).filter(l => l.url).map(l => add(new Map([['Type', N('Annot')], ['Subtype', N('Link')], ['Rect', [l.x * W, H - (l.y + l.h) * H, (l.x + l.w) * W, H - l.y * H]], ['Border', [0, 0, 0]], ['A', new Map([['S', N('URI')], ['URI', say(l.url)]])]])));
        const p = new Map([['Type', N('Page')], ['Parent', tree], ['MediaBox', [0, 0, W, H]], ['Resources', new Map([['XObject', new Map([['I', im]])]])], ['Contents', add(new Stream(new Map([['Length', body.length]]), body))]]); if (links.length) p.set('Annots', links); kids.push(add(p)); d.rest(i);
      }
    } finally { cv.width = cv.height = 0; }
    out[tree.n - 1] = new Map([['Type', N('Pages')], ['Count', kids.length], ['Kids', kids]]); out[root.n - 1] = new Map([['Type', N('Catalog')], ['Pages', tree]]); return { blob: await write({ out, root }), pages: kids.length };
  }

  const open = b => PdfDoc.open(PdfDoc.from(b)), MAX = matchMedia('(pointer: coarse)').matches ? 6e7 : 1.2e8;  // більший файл телефон у пам’яті може не втримати
  async function make(blob) {
    if (blob.size > MAX) throw bad('завеликий', 'big'); const a = await open(blob);
    try {
      const attempt = async (u, only) => { const r = await bare(u, only); if (r.veil) throw Object.assign(bad('вимкнені шари'), { veil: true }); const b = await open(r.blob); try { if (!await same(a, b, r.odd)) throw bad('вигляд інший'); } finally { b.close(); } return { blob: r.blob, pages: r.pages }; };
      try { return { ...await attempt(new Uint8Array(await blob.arrayBuffer())), how: 'clean' }; } catch (e) { if (!e.veil) try { return { ...await attempt(await a.again(), a.n), how: 'again' }; } catch (_) {} }
      return { ...await shots(a), how: 'shots' };
    } finally { a.close(); }
  }

  return { make, bare, read, MAX, Stream, Name, Str, Ref };
})();
