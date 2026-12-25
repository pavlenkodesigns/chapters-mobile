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

function mount(a) {
  const cloud = a.cloud, cfgOk = !!(window.CHAPTERS_CONFIG && window.CHAPTERS_CONFIG.googleClientId && !/ВСТАВ|YOUR|</i.test(window.CHAPTERS_CONFIG.googleClientId));

  function drawGate(s) {
    const busy = s.status === 'signing_in', g = a.gate; g.textContent = '';
    const btn = h('button', { class: 'gbtn', type: 'button', disabled: busy || !cfgOk, onclick: () => cloud.signIn().catch(() => {}) }, gLogo(), h('span', { text: busy ? 'Входимо…' : 'Увійти через Google' }));
    g.append(h('div', { class: 'gcard' },
      h('h2', { text: 'Архів у Google Drive' }),
      h('p', { class: 'glead', text: 'Увійди через Google — і можна починати. Записи, фото й відео зберігатимуться у твоєму Google Drive, у папці «Rozdily».' }),
      h('p', { class: 'gnote', text: 'Застосунок бачить лише ті файли в папці «Rozdily», які створив сам, а решту твого Drive не відкриває.' }),
      btn,
      !cfgOk ? h('p', { class: 'gerr', role: 'alert', text: 'Не вказано Google Client ID. Відкрий config.js і встав його.' }) : null,
      s.error && !busy ? h('p', { class: 'gerr', role: 'alert', text: s.error.msg }) : null,
      s.error && (s.error.code === 'popup' || s.error.code === 'closed' || s.error.code === 'gis') && cfgOk ? h('button', { class: 'glink', type: 'button', text: 'Не відкривається? Спробувати інакше', onclick: () => cloud.signIn({ mode: 'redirect' }).catch(() => {}) }) : null,
      !s.online ? h('p', { class: 'gnote', text: 'Немає інтернету: для входу потрібен зв’язок.' }) : null,
      h('p', { class: 'gfoot' }, h('a', { href: 'privacy.html', text: 'Політика конфіденційності' }))
    ));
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
      const p = Math.floor(q.sent / q.total * 100);
      b.append(h('div', { class: 'bmsg bsend' }, h('span', { text: `Надсилаю в Google Drive: ${p}%` }), h('span', { class: 'bnum', text: `${mb(q.sent)} з ${mb(q.total)} МБ` }),
        h('progress', { class: 'bprog', max: '100', value: String(p), 'aria-label': 'Надіслано' }),
        h('span', { class: 'bhint', text: 'Не закривайте й не згортайте Rozdily, поки не буде 100%.' + (s.pending > 1 ? ` У\u00a0черзі\u00a0ще:\u00a0${s.pending - 1}.` : '') })));
    } else if (s.pending) b.append(h('div', { class: 'bmsg' }, h('span', { text: `У черзі: ${s.pending}` }), s.online && s.status === 'ok' ? h('button', { class: 'link', type: 'button', text: 'Надіслати зараз', onclick: () => cloud.flush() }) : null));
    if (s.failed) b.append(h('div', { class: 'bmsg', role: 'alert' }, h('span', { text: `Не вдалося надіслати: ${s.failed}` }), h('button', { class: 'link', type: 'button', text: 'Повторити', onclick: () => cloud.retryFailed() })));
  }

  const draw = s => { drawGate(s); drawBar(s); };
  cloud.onChange(draw); draw(cloud.state());
}
window.CSAuth = { mount };
})();
