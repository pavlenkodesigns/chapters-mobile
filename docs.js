/* Rozdily: документи в записах (2.23.0). Документ PDF — картка з обкладинкою (це його перша сторінка), назвою й числом сторінок; дотик
   відкриває його на весь екран (pdf-view.js). Інший файл — рядок із назвою; дотик зберігає його або віддає іншій програмі.
   Картку для стрічки робить card(). На сторінці розділу картку складає cloudview.js, оформлює chapter-page.css, а відкриває теж open().
   CSDocs.create({ cloud, nearOf, isPoster, posterBlob, toast }) — усе, що стосується файлів із записів;
   CSDocs.ready(файл) — обкладинка документа, який щойно прикріпили до нового запису. */
window.CSDocs = (() => {
  'use strict';
  const make = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html) n.innerHTML = html; return n; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const SHEET = 'M13.5 3H7.500A1.500 1.500 0 0 0 6 4.500v15A1.500 1.500 0 0 0 7.500 21h9a1.500 1.500 0 0 0 1.500-1.500V7.500zM13.500 3v4.500H18', GO = 'm9 5 7 7-7 7';
  const plural = (n, a) => a[n % 10 === 1 && n % 100 !== 11 ? 0 : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? 1 : 2];
  const extOf = s => ((/\.([A-Za-z0-9]{1,5})$/.exec(String(s || '').trim()) || [])[1] || '').toLowerCase();
  const size = n => n > 0 ? n < 1e6 ? Math.max(1, Math.round(n / 1024)) + ' КБ' : (n / 1048576).toFixed(1).replace('.', ',') + ' МБ' : '';

  const isDoc = m => !!m && !/^(image|video|audio)$/.test(m.kind || '');
  const isPdf = m => isDoc(m) && window.PdfDoc.is(m.name, m.mime || m.type);
  // ім’я файлу без часу, який попереду дописує програма на комп’ютері: 12-30-15_Квитки.pdf
  const plain = m => String(m.name || '').replace(/^\d\d-\d\d-\d\d[_ ]+/, '').trim();
  const nameOf = m => String(m.title || '').trim() || plain(m).replace(isPdf(m) ? /\.pdf$/i : /\.[A-Za-z0-9]{1,5}$/, '').replace(/_+/g, ' ').trim() || 'Документ';
  const pagesOf = n => `${n} ${plural(n, ['сторінка', 'сторінки', 'сторінок'])}`;
  const label = (m, pages) => isPdf(m) ? 'PDF' + (pages || m.pages ? ' · ' + pagesOf(pages || m.pages) : '') : [extOf(m.name).toUpperCase(), size(m.size)].filter(Boolean).join(' · ') || 'Файл';

  /* обкладинка документа, який щойно прикріпили: { blob, w, h, pages, url }. url — та сама картинка, але менша: вона йде разом із записом, як
     обкладинка відео, тож картка з обкладинкою одразу є і на інших пристроях */
  let line = Promise.resolve();
  const turn = fn => { const r = line.then(fn, fn); line = r.catch(() => {}); return r; };  // документи опрацьовуємо по одному: так потрібно менше пам’яті
  async function small(blob) {
    const im = await createImageBitmap(blob), cv = make('canvas');
    try {
      for (const [px, q] of [[800, .7], [640, .62], [480, .55]]) {
        const k = Math.min(1, px / Math.max(im.width, im.height)); cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
        cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); const u = cv.toDataURL('image/jpeg', q); if (u.length < 290000) return u;
      }
      return '';
    } finally { im.close(); cv.width = cv.height = 0; }
  }
  const ready = file => turn(async () => { const c = await window.PdfDoc.cover(window.PdfDoc.from(file)); return Object.assign(c, { url: await small(c.blob).catch(() => '') }); });

  function create({ cloud, nearOf, isPoster, posterBlob, toast }) {
    // чи є звідки взяти сам файл. Немає — він лише на комп’ютері; away() каже це словами. Архів веде сам застосунок — файлу вже ніде немає
    const can = m => !!(m.blob || nearOf(m) || m.full || m.transit), alone = () => cloud.state().pc === false, away = () => alone() ? 'файл недоступний' : 'файл на комп’ютері';
    const none = code => Object.assign(new Error('doc: ' + code), { code }), lost = () => none(alone() ? 'gone' : 'pc'), pictured = m => !!(m.view || m.thumb || isPoster(m.poster));
    /* файл: з цього телефона або з Google Drive. Запис, який ще не став на свій день, тримає файл у transit/; звідти його могли вже забрати */
    async function file(m, e) {
      const here = m.blob || nearOf(m), name = plain(m);
      if (here) { if (await here.slice(0, 4).arrayBuffer().then(() => true, () => false)) return window.PdfDoc.from(here, name); if (cloud.dropNear) cloud.dropNear(m.id); }  // телефон міг уже прибрати цей файл
      const at = async (path, n) => Object.assign(await cloud.fileAt(path, n), { name });
      if (m.full) return at(m.full, m.size);
      if (!m.transit) throw lost();
      try { return await at(m.transit); }
      catch (x) {
        if (!x || x.code !== 'notfound') throw x;
        const now = e && e.date ? await cloud.processedMedia(e.date, e.id, m.id).catch(() => null) : null;
        if (now && now.full) return at(now.full, now.size); throw lost();
      }
    }

    /* обкладинка: { blob, w, h, pages } або { none: чому її немає }. Беремо ту, що вже є: у цьому телефоні, у Google Drive, у самому записі.
       Немає жодної — малюємо першу сторінку самі й запам’ятовуємо */
    const jobs = new Map();
    function cover(m, e) {
      const key = m.id || m; if (!jobs.has(key)) { const p = find(m, e), drop = () => jobs.delete(key); jobs.set(key, p); p.then(r => { if (r.none === 'pc') drop(); }, drop); } return jobs.get(key);
    }
    /* чи точно відомо, що обкладинки не буде: файл із паролем, пошкоджений або є лише на комп’ютері. Тоді замість аркуша стоїть маленький значок */
    const bald = new Set();
    async function bare(m) { if (pictured(m)) return false; if (bald.has(m.id)) return true; const seen = m.id ? await cloud.docSeen(m.id) : null; return seen ? !!seen.none : !can(m); }
    async function find(m, e) {
      const meta = { w: m.w, h: m.h, pages: m.pages }, seen = m.id ? await cloud.docSeen(m.id) : null, p = m.view || m.thumb;
      if (seen && seen.none) { bald.add(m.id); return { none: seen.none }; } if (seen && seen.blob && seen.blob.size) return seen;
      if (p) { try { return Object.assign({ blob: await cloud.getMedia(p) }, meta); } catch (_) {} }
      if (isPoster(m.poster)) return Object.assign({ blob: posterBlob(m.poster) }, meta);
      return can(m) ? turn(() => draw(m, e)) : { none: 'pc' };
    }
    async function draw(m, e) {
      try { const c = await window.PdfDoc.cover(await file(m, e)); if (m.id) cloud.keepDoc(m.id, c.blob, { pages: c.pages, w: c.w, h: c.h }); return c; }
      catch (x) {
        if (x && x.code === 'pc') return { none: 'pc' }; if (!x || !/^(password|bad|slow)$/.test(x.code)) throw x;  // немає зв’язку: спробуємо іншим разом
        if (m.id) { bald.add(m.id); cloud.keepDoc(m.id, null, { none: x.code }); } return { none: x.code };
      }
    }
    // адреси обкладинок для стрічки: живуть, поки їх видно. Перемальовуємо стрічку — картинка та сама й не блимає
    const urls = new Map();
    function urlOf(key, blob) {
      if (urls.has(key)) return urls.get(key); const u = URL.createObjectURL(blob); urls.set(key, u);
      if (urls.size > 150) for (const [k, x] of [...urls].slice(0, 50)) if (!document.querySelector(`img[src="${x}"]`)) { URL.revokeObjectURL(x); urls.delete(k); }
      return u;
    }

    // відкрити PDF на весь екран. o — { rect, lift, back, pic, ratio, pages }: звідки він виростає і куди повертається (pdf-view.js)
    const open = (m, e, o) => window.PdfView.open(Object.assign({ file: () => file(m, e), name: nameOf(m), pages: m.pages || 0, pic: '', ratio: m.w > 0 && m.h > 0 ? m.h / m.w : 0, lift() {}, back() {} }, o));
    // сторінка розділу стоїть у вбудованому вікні fr, тому місце картки на екрані рахуємо від його краю. items — файли сторінки (chViewMedia)
    const chapter = (fr, items) => (el, o) => {
      const it = items[Number(el.dataset.doc)]; if (!it) return;
      open(it.m, it.e, Object.assign({}, o, { pages: o.pages || it.m.pages || 0, rect: () => { const r = o.rect(), b = fr.getBoundingClientRect(), k = b.width / (fr.clientWidth || b.width || 1); return { x: b.left + r.x * k, y: b.top + r.y * k, w: r.w * k, h: r.h * k, r: r.r * k }; } }));
    };

    // інший файл (Word, таблиця, архів): показати його тут не вміємо, тому віддаємо телефону — зберегти чи відкрити в іншій програмі
    async function give(m, e, n, note) {
      if (n._busy) return; n._busy = true; const say = t => { note.textContent = t || label(m); };
      try {
        if (!n._file) { const b = await (await file(m, e)).all((a, z) => { if (z) say(`Завантажую: ${Math.floor(a / z * 100)} %`); }); n._file = new File([b], plain(m) || 'file', { type: b.type || 'application/octet-stream' }); }
        const f = n._file; say();
        if (!matchMedia('(hover: hover) and (pointer: fine)').matches && navigator.canShare && navigator.canShare({ files: [f] })) {
          try { await navigator.share({ files: [f] }); return; }
          catch (x) { if (x && x.name === 'AbortError') return; if (x && x.name === 'NotAllowedError') { say('Файл готовий. Торкнися ще раз'); return; } }  // поки файл вантажився, телефон забув про дотик
        }
        const a = make('a'), u = URL.createObjectURL(f); a.href = u; a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
      } catch (x) { say(); toast(x && x.code === 'pc' ? 'Цей файл поки лише на комп’ютері.' : x && x.code === 'gone' ? 'Файл більше недоступний.' : 'Файл не завантажився. Спробуй ще раз.'); }
      finally { n._busy = false; }
    }

    /* ---------- картка в стрічці ---------- */
    let eyes = null; const waits = new WeakMap();
    function near(n, fn) {  // обкладинку беремо, коли до картки догортали: можливо, її ще треба намалювати
      eyes = eyes || new IntersectionObserver(l => l.forEach(x => { if (!x.isIntersecting) return; eyes.unobserve(x.target); const f = waits.get(x.target); waits.delete(x.target); if (f) f(); }), { rootMargin: '700px 0px' });
      waits.set(n, fn); eyes.observe(n);
    }
    function card(m, e) {
      const pdf = isPdf(m), ok = can(m), n = make(ok ? 'button' : 'div', 'dc' + (pdf ? '' : ' dc-f'), `<span class="dc-s">${svg(SHEET)}</span><span class="dc-t"><b></b><small></small></span>${ok ? svg(GO) : ''}`);
      const s = n.firstChild, note = n.querySelector('small'), say = p => { note.textContent = label(m, p) + (ok ? '' : ' · ' + away()); }; let c = null, im = null, up = false;
      if (ok) n.type = 'button'; n.dataset.d = m.id || ''; n.querySelector('b').textContent = nameOf(m); say(); if (!pdf) { if (ok) n.onclick = ev => { ev.stopPropagation(); give(m, e, n, note); }; return n; }
      const shape = (w, h) => { if (w > 0 && h > 0) { n.classList.remove('dc-f'); n.classList.toggle('dc-w', w > h); s.style.aspectRatio = '1 / ' + clamp(h / w, .4, 1.6).toFixed(4); } };
      const small = () => { n.classList.remove('dc-w'); n.classList.add('dc-f'); s.style.aspectRatio = ''; };  // без обкладинки — рядком, як інші файли
      if (!pictured(m) && (!ok || bald.has(m.id))) small(); else shape(m.w, m.h);
      near(n, () => cover(m, e).then(async x => {
        if (!x.blob) return small(); const i = new Image(); i.alt = ''; i.src = urlOf(m.id || m, x.blob); await i.decode(); c = x; im = i; shape(x.w || i.naturalWidth, x.h || i.naturalHeight); if (x.pages) say(x.pages); s.append(i);
      }).catch(() => {}));
      // стрічку могли перемалювати, поки файл був відкритий: повертаємо його в ту картку, яка є тепер
      const now = () => { const k = n.isConnected || !m.id ? n : document.querySelector(`.dc[data-d="${CSS.escape(m.id)}"]`) || n, t = k.firstChild; t.style.visibility = up ? 'hidden' : ''; return t; };
      if (ok) n.onclick = ev => {
        ev.stopPropagation(); const w = c && c.w || m.w, h = c && c.h || m.h;
        open(m, e, { pic: im ? im.src : '', pages: c && c.pages || m.pages || 0, ratio: im ? im.naturalHeight / im.naturalWidth : w > 0 && h > 0 ? h / w : 0,
          rect: () => { const t = now(), r = t.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: parseFloat(getComputedStyle(t).borderTopLeftRadius) || 0 }; },
          lift: on => { up = on; now(); }, back: () => { const k = now().parentNode; if (k.focus) k.focus({ preventScroll: true }); } });
      };
      return n;
    }
    return { can, away, bare, file, cover, open, chapter, card };
  }
  const count = n => `${n} ${plural(n, ['документ', 'документи', 'документів'])}`;
  return { isDoc, isPdf, nameOf, plain, label, pagesOf, count, ready, small, create };
})();
