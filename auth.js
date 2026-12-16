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

function mount(a) {
  const cloud = a.cloud, cfgOk = !!(window.CHAPTERS_CONFIG && window.CHAPTERS_CONFIG.googleClientId && !/ВСТАВ|YOUR|</i.test(window.CHAPTERS_CONFIG.googleClientId));

  function drawGate(s) {
    const busy = s.status === 'signing_in', g = a.gate; g.textContent = '';
    const btn = h('button', { class: 'gbtn', type: 'button', disabled: busy || !cfgOk, onclick: () => cloud.signIn().catch(() => {}) }, gLogo(), h('span', { text: busy ? 'Входимо…' : 'Увійти через Google' }));
    g.append(h('div', { class: 'gcard' },
      h('h2', { text: 'Архів у Google Drive' }),
      h('p', { class: 'glead', text: 'Увійди в Google, щоб бачити календар, пошук і записи, навіть коли комп’ютер вимкнено. Оригінали фото й відео лишаються на комп’ютері, тут показуються стиснуті копії.' }),
      h('p', { class: 'gnote', text: 'Застосунок бачить лише ті файли в папці «Chapters», які створив сам, а решту твого Drive не відкриває.' }),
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
    const healthy = s.status === 'ok' && s.online && s.folder !== 'missing' && !s.error && !s.pending && !s.failed;
    b.hidden = healthy;
    if (healthy) return;
    const cls = s.status === 'expired' ? 'warn' : !s.online ? 'off' : 'ok';
    const line = s.status === 'expired' ? 'Сесія Google завершилась'
      : !s.online ? 'Немає зв’язку, показую збережене'
      : s.folder === 'missing' ? 'Папку «Chapters» не знайдено'
      : `Підключено${s.email ? ': ' + s.email : ''}${s.syncedAt ? ' · оновлено о ' + hm(s.syncedAt) : ''}`;
    b.append(h('div', { class: 'brow' }, h('span', { class: 'dot ' + cls }), h('span', { class: 'btxt', text: line }),
      h('button', { class: 'link', type: 'button', text: 'Вийти', onclick: () => {
        const n = s.pending + s.failed;
        if (confirm('Вийти з Google?' + (n ? `\nНевідправлених записів: ${n}. Вони залишаться на телефоні й підуть після наступного входу.` : '') + '\nЗбережені копії календаря й фото на телефоні буде видалено.')) cloud.signOut();
      } })));
    if (s.status === 'expired') b.append(h('div', { class: 'bmsg' }, h('span', { text: 'Читати збережене можна, а нові записи чекатимуть у черзі.' }), h('button', { class: 'chip', type: 'button', text: 'Продовжити', onclick: () => cloud.resume().catch(() => {}) })));
    else if (s.error && s.status === 'ok' && s.error.code !== 'offline') b.append(h('div', { class: 'bmsg', role: 'alert' }, h('span', { text: s.error.msg })));
    if (s.pending) b.append(h('div', { class: 'bmsg' }, h('span', { text: `У черзі: ${s.pending}` }), s.online && s.status === 'ok' ? h('button', { class: 'link', type: 'button', text: 'Надіслати зараз', onclick: () => cloud.flush() }) : null));
    if (s.failed) b.append(h('div', { class: 'bmsg', role: 'alert' }, h('span', { text: `Не вдалося надіслати: ${s.failed}` }), h('button', { class: 'link', type: 'button', text: 'Повторити', onclick: () => cloud.retryFailed() })));
  }

  const draw = s => { drawGate(s); drawBar(s); };
  cloud.onChange(draw); draw(cloud.state());
}
window.CSAuth = { mount };
})();
