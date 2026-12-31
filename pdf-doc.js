/* Rozdily: документ PDF (2.23.0). Відкрити, дізнатися, скільки сторінок і які вони, намалювати сторінку чи обкладинку, знайти на сторінці посилання.
   Малює PDF.js (Mozilla, ліцензія Apache 2.0) з папки pdfjs/. Вона велика, тому вантажиться лише тоді, коли PDF справді відкривають або
   прикріплюють, і далі лежить у пам’яті телефона (sw.js).
   «Джерело» знає, звідки брати файл: { size, name, all(progress) → Blob, read(a, b) → ArrayBuffer, pour(from, put, signal) }. Невеликий файл
   беремо цілим. Великий відкриваємо, не чекаючи на нього всього: потрібне сторінкам на екрані просимо шматками (read), а сам файл тим часом
   тече одним запитом (pour, 2.23.2). Частини однієї сторінки бувають розкидані по всьому файлу: самими лише шматками, по черзі, перша
   сторінка чекала б і пів хвилини, а потік приносить усе за кілька секунд, і далі файл гортається без чекання.
   Помилка має code: old — телефон чи браузер застарий, net — немає зв’язку, bad — файл пошкоджений, password — захищений паролем,
   slow — файл такий складний, що помічник над ним завис (буває з пошкодженими файлами). */
window.PdfDoc = (() => {
  'use strict';
  const VER = '6.5.438', DIR = new URL('pdfjs/' + VER + '/', document.currentScript.src).href;
  const WHOLE = 8e6, PART = 524288;  // до 8 МБ — цілим, більший — частинами по пів мегабайта
  const FLOW = matchMedia('(pointer: coarse)').matches ? 6e7 : 2e8, SOON = 900;  // до якого розміру тече весь файл; за скільки мс приходить один шматок (далі міряємо самі)
  const COVER = 1280;                // довша сторона обкладинки: така сама, як у копії фото для розділу
  const nap = ms => new Promise(r => setTimeout(r, ms));
  const err = (code, why) => Object.assign(new Error('pdf: ' + code), { code, why });
  const tall = (w, h, px) => Math.max(1, Math.floor(h * px / w + 0.01));  // висота сторінки, коли вона px завширшки
  const isPdf = (name, type) => /\.pdf$/i.test(String(name || '').trim()) || /^application\/(x-)?pdf$/i.test(type || '');

  /* ---------- бібліотека і її помічник (worker): один на всі документи, без роботи пів хвилини — відпускаємо, щоб не займав пам’ять.
     Помічник, який завис над складним файлом, більше нікому не дістається: наступний документ отримає нового ---------- */
  const WAIT = 30;                   // стільки секунд помічник може мовчати
  let lib = null, tries = 0, crew = null;
  const there = () => fetch(DIR + 'pdf.worker.js', { method: 'HEAD', cache: 'no-store' }).then(r => r.ok, () => false);
  function load() {
    if (!lib) lib = import(DIR + 'pdf.js' + (tries++ ? '?' + tries : '')).then(m => { m.GlobalWorkerOptions.workerSrc = DIR + 'pdf.worker.js'; return m; }).catch(async e => { lib = null; throw err(await there() ? 'old' : 'net', e); });
    return lib;
  }
  function hire(m) { if (!crew || crew.stuck || crew.w.destroyed) crew = { w: new m.PDFWorker({ name: 'rozdily-pdf', verbosity: 0 }), n: 0, idle: 0, stuck: false }; clearTimeout(crew.idle); crew.n++; return crew; }
  function free(c, stuck) {
    c.n--; if (stuck) c.stuck = true; clearTimeout(c.idle);
    const end = () => { if (c.n > 0) return; c.w.destroy(); if (crew === c) crew = null; }; if (c.stuck) end(); else c.idle = setTimeout(end, 30000);
  }

  /* ---------- відкрити. progress(скільки, усього) — поки файл вантажиться; password(ще раз?) → пароль; lost(помилка) — частина великого файлу не прийшла;
     flow(скільки, усього) — великий файл уже видно, а решта ще тече ---------- */
  async function open(src, { progress, password, lost, flow } = {}) {
    const m = await load(), pages = new Map();
    let task = null, pdf = null, gone = false, drop = null, quiet = 0, busy = 0, asks = false, tick = 0, halt = null, flows = false, whole = Promise.resolve(true);
    const broke = new Promise((_, no) => { drop = no; }); broke.catch(() => {});
    const c = hire(m), hung = () => { c.stuck = true; };
    // закрити. Помічник має відповісти, що все прибрав: мовчить — він завис
    const close = () => {
      if (gone) return; gone = true; if (halt) halt(); clearInterval(tick); pages.clear(); if (!task || c.stuck) { if (task) task.destroy().catch(() => {}); return void free(c); }
      Promise.race([task.destroy().then(() => false, () => false), nap(4000).then(() => true)]).then(stuck => free(c, stuck));
    };
    try {
      const o = { worker: c.w, verbosity: 0, wasmUrl: DIR + 'wasm/', cMapUrl: DIR + 'cmaps/', standardFontDataUrl: DIR + 'standard_fonts/', iccUrl: DIR + 'iccs/', canvasMaxAreaInBytes: 1 << 26 };
      if (src.read && src.size > WHOLE) {
        // весь файл тече одним запитом. pos — скільки його вже прийшло; waits — шматки, до яких потік ось-ось дійде
        const all = !!src.pour && src.size <= FLOW && !(navigator.connection && navigator.connection.saveData), waits = new Set(); let pos = 0, from = 0, began = 0; flows = all;
        const wake = () => { for (const w of [...waits]) if (!flows || pos >= w.b) { waits.delete(w); w.go(); } };
        // за скільки мс потік дійде до місця b. Швидкості ще не знаємо — окремо не просимо лише того, що зовсім поруч
        const eta = b => { const t = performance.now() - began; return pos > from && t > 150 ? (b - pos) * t / (pos - from) : b - pos <= 2 * PART ? 0 : 1e9; };
        const near = (b, ms) => new Promise(go => { const w = { b, go }; waits.add(w); setTimeout(() => { waits.delete(w); go(); }, ms); });
        let lag = SOON;  // за скільки мс приходить шматок, який просять окремо: на потік чекаємо, лише коли він принесе його швидше
        // початок і кінець файлу потрібні завжди (там заголовок і зміст): просимо їх одразу разом. По черзі Google відповідав би вдвічі довше.
        // Початок приносить потік
        const last = Math.floor((src.size - 1) / PART) * PART, early = new Map();
        for (const a of [...(all ? [] : [0]), last, ...(src.size - last < PART / 4 ? [last - PART] : [])]) { const p = src.read(a, Math.min(a + PART, src.size)); p.catch(() => {}); early.set(a, p); }
        const take = (a, b) => { const p = early.get(a); if (!p || b !== Math.min(a + PART, src.size)) return src.read(a, Math.min(b, src.size)); early.delete(a); return p; };
        const parts = new class extends m.PDFDataRangeTransport {
          async requestDataRange(a, b) {
            busy++; const z = Math.min(b, src.size);
            if (flows && pos < z && eta(z) < lag) await near(z, 2.5 * lag);
            for (let i = 0; !gone && pos < z; i++) {  // те, що вже приніс потік, бібліотека має
              try { const t = performance.now(), x = await take(a, b); lag = Math.min(3000, Math.max(400, (lag + performance.now() - t) / 2)); if (!gone) this.onDataRange(a, new Uint8Array(x)); break; }
              catch (e) { if (gone) break; if (i > 2) { const x = err(e && e.code || 'net', e); drop(x); if (pdf && lost) lost(x); break; } await nap(500 * (i + 1)); }
            }
            busy--; quiet = 0;
          }
        }(src.size, null);
        Object.assign(o, { range: parts, rangeChunkSize: PART, disableAutoFetch: true, disableStream: !all });
        if (all) {
          const stop = new AbortController(); halt = () => { stop.abort(); wake(); };
          whole = (async () => {
            for (let miss = 0; !gone && miss < 6;) {  // урвалося — продовжуємо з того самого місця
              from = pos; began = performance.now();
              try { await src.pour(pos, u => { if (gone || pos >= src.size) return; if (pos === from) began = performance.now(); if (u.length > src.size - pos) u = u.slice(0, src.size - pos); const n = u.length; parts.onDataProgressiveRead(u); pos += n; quiet = 0; wake(); if (flow) flow(pos, src.size); }, stop.signal); } catch (_) {}
              if (gone || pos >= src.size) break; miss = pos > from ? 1 : miss + 1; await nap(700 * miss);
            }
            flows = false; wake(); if (gone || pos < src.size) return false; parts.onDataProgressiveDone(); return true;
          })();
        } else whole = Promise.resolve(!!src.here);
      } else {
        const blob = await src.all(progress); if (!blob.size) throw err('bad');
        o.data = new Uint8Array(await blob.arrayBuffer());
      }
      task = m.getDocument(o); tick = setInterval(() => { if (!asks && !busy && ++quiet > WAIT) { hung(); drop(err('slow')); } }, 1000);
      task.onPassword = (put, why) => { asks = true; Promise.resolve(password ? password(why === m.PasswordResponses.INCORRECT_PASSWORD) : null).then(p => { asks = false; quiet = 0; if (p) put(p); else drop(err('password')); }, () => drop(err('password'))); };
      pdf = await Promise.race([task.promise, broke]); clearInterval(tick);
      if (!(pdf.numPages > 0)) throw err('bad');
    } catch (e) {
      close();
      if (e && e.code && typeof e.code === 'string') throw e;
      if (e && /^(InvalidPDF|Format|UnknownError)/.test(e.name || '')) throw err('bad', e);
      throw err(await there() ? 'old' : 'net', e);  // бібліотека є, але тут не працює: для цього телефона вона занадто нова
    }

    const page = i => { let p = pages.get(i); if (!p) { p = pdf.getPage(i + 1); pages.set(i, p); p.catch(() => pages.delete(i)); } return p; };
    // ширина й висота сторінки, як її видно (з поворотом)
    const size = async i => { const v = (await page(i)).getViewport({ scale: 1 }); return [v.width, v.height]; };

    /* намалювати сторінку i на полотні cv. px — яка завширшки вся сторінка, у точках полотна; part — лише її частина { x, y, w, h }, теж у точках полотна;
       bare — без приміток, позначок і полів, які лежать поверх сторінки */
    function draw(cv, i, px, part, bare) {
      let t = null, off = false;
      const done = page(i).then(p => {
        if (off || gone) throw err('off');
        // сторінка лягає на полотно точно по краях: висота округлена до цілої точки, тож по вертикалі малюємо на волосину більше чи менше
        const one = p.getViewport({ scale: 1 }), k = px / one.width, py = tall(one.width, one.height, px), up = py / (one.height * k), b = part || { x: 0, y: 0, w: px, h: py };
        cv.width = b.w; cv.height = b.h;
        t = p.render({ canvas: cv, viewport: p.getViewport({ scale: k, offsetX: -b.x, offsetY: -b.y / up }), transform: Math.abs(up - 1) > 1e-6 ? [1, 0, 0, up, 0, 0] : null, annotationMode: bare ? 0 : 1 });
        return t.promise;
      }).catch(e => { throw off || gone || (e && e.name === 'RenderingCancelledException') ? err('off') : e; });
      return { done, stop() { off = true; if (t) t.cancel(); } };
    }

    // куди веде внутрішнє посилання: { i — сторінка, y — місце на ній, 0…1 }
    async function spot(dest) {
      const d = typeof dest === 'string' ? await pdf.getDestination(dest) : dest; if (!Array.isArray(d) || d[0] == null) return null;
      const i = typeof d[0] === 'object' ? await pdf.getPageIndex(d[0]) : d[0]; if (!Number.isInteger(i) || i < 0 || i >= pdf.numPages) return null;
      const kind = d[1] && d[1].name, y = kind === 'XYZ' ? d[3] : /^FitB?H$/.test(kind || '') ? d[2] : null; if (typeof y !== 'number') return { i, y: 0 };
      const v = (await page(i)).getViewport({ scale: 1 }); return { i, y: Math.min(1, Math.max(0, v.convertToViewportPoint(0, y)[1] / v.height)) };
    }
    // посилання на сторінці: місце в частках сторінки й адреса (url) або місце в цьому ж файлі (to)
    async function links(i) {
      const p = await page(i), v = p.getViewport({ scale: 1 }), out = [];
      for (const a of await p.getAnnotations()) {
        if (a.subtype !== 'Link' || !a.rect) continue;
        const [x1, y1] = v.convertToViewportPoint(a.rect[0], a.rect[1]), [x2, y2] = v.convertToViewportPoint(a.rect[2], a.rect[3]), r = { x: Math.min(x1, x2) / v.width, y: Math.min(y1, y2) / v.height, w: Math.abs(x2 - x1) / v.width, h: Math.abs(y2 - y1) / v.height };
        if (a.url) { if (/^(https?|mailto|tel):/i.test(a.url)) out.push({ ...r, url: a.url }); }
        else if (a.dest) { const to = await spot(a.dest).catch(() => null); if (to) out.push({ ...r, to }); }
      }
      return out;
    }
    // той самий документ, записаний наново: без захисту й пошкоджень (потрібно для чистої копії, pdf-clean.js). Захист від змін бібліотека знімає,
    // лише коли зшиває кілька файлів, тому наприкінці додаємо порожню сторінку: pdf-clean.js її не бере
    const again = async () => { const u = await pdf.extractPages([{ document: null }, { document: blank() }]); if (!u || !u.length) throw err('bad'); return u; };
    // flows() — файл ще тече; whole → чи прийшов він увесь (великий, якого не ллємо, так і лишається частинами); data() — він сам, байт у байт
    return { n: pdf.numPages, size, draw, links, again, close, hung, whole, flows: () => flows, data: async () => new Blob([await pdf.getData()], { type: 'application/pdf' }), rest(i) { const p = pages.get(i); if (p) p.then(x => x.cleanup(), () => {}); } };
  }

  function blank() {
    const o = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]>>'], at = []; let s = '%PDF-1.4\n';
    o.forEach((x, i) => { at.push(s.length); s += `${i + 1} 0 obj\n${x}\nendobj\n`; }); const p = s.length;
    return new TextEncoder().encode(s + 'xref\n0 4\n0000000000 65535 f \n' + at.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size 4/Root 1 0 R>>\nstartxref\n${p}\n%%EOF\n`);
  }

  // файл, який уже є в телефоні (blob — Blob або File)
  const from = (blob, name) => ({ size: blob.size, here: true, name: name || blob.name || '', all: async () => blob, read: (a, b) => blob.slice(a, b).arrayBuffer() });
  // відповідь сервера, що тече (для pour): шматки файлу від місця a. Сервер віддав файл із самого початку — зайве пропускаємо
  async function drain(r, a, put) {
    let skip = r.status === 206 ? 0 : a; const rd = r.body.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) return; const n = value.length; if (skip < n) put(skip ? value.slice(skip) : value); skip = Math.max(0, skip - n); }
  }

  /* обкладинка — перша сторінка: { blob, w, h, pages } */
  async function cover(src) {
    const d = await open(src), cv = document.createElement('canvas');
    try {
      const [w, h] = await d.size(0), k = COVER / Math.max(w, h), t = d.draw(cv, 0, Math.max(16, Math.round(w * k)));
      await Promise.race([t.done, nap(WAIT * 1000).then(() => { t.stop(); d.hung(); throw err('slow'); })]);
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.86)); if (!blob) throw err('bad');
      return { blob, w: cv.width, h: cv.height, pages: d.n };
    } finally { d.close(); cv.width = cv.height = 0; }
  }

  return { is: isPdf, open, cover, from, drain, tall, WHOLE };
})();
