/* Rozdily: перевірка мережі (24.12.2026).
   Розділ за посиланням не відкривався через мобільний інтернет: «не вдається знайти сервер», хоча через Wi‑Fi усе гаразд.
   Сторінка просить з кожної адреси по маленькому файлу й показує, які з них ця мережа пропускає.
   2.12.2: посилання переїхали на workers.dev, бо Vodafone не пропускає жодної адреси pages.dev. Стара адреса лишилася в уже надісланих.
   Нічого не збирає й нікуди не надсилає. */
(() => {
  const OURS = 'my.rozdily.workers.dev', OLD = 'my-chapters.pages.dev', TWIN = 'excalidraw.pages.dev', OWN = ['simpleicons.org', 'hono.dev'];
  const LIST = [
    ['Посилання на розділи', [
      [OURS, '/icons/favicon-32.png'],
      [OLD, '/icons/favicon-32.png', 'pages.dev (стара)'],
      [TWIN, '/favicon.ico']]],
    // simpleicons.org відповідає з тих самих серверів, що й стара адреса розділів: різниця лише в імені
    ['Сайти з власною адресою', [
      [OWN[0], '/icons/github.svg'],
      [OWN[1], '/favicon.ico'],
      ['www.cloudflare.com', '/favicon.ico']]],
    ['Застосунок і Google', [
      ['pavlenkodesigns.github.io', '/chapters-mobile/icons/favicon-32.png'],
      ['www.googleapis.com', '/generate_204'],
      ['lh3.googleusercontent.com', '/favicon.ico']]],
    ['Інші безкоштовні адреси', [
      ['docs.netlify.app', '/favicon.ico', 'netlify.app'],
      ['swr.vercel.app', '/favicon.ico', 'vercel.app']]]
  ];
  const WAIT = 10000;
  const $ = id => document.getElementById(id);
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

  // 'ok' — сервер відповів хоч чимось, адреса відкривається; 'no' — сервера не знайшли чи з’єднання розірвали; 'mute' — мовчить
  async function ask(url) {
    for (const mode of ['no-cors', 'cors']) {
      const stop = new AbortController(), t = setTimeout(() => stop.abort(), WAIT);
      try {
        await fetch(url + '?x=' + Math.random().toString(36).slice(2), { mode, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop.signal });
        return 'ok';
      } catch (_) { if (stop.signal.aborted) return 'mute'; } finally { clearTimeout(t); }
    }
    return 'no';
  }
  async function check(row) {
    row.el.className = 'r'; row.mark.textContent = '·'; row.time.textContent = '';
    let from = performance.now(), said = await ask(row.url);
    if (said === 'no') { await new Promise(r => setTimeout(r, 700)); from = performance.now(); said = await ask(row.url); }  // раптовий збій — не вирок
    const ok = row.ok = said === 'ok';
    row.el.className = 'r ' + (ok ? 'ok' : 'no');
    row.mark.textContent = ok ? '✓' : '✕';
    row.time.textContent = (ok ? '' : 'не відкривається · ') + ((performance.now() - from) / 1000).toFixed(1).replace('.', ',') + ' с';
  }

  const rows = [];
  for (const [title, items] of LIST) {
    const box = make('section'); box.append(make('h2', '', title));
    for (const [host, path, name] of items) {
      const el = make('div', 'r'), mark = make('i', '', '·'), time = make('em');
      el.append(mark, make('span', '', name || host), time); box.append(el);
      rows.push({ host, url: 'https://' + host + path, el, mark, time, ok: false });
    }
    $('list').append(box);
  }

  function verdict() {
    const on = h => rows.find(r => r.host === h).ok, some = list => list.some(on);
    if (rows.every(r => !r.ok)) return 'Немає зв’язку з інтернетом. Перевірте його й спробуйте ще раз.';
    if (rows.every(r => r.ok)) return 'Усе відкривається. Якщо Wi‑Fi увімкнено, вимкніть його й перевірте ще раз.';
    if (on(OURS) && !on(OLD)) return 'Посилання на розділи відкриваються. Старі, з pages.dev, у цій мережі не працюють.';
    if (on(OURS)) return 'Посилання на розділи відкриваються, але не всі інші адреси доступні.';
    if (on(OLD)) return 'Нова адреса розділів у цій мережі не відкривається, стара працює.';
    return 'Посилання на розділи в цій мережі не відкриваються.' + (some(OWN) ? ' Сайти з власною адресою працюють.' : ' Сайти з власною адресою теж.');
  }
  async function run() {
    $('again').disabled = true; $('say').textContent = 'Перевіряю адреси…';
    await Promise.all(rows.map(check));
    $('say').textContent = verdict(); $('again').disabled = false;
  }
  $('again').addEventListener('click', run);
  run();
})();
