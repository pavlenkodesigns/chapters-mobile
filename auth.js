/* Екран входу через Google і рядок стану підключення. Нічого не знає про Drive: працює лише через провайдера.
   CSAuth.mount({cloud, gate, bar}): gate — контейнер екрана входу, bar — рядок стану (показується після входу). */
(function () {
'use strict';
const h = (tag, props, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e[k] = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  kids.flat().forEach(c => c != null && e.append(c)); return e;
};
const NS = 'http://www.w3.org/2000/svg';
function gLogo() {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 48 48'); s.setAttribute('width', '20'); s.setAttribute('height', '20'); s.setAttribute('aria-hidden', 'true');
  [['#EA4335', 'M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z'],
   ['#4285F4', 'M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z'],
   ['#FBBC05', 'M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z'],
   ['#34A853', 'M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z']]
    .forEach(([c, d]) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('fill', c); p.setAttribute('d', d); s.append(p); });
  return s;
}
const hm = t => t ? new Date(t).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' }) : '';
const mb = b => (b / 1e6 < 10 ? (b / 1e6).toFixed(1).replace('.', ',') : Math.round(b / 1e6));  // мегабайти для рядка «Надсилаю»

// Застосунок відкрили у вікні всередині іншого (посилання з Telegram, Instagram…): повертає його назву, 'other' або ''.
// Ознаки — з відкритої бібліотеки inapp-spy; Telegram у назві браузера себе не видає, лише цими об’єктами
function inApp() {
  if (navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)) return '';
  const u = navigator.userAgent;
  if ('TelegramWebview' in window || 'TelegramWebviewProxy' in window || 'TelegramWebviewProxyProto' in window) return 'Telegram';
  for (const [r, n] of [[/\bInstagram/, 'Instagram'], [/\bBarcelona/, 'Threads'], [/\bFB[\w_]+\/|\bFBAN|FB_IAB|\bFacebook/, 'Facebook'], [/musical_ly|Bytedance/i, 'TikTok'], [/\b(WAiOS|WA4A)\//, 'WhatsApp']]) if (r.test(u)) return n;
  return /(iPhone|iPod|iPad)(?!.*Safari\/)/.test(u) || /Android.*wv\)/.test(u) ? 'other' : '';
}

function mount(a) {
  const cloud = a.cloud, cfgOk = !!(window.CHAPTERS_CONFIG && window.CHAPTERS_CONFIG.googleClientId && !/ВСТАВ|YOUR|</i.test(window.CHAPTERS_CONFIG.googleClientId));

  /* Перший екран нової людини (2.15.0, макет «Понятный старт 25.12.2026»): що це за застосунок і одна кнопка. Нижнє меню та «+»
     з’являються після входу (клас hello на body, app.js). Будуємо один раз, далі міняємо лише напис на кнопці й повідомлення */
  const WHY = [
    ['<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>', 'Зберігай моменти', 'Фото, відео, голос або кілька слів'],
    ['<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>', 'Повертайся до будь-якого дня', 'Усе саме складається за датами'],
    ['<rect x="3" y="7.5" width="13" height="13.5" rx="3.2"/><path d="M8.5 3H17a4 4 0 0 1 4 4v9.5"/>', 'Збирай розділи й ділися', 'Відпустка, місяць або цілий рік']
  ];
  const ic = p => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`; return t.content.firstChild; };
  const app = inApp();
  let el = null;
  function buildGate() {
    const e = { lab: h('span'), err: h('p', { class: 'gerr', role: 'alert', hidden: true }), off: h('p', { class: 'gnote', hidden: true, text: 'Немає інтернету: для входу потрібен зв’язок.' }) };
    e.btn = h('button', { class: 'gbtn', type: 'button', onclick: () => cloud.signIn().catch(() => {}) }, gLogo(), e.lab);
    e.other = h('button', { class: 'glink', type: 'button', hidden: true, text: 'Не відкривається? Спробувати інакше', onclick: () => cloud.signIn({ mode: 'redirect' }).catch(() => {}) });
    // вікно всередині Telegram, Instagram тощо: Google там увійти не дає, тож спершу пропонуємо звичайний браузер
    let out = null;
    if (app) {
      const where = /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'Safari' : 'Chrome', url = location.origin + location.pathname.replace(/index\.html$/, '');
      const copy = h('button', { class: 'gbtn', type: 'button', text: 'Скопіювати адресу' });
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(url); copy.textContent = `Скопійовано. Встав її в ${where}`; }
        catch (x) { adr.hidden = false; const r = document.createRange(); r.selectNodeContents(adr); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
      };
      const adr = h('p', { class: 'hello-url', hidden: true, text: url });
      out = h('div', { class: 'hello-out' }, h('p', { text: `Це вікно відкрите всередині ${app === 'other' ? 'іншого застосунку' : app}, і Google може не дати тут увійти. Відкрий Rozdily у ${where}.` }), copy, adr);
      e.btn.classList.add('second');
    }
    a.gate.textContent = '';
    a.gate.append(h('div', { class: app ? 'hello-box hello-in' : 'hello-box' },
      h('img', { class: 'hello-logo', src: 'icons/icon-192.png?v=89', width: '84', height: '84', alt: '' }),
      h('h2', { text: 'Rozdily' }),
      h('p', { class: 'hello-tag', text: 'Твоє життя, розділ за розділом' }),
      h('ul', { class: 'hello-why' }, WHY.map(([p, t, d]) => h('li', {}, ic(p), h('div', {}, h('b', { text: t }), h('small', { text: d }))))),
      h('button', { id: 'how', class: 'hello-how', type: 'button', onclick: () => a.how() }, h('i', { class: 'q', 'aria-hidden': 'true', text: '?' }), h('span', { text: 'Як це працює' })),  // інструкція до входу (2.28.0)
      h('div', { class: 'hello-foot' }, out, e.err, e.btn, e.other, e.off,
        h('p', { class: 'gnote', text: 'Усе зберігається у твоєму Google Drive. Інших твоїх файлів Rozdily не бачить.' }),
        h('p', { class: 'gfoot' }, h('a', { href: 'privacy.html', text: 'Політика конфіденційності' })))));
    return e;
  }
  function drawGate(s) {
    if (!el) el = buildGate();
    const busy = s.status === 'signing_in', err = !cfgOk ? 'Не вказано Google Client ID. Відкрий config.js і встав його.' : s.error && !busy ? s.error.msg : '';
    el.btn.disabled = busy || !cfgOk;
    el.lab.textContent = busy ? 'Входимо…' : 'Увійти через Google';
    el.err.textContent = err; el.err.hidden = !err;
    el.other.hidden = !(cfgOk && !busy && s.error && /^(popup|closed|gis)$/.test(s.error.code));
    el.off.hidden = !!s.online;
  }

  function drawBar(s) {
    const b = a.bar; b.textContent = '';
    const needWarn = !s.online || s.folder === 'missing' || (s.error && s.status === 'ok' && s.error.code !== 'offline');
    if (!needWarn && !s.pending && !s.failed) return;
    if (!s.online) b.append(h('div', { class: 'bmsg' }, h('span', { text: 'Немає зв’язку, показую збережене.' })));
    else if (s.folder === 'missing') b.append(h('div', { class: 'bmsg', role: 'alert' }, h('span', { text: 'Папку Rozdily у Google Drive не знайдено.' })));
    else if (s.error && s.status === 'ok' && s.error.code !== 'offline') b.append(h('div', { class: 'bmsg', role: 'alert' }, h('span', { text: s.error.msg })));
    // великі файли йдуть хвилинами: показуємо, скільки вже в Google Drive (2.13.1). На iPhone у фоні відправка стає на паузу
    const q = s.sending && s.sending.total > 4e6 ? s.sending : null;
    if (q) {
      // файли вже в Google Drive, а легка копія довгого відео ще робиться (2.19.0)
      // make: ще нічого не надсилаємо, пристрій робить хорошу копію завеликого відео; whole: вона не вийшла, тож іде оригінал (2.25.0)
      const lite = q.lite != null, make = q.make != null, p = Math.floor((lite ? q.lite : make ? q.make : q.sent / q.total) * 100), more = s.pending > 1 ? ` У\u00a0черзі\u00a0ще:\u00a0${s.pending - 1}.` : '';
      b.append(h('div', { class: 'bmsg bsend' }, h('span', { text: lite ? `Готую легку копію відео: ${p}%` : make ? `Готую копію відео: ${p}%` : `Надсилаю в Google Drive: ${p}%` }), h('span', { class: 'bnum', text: lite || make ? '' : `${mb(q.sent)} з ${mb(q.total)} МБ` }),
        h('progress', { class: 'bprog', max: '100', value: String(p), 'aria-label': lite || make ? 'Готово' : 'Надіслано' }),
        h('span', { class: 'bhint', text: (lite ? 'Саме відео вже в Google Drive. З легкою копією воно відкриватиметься швидко, тож ще трохи не згортай Rozdily.' : make ? 'Щойно вона буде готова, надішлю її в Google Drive. Не згортай Rozdily і не блокуй екран.' : (q.whole ? 'Копія відео не вийшла, тож надсилаю оригінал. ' : '') + 'Не закривай і не згортай Rozdily, поки не буде 100%.') + more })));
    } else if (s.pending) b.append(h('div', { class: 'bmsg' }, h('span', { text: `У черзі: ${s.pending}` }), s.online && s.status === 'ok' ? h('button', { class: 'link', type: 'button', text: 'Надіслати зараз', onclick: () => cloud.flush() }) : null));
    if (s.failed) b.append(h('div', { class: 'bmsg', role: 'alert' }, h('span', { text: `Не вдалося надіслати: ${s.failed}` }), h('button', { class: 'link', type: 'button', text: 'Повторити', onclick: () => cloud.retryFailed() })));
  }

  const draw = s => { drawGate(s); drawBar(s); };
  cloud.onChange(draw); draw(cloud.state());
}
window.CSAuth = { mount, inApp };
})();
