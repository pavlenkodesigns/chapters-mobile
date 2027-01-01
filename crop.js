/* Rozdily: вибір зони обкладинки (2.22.0). Рамка — це сама обкладинка зі своїми словами, фото під нею рухають пальцем, двома пальцями наближують.
   Обкладинка одного формату 4:5, така сама, як на сторінці розділу (chapter-page.css). На комп’ютері — миша й коліщатко.
   face(o) — обкладинка як картинка (для майстра): o: { title, sub, when }; у відповідь { node, words(o), show(img, зона) }.
   open(o) — вікно вибору: o: { title, sub, when, photos — [{ path, … }], path — яке фото зараз, focus — [x, y, z],
   blob(фото) — саме фото (Blob), small(фото) — маленьке для стрічки, note — підказка, done(path, { x, y, z }) }. x, y — місце у відсотках, z — у скільки разів наближено.
   Своя обкладинка відео (2.27.0) — те саме вікно без слів, рамка у формі самого відео: o.ratio — ширина, поділена на висоту, o.head — заголовок.
   pick({ ratio, head, note }) — вибрати фото в телефоні й обрізати його; у відповідь готова картинка (Blob) або null, якщо передумали */
(function () {
'use strict';
const X = window.CSCards, { el, clamp, lerp, px } = X.util, MAX = 4, STRIP = 60, r2 = n => Math.round(n * 100) / 100;
const svg = d => { const n = el('span'); n.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`; return n.firstChild; };
const picture = async blob => { const url = URL.createObjectURL(blob), im = new Image(); im.alt = ''; im.draggable = false; im._u = url; im.src = url; try { await im.decode(); } catch (_) {} if (!im.naturalWidth) { URL.revokeObjectURL(url); throw new Error('photo'); } return im; };
const drop = im => { if (im && im._u) URL.revokeObjectURL(im._u); };

/* обкладинка: фото, тінь під словами й самі слова. Розмір назви добираємо так само, як на сторінці розділу */
function face(o) {
  const A = o.ratio || .8, pic = el('div', 'cvr-pic'), node = el('div', 'cvr', pic, !o.ratio && el('i', 'cvr-veil')); let text = null, at = [50, 50, 1], im = null;
  const me = {
    node, pic,
    words(n) { const t = X.words({ title: n.title || 'Назва розділу', sub: n.sub, when: n.when }); t.classList.add('page'); if (text) text.replaceWith(t); else node.append(t); text = t; me.fit(); },
    fit() { const w = node.clientWidth, u = w / 390; if (!w || !text) return; node.style.setProperty('--u', u.toFixed(5) + 'px'); node.style.setProperty('--vw', px(w)); X.fitWords([text], u, 398 * u); node.style.setProperty('--tx', clamp(text.offsetHeight / node.clientHeight * 100, 23, 80).toFixed(1) + '%'); me.shade(); },
    // що світліше фото, то щільніша тінь під словами
    shade(z = at) { at = z; const t = im && text && X.tone(im, .8, z[0], z[1], z[2], text.offsetHeight / node.clientHeight); if (t) { node.style.setProperty('--vk', t.low); node.style.setProperty('--vt', t.top); } },
    // фото стоїть частками розміру обкладинки: вона може бути будь-якої ширини
    show(img, z) { im = img; at = z; const r = img.naturalWidth / img.naturalHeight / A, w = Math.max(1, r) * z[2] * 100, h = Math.max(1, 1 / r) * z[2] * 100, f = v => v.toFixed(3) + '%'; Object.assign(img.style, { width: f(w), height: f(h), left: f((100 - w) * z[0] / 100), top: f((100 - h) * z[1] / 100) }); if (img.parentNode !== pic) pic.replaceChildren(img); me.shade(); }
  };
  if (!o.ratio) me.words(o); return me;
}
// те, що в рамці: картинка, в якій більша сторона не довша за side. Службових даних фото (місце, модель телефона) у ній немає: вона намальована заново
function cut(im, A, [x, y, z], side = 1280) {
  const W = im.naturalWidth, H = im.naturalHeight, w = Math.min(W, H * A) / z, h = w / A, k = Math.min(1, side / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
  g.drawImage(im, (W - w) * x / 100, (H - h) * y / 100, w, h, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob(b => { c.width = c.height = 0; b ? res(b) : rej(new Error('cut')); }, 'image/jpeg', .9));
}

let live = null;
function open(o) {
  if (live) live.shut(false);
  const calm = X.calm(), cover = face(o), dim = el('div', 'cr-d'), inn = el('div', 'cr-in', dim, el('div', 'cr-f', cover.node)), area = el('div', 'cr-s', inn), strip = el('div', 'cr-p');
  const no = el('button', 'cr-x', svg('M6 6l12 12M18 6 6 18')), ok = el('button', 'cr-ok', 'Готово'), note = el('p', '', o.note || 'Рухай фото пальцем: у рамці те, що буде на обкладинці. Двома пальцями можна наблизити.'), root = el('div', o.ratio ? 'cr free' : 'cr', area, el('div', 'cr-t', no, el('b', '', o.head || 'Обкладинка'), ok), el('div', 'cr-b', note, strip)); if (o.ratio) root.style.setProperty('--ar', o.ratio.toFixed(4));
  no.type = ok.type = 'button'; no.setAttribute('aria-label', 'Скасувати'); root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Вибір обкладинки'); cover.node.append(el('i', 'cr-g')); document.body.append(root);
  const frame = cover.node, saved = document.activeElement; let path = o.path, zone = o.focus.slice(), sharp = null, back = null, w = 0, h = 0, fw = 0, fh = 0, t = { x: 0, y: 0, z: 1 }, g = null, raf = 0, last = [], seen = 0, run_ = 0, gone = false;
  const lim = z => ({ x: Math.max(0, (w * z - fw) / 2), y: Math.max(0, (h * z - fh) / 2) }), band = (v, m) => Math.abs(v) <= m ? v : Math.sign(v) * (m + (Math.abs(v) - m) * .3);
  // що зараз у рамці: x, y у відсотках, z — наближення
  const spot = () => { const z = clamp(t.z, 1, MAX), m = lim(z), x = clamp(t.x, -m.x, m.x), y = clamp(t.y, -m.y, m.y); return [r2(m.x ? (m.x - x) / (2 * m.x) * 100 : 50), r2(m.y ? (m.y - y) / (2 * m.y) * 100 : 50), r2(z)]; };
  const put = () => { if (!sharp) return; back.style.transform = sharp.style.transform = `translate3d(${px(t.x)},${px(t.y)},0) scale(${t.z.toFixed(4)})`; const n = performance.now(); if (n - seen > 140) { seen = n; cover.shade(spot()); } };
  function run(to) { cancelAnimationFrame(raf); const a = Object.assign({}, t), T = calm ? 1 : 340; let k = 0, was = 0; const f = now => { k += was ? Math.min(34, now - was) / T : 0; was = now; const e = 1 - Math.pow(1 - clamp(k), 3.5); for (const p in to) t[p] = lerp(a[p], to[p], e); if (k >= 1) seen = 0; put(); if (k < 1) raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); }
  // відпустили: фото саме стає так, щоб рамка була заповнена
  function settle(v = { x: 0, y: 0 }, at = { x: 0, y: 0 }) { const z = clamp(t.z, 1, MAX), k = z / t.z, m = lim(z); run({ z, x: clamp(at.x - (at.x - t.x) * k + v.x * .12, -m.x, m.x), y: clamp(at.y - (at.y - t.y) * k + v.y * .12, -m.y, m.y) }); }
  function lay(at) {
    if (!sharp) return; fw = frame.clientWidth; fh = frame.clientHeight; const r = sharp.naturalWidth / sharp.naturalHeight; if (r > fw / fh) { h = fh; w = h * r; } else { w = fw; h = w / r; }
    for (const im of [back, sharp]) Object.assign(im.style, { width: px(w), height: px(h), left: '50%', top: '50%', marginLeft: px(-w / 2), marginTop: px(-h / 2) });
    const m = { x: w * at[2] - fw, y: h * at[2] - fh }; t = { z: at[2], x: m.x / 2 - m.x * at[0] / 100, y: m.y / 2 - m.y * at[1] / 100 }; seen = 0; put();
  }
  async function pick(p, at) {
    const my = ++run_; path = p.path; zone = at; [...strip.children].forEach(b => b.classList.toggle('on', b._p === p)); root.classList.add('wait'); ok.disabled = true;
    let im; try { im = await picture(await o.blob(p)); } catch (_) { if (my === run_ && !gone) { root.classList.remove('wait'); note.textContent = 'Фото не завантажилося. Перевір інтернет або вибери інше.'; } return; }
    if (my !== run_ || gone) { drop(im); return; }
    const old = sharp; cancelAnimationFrame(raf); g = null; sharp = im; back = im.cloneNode(); back.draggable = false; dim.replaceChildren(back); cover.show(sharp, at); drop(old); lay(at); root.classList.remove('wait'); ok.disabled = false;
    if (!calm) for (const x of [back, sharp]) x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
  }
  async function shut(yes) {
    if (gone || (yes && ok.disabled)) return; gone = true; live = null; cancelAnimationFrame(raf); eyes.disconnect(); removeEventListener('keydown', key, true);
    if (yes) { const s = spot(); o.done(path, { x: s[0], y: s[1], z: s[2] }, sharp); } else if (o.gone) o.gone();
    if (!calm) await root.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: yes ? 'none' : 'translateY(28px)' }], { duration: 240, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {});
    root.remove(); drop(sharp); try { if (saved && saved.isConnected) saved.focus({ preventScroll: true }); } catch (_) {}
  }

  /* пальці, миша, коліщатко */
  const mid = f => { const b = frame.getBoundingClientRect(), n = Math.min(2, f.length); let x = 0, y = 0; for (let i = 0; i < n; i++) { x += f[i].clientX / n; y += f[i].clientY / n; } return { x: x - b.left - b.width / 2, y: y - b.top - b.height / 2, d: n > 1 ? Math.max(24, Math.hypot(f[0].clientX - f[1].clientX, f[0].clientY - f[1].clientY)) : 0 }; };
  function down(f) { if (!sharp) return; cancelAnimationFrame(raf); const q = mid(f); g = { n: Math.min(2, f.length), qx: (q.x - t.x) / t.z, qy: (q.y - t.y) / t.z, d: q.d, z: t.z, at: q }; last = [Object.assign({ t: performance.now() }, q)]; root.classList.add('hold'); }
  function move(f) { if (!g) return; const q = mid(f); g.at = q; last.push(Object.assign({ t: performance.now() }, q)); if (last.length > 8) last.shift(); if (g.n > 1 && q.d) { const r = g.z * q.d / g.d; t.z = r < 1 ? 1 - (1 - r) * .4 : r > MAX ? MAX * Math.pow(r / MAX, .3) : r; } const m = lim(t.z); t.x = band(q.x - g.qx * t.z, m.x); t.y = band(q.y - g.qy * t.z, m.y); cancelAnimationFrame(raf); raf = requestAnimationFrame(put); }
  function up(f) { if (!g) return; if (f.length) return down(f); const a = last[0], b = last[last.length - 1], dt = b.t - a.t, on = performance.now() - b.t < 60 && dt > 8 && g.n < 2, v = on ? { x: (b.x - a.x) / dt * 1000, y: (b.y - a.y) / dt * 1000 } : undefined, at = g.at; g = null; root.classList.remove('hold'); settle(v, at); }
  area.addEventListener('touchstart', e => { e.preventDefault(); down(e.touches); }, { passive: false }); area.addEventListener('touchmove', e => { if (e.cancelable) e.preventDefault(); if (g && Math.min(2, e.touches.length) !== g.n) down(e.touches); move(e.touches); }, { passive: false }); ['touchend', 'touchcancel'].forEach(n => area.addEventListener(n, e => up(e.touches))); area.addEventListener('gesturestart', e => e.preventDefault());
  let held = false; area.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button) return; held = true; try { area.setPointerCapture(e.pointerId); } catch (_) {} down([e]); }); area.addEventListener('pointermove', e => { if (held) move([e]); }); ['pointerup', 'pointercancel'].forEach(n => area.addEventListener(n, () => { if (held) { held = false; up([]); } }));
  area.addEventListener('wheel', e => { e.preventDefault(); if (!sharp) return; cancelAnimationFrame(raf); const q = mid([e]), z = clamp(t.z * Math.exp(-e.deltaY * .0018), 1, MAX), k = z / t.z, m = lim(z); t = { z, x: clamp(q.x - (q.x - t.x) * k, -m.x, m.x), y: clamp(q.y - (q.y - t.y) * k, -m.y, m.y) }; put(); }, { passive: false });
  const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(false); } }; addEventListener('keydown', key, true);
  no.onclick = () => shut(false); ok.onclick = () => shut(true); let was = 0; const eyes = new ResizeObserver(() => { if (frame.clientWidth === was) return; const at = was && sharp ? spot() : zone; was = frame.clientWidth; cover.fit(); lay(at); }); eyes.observe(frame);

  // стрічка фото розділу: інше фото — інша обкладинка. Маленькі копії вантажаться, коли до них догорнули
  if (o.photos.length > 1) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; io.unobserve(e.target); const b = e.target; (o.small || o.blob)(b._p).then(picture).then(im => { b.append(im); im.onload = null; }).catch(() => {}); }), { root: strip, rootMargin: '0px 200px' });
    o.photos.slice(0, STRIP).forEach((p, i) => { const b = el('button'); b.type = 'button'; b._p = p; b.setAttribute('aria-label', 'Фото ' + (i + 1)); b.onclick = () => { if (p.path !== path) pick(p, [50, 50, 1]); }; strip.append(b); io.observe(b); });
  }
  cover.fit(); const first = o.photos.find(p => p.path === path) || o.photos[0]; if (first) pick(first, first.path === o.path ? zone : [50, 50, 1]).then(() => { const b = strip.querySelector('.on'); if (b) strip.scrollLeft = b.offsetLeft - strip.clientWidth / 2 + b.offsetWidth / 2; });
  if (!calm) root.animate([{ opacity: 0, transform: 'translateY(28px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' }); no.focus({ preventScroll: true });
  return live = { shut, spot, node: root };
}

/* Вибрати фото й обрізати під відео. Вікно вибору файлів відкривається лише просто з натискання, тож викликаємо pick одразу, без чекання.
   ratio — форма відео або обіцянка форми (0 чи довго мовчить — невідома: тоді рамка має форму самого фото) */
function pick(o) {
  return new Promise(res => {
    const f = el('input'); f.type = 'file'; f.accept = 'image/*'; f.hidden = true; f.className = 'cr-file'; document.querySelectorAll('.cr-file').forEach(x => x.remove()); document.body.append(f);
    f.oncancel = () => { f.remove(); res(null); };
    f.onchange = async () => {
      const file = f.files[0]; f.remove(); if (!file) return res(null); let im, A = 0;
      try { im = await picture(file); A = Number(await Promise.race([o.ratio, new Promise(r => setTimeout(r, 2500))])) || 0; } catch (_) { if (!im) { if (o.bad) o.bad(); return res(null); } }
      A = clamp(A || im.naturalWidth / im.naturalHeight, .4, 2.6); drop(im);
      open({ ratio: A, head: o.head || 'Обкладинка відео', note: o.note || 'Рухай фото пальцем: у рамці те, що буде на відео. Двома пальцями можна наблизити.', photos: [{ path: 'own' }], path: 'own', focus: [50, 50, 1], blob: async () => file, gone: () => res(null),
        done: (_, s, sharp) => cut(sharp, A, [s.x, s.y, s.z]).then(res, () => { if (o.bad) o.bad(); res(null); }) });
    };
    f.click();
  });
}

window.CSCrop = { open, face, picture, cut, pick, on: () => !!live };
})();
