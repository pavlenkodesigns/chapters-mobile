/* Rozdily: м’яке світло за матовими плашками (2.24.0). Скло помітне лише тоді, коли за ним щось є, тому за записами стоїть дуже розмите фото —
   те, яке зараз найближче до середини екрана. Гортаєш далі — світло повільно міняється разом із фотографіями.
   Розмиваємо самі, на крихітному малюнку (18 × 32 точки), і далі він лише лежить нерухомо за сторінкою: телефон не рахує розмиття на кожному кадрі.
   Яскравість завжди однаково невелика, тож текст на плашці читається й над снігом, і над нічним містом. Плашки — у styles.css і wide.css */
(() => {
'use strict';
// звідки брати фото й що вважати плашкою: вікно програми на комп’ютері (ui/index.html) бере цей самий файл і називає свої місця
const PLACE = document.currentScript.dataset, FROM = PLACE.from || '#timeline .cen img, #archive .cen img, #w-arch .w-e img', CARDS = PLACE.cards || '.cen, .w-e';
const SAT = 2, COOL = [30, 36, 52], MIX = .3, PAUSE = 1700;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let W = 18, H = 32, AIM = 52;  // малюнок: точок ушир і вгору, середня яскравість (0…255)
let box = null, two = [], up = 0, on = false, key = '', timer = 0, free = 0;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function build() {
  box = document.createElement('div'); box.id = 'amb'; box.setAttribute('aria-hidden', 'true');
  // лежачий екран (комп’ютер): малюнок теж лежачий, і темніший — там його видно значно більше
  const flat = innerWidth > innerHeight; [W, H, AIM] = flat ? [32, 18, 34] : [18, 32, 52]; two = [0, 1].map(() => canvas(W * 9, H * 9)); box.append(...two); document.body.prepend(box); box._flat = flat;
}
// кольори фото: насиченіші, але темні. Без фото — спокійне сіре світло згори
function colours(img) {
  const c = canvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
  if (img) { const w = img.naturalWidth, h = img.naturalHeight, k = Math.max(W / w, H / h); x.imageSmoothingQuality = 'high'; x.drawImage(img, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k); }
  else { x.fillStyle = '#17181b'; x.fillRect(0, 0, W, H); [[W * .22, H * .1, W * .72, '#4a4d57'], [W * .83, H * .69, W * .78, '#33363f']].forEach(([a, b, r, f]) => { const g = x.createRadialGradient(a, b, 0, a, b, r); g.addColorStop(0, f); g.addColorStop(1, '#17181b00'); x.fillStyle = g; x.fillRect(0, 0, W, H); }); }
  const d = x.getImageData(0, 0, W, H), p = d.data, light = i => p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11; let sum = 0;
  for (let i = 0; i < p.length; i += 4) sum += light(i);
  const k = Math.min(1.7, AIM / Math.max(8, sum / (W * H)));
  for (let i = 0; i < p.length; i += 4) { const l = light(i); for (let j = 0; j < 3; j++) { const v = Math.max(0, l + (p[i + j] - l) * SAT) * k; p[i + j] = v / (1 + v / 230) * (1 - MIX) + COOL[j] * AIM / 52 * MIX; } }  // трохи холодного: від теплих фото темрява інакше буріє
  // два проходи середнього по сусідах — справжнє м’яке розмиття
  const q = new Float32Array(p.length);
  for (let n = 0; n < 2; n++) {
    for (let y = 0; y < H; y++) for (let a = 0; a < W; a++) for (let j = 0; j < 3; j++) { let s = 0; for (let e = -2; e < 3; e++) s += p[(y * W + Math.min(W - 1, Math.max(0, a + e))) * 4 + j]; q[(y * W + a) * 4 + j] = s / 5; }
    for (let y = 0; y < H; y++) for (let a = 0; a < W; a++) for (let j = 0; j < 3; j++) { let s = 0; for (let e = -2; e < 3; e++) s += q[(Math.min(H - 1, Math.max(0, y + e)) * W + a) * 4 + j]; p[(y * W + a) * 4 + j] = s / 5; }
  }
  x.putImageData(d, 0, 0); return c;
}
function draw(img) {
  let c = colours(img); for (const [w, h] of [[W * 2, H * 2], [W * 4, H * 4]]) { const n = canvas(w, h), x = n.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, w, h); c = n; }
  const to = two[1 - up], x = to.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, to.width, to.height);
  // ледь помітне зерно: на темних переливах екран інакше малює смуги
  const d = x.getImageData(0, 0, to.width, to.height), p = d.data; for (let i = 0; i < p.length; i += 4) { const n = Math.random() * 2.4 - 1.2; p[i] += n; p[i + 1] += n; p[i + 2] += n; } x.putImageData(d, 0, 0);
  // нове світло проступає поверх старого: посередині переходу екран не темнішає
  const old = two[up]; up = 1 - up; to.style.zIndex = 2; old.style.zIndex = 1; to.style.opacity = 1;
  const a = to.animate([{ opacity: 0 }, { opacity: 1 }], { duration: key && !calm.matches ? 1500 : 500, easing: 'ease-in-out' }); a.onfinish = () => { if (two[up] === to) old.style.opacity = 0; };
}
// найближче до середини екрана фото, яке вже завантажилося
function near() {
  const mid = innerHeight * .46; let best = null, far = innerHeight * 1.4;
  for (const i of document.querySelectorAll(FROM)) {
    if (!i.naturalWidth || i.closest('.lk')) continue; const r = i.getBoundingClientRect(); if (r.width < 60) continue;
    const d = Math.abs((r.top + r.bottom) / 2 - mid) + Math.abs((r.left + r.right) / 2 - innerWidth / 2) * .25; if (d < far) { far = d; best = i; }
  }
  return best;
}
function look() {
  timer = 0; if (!on) return; const now = performance.now(); if (now < free) return soon(free - now);
  const i = near(), k = i ? i.currentSrc || i.src : key || '-'; box.classList.toggle('on', !!document.querySelector(CARDS)); if (k === key) return;
  try { draw(i); key = k; free = now + (calm.matches ? 0 : PAUSE); } catch (e) { key = k; }
}
function soon(ms = 160) { if (!timer) timer = setTimeout(look, ms); }
// show(true) — на екрані записи архіву; false — інша вкладка: світло гасне
function show(v) { if (v && !box) build(); on = !!v; if (on) soon(20); else if (box) box.classList.remove('on'); }
addEventListener('scroll', () => { if (on) soon(); }, { passive: true });
addEventListener('resize', () => { if (box && box._flat !== innerWidth > innerHeight) window.CSFrost.forget(); }, { passive: true });
document.addEventListener('load', e => { if (on && e.target.tagName === 'IMG') soon(120); }, true);
show(true);  // застосунок завжди відкривається на архіві
window.CSFrost = { show, forget() { key = ''; if (box) { box.remove(); box = null; if (on) show(true); } } };
})();
