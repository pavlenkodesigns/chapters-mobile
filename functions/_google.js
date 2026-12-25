/* Rozdily: як помічник посилань питає Google Drive (Cloudflare Pages, 2.14.0; досі — усередині functions/c).

   Читаємо ключем Google для сайту: він бачить лише файли, які автор відкрив «усім, у кого є посилання». Автор закрив доступ —
   Google відповідає, що файлу немає. Нічого не зберігаємо й не записуємо. Ключ беремо з налаштувань проєкту (GOOGLE_KEY), а поки
   його там немає — з config.js сайту. */

const SITE = 'https://pavlenkodesigns.github.io/';   // сайт, для якого створено ключ Google: без цієї адреси він не відповідає
const API = 'https://www.googleapis.com/drive/v3/files/';           // відомості про файл
const LOAD = 'https://www.googleapis.com/download/drive/v3/files/'; // сам файл: на цій адресі Google не рахує завантажень (2.11.3)
const MANY = 'https://www.googleapis.com/batch/drive/v3';           // відомості про кілька файлів одним запитом (до 100)
const HEADERS_MS = 8000;                                             // довше на початок відповіді не чекаємо

export const isPage = r => /^text\/html/i.test(r.headers.get('content-type') || '');  // сторінка замість файлу — це відмова
const drop = r => { try { if (r && r.body) r.body.cancel().catch(() => {}); } catch (_) {} };  // відповідь, яка вже не потрібна

let KEY = '';
export async function googleKey(env, url) {
  if (env.GOOGLE_KEY) return String(env.GOOGLE_KEY).trim();
  if (!KEY) {
    const r = await env.ASSETS.fetch(new URL('/config.js', url)), m = r.ok && /googleApiKey:\s*'([A-Za-z0-9_-]{20,80})'/.exec(await r.text());
    KEY = m ? m[1] : '';
  }
  return KEY;
}

// відомості про файл: коротке очікування й одна повторна спроба, щоб месенджер не пішов без превʼю через випадковий збій
export async function info(id, fields, key) {
  let last = null;
  for (let n = 0; n < 2; n++) {
    try {
      const r = await fetch(`${API}${encodeURIComponent(id)}?fields=${fields}&key=${key}`, { headers: { Referer: SITE }, signal: AbortSignal.timeout(4000) });
      if (r.ok || r.status === 404) return r;
      drop(last); last = r;
    } catch (_) { last = null; }
  }
  return last;
}

// сам файл (range — лише його частина). Спершу адреса для завантажень, не вийшло — звичайна. Чекаємо тільки на початок відповіді:
// саме відео може йти довго. Повертає відповідь Google (хорошу чи з відмовою) або null, якщо він не відповів
export async function load(id, key, range) {
  let last = null;
  for (const from of [LOAD, API]) {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), HEADERS_MS);
    try {
      const r = await fetch(`${from}${encodeURIComponent(id)}?alt=media&key=${key}`, { headers: range ? { Referer: SITE, Range: range } : { Referer: SITE }, signal: stop.signal });
      if ((r.ok || r.status === 416) && !isPage(r) || r.status === 404) return r;
      drop(last); last = r;
    } catch (_) {} finally { clearTimeout(t); }
  }
  return last;
}

// чому Google не віддав файл, одним числом: 404 — файлу немає або доступ закрито, 429 — обмежив запити, 502 — інше.
// Пояснень самого Google читачеві не передаємо: у них буває номер файлу
export async function refusal(r) {
  if (!r) return 502;
  if (r.status === 404) { drop(r); return 404; }
  const page = isPage(r); let t = ''; try { t = (await r.text()).slice(0, 4000); } catch (_) {}
  return page || r.status === 429 || /rateLimit|quota/i.test(t) ? 429 : 502;
}

/* Тимчасові адреси фото. Google дає для картинки адресу, у якій немає номера файлу; вона живе кілька годин. За нею фото приходить
   прямо з Google, не більшим за 2048 точок. Питаємо одним запитом про всі одразу. '' — такої адреси немає (файл не картинка, доступ
   закрито або Google не відповів): тоді фото йде через нас (functions/f) */
const PIC = /^https:\/\/lh[3-6]\.googleusercontent\.com\/[A-Za-z0-9_\/.-]+=s\d+$/;
export async function addresses(ids, key) {
  const ask = [...new Set(ids.filter(Boolean))], got = new Map(), sep = 'rozdily_pics';
  if (!ask.length) return ids.map(() => '');
  const body = ask.map((id, i) => `--${sep}\r\nContent-Type: application/http\r\nContent-ID: <n${i}>\r\n\r\nGET /drive/v3/files/${encodeURIComponent(id)}?fields=thumbnailLink&key=${key}\r\n\r\n`).join('') + `--${sep}--`;
  try {
    const r = await fetch(MANY, { method: 'POST', headers: { Referer: SITE, 'content-type': 'multipart/mixed; boundary=' + sep }, body, signal: AbortSignal.timeout(HEADERS_MS) });
    if (r.ok) for (const part of (await r.text()).split(/^--batch_/m)) {
      const n = /Content-ID:\s*<response-n(\d+)>/i.exec(part), a = part.indexOf('{'), z = part.lastIndexOf('}');
      let u = ''; try { u = String(JSON.parse(part.slice(a, z + 1)).thumbnailLink || ''); } catch (_) {}
      const id = n && ask[+n[1]];
      if (id && PIC.test(u) && !u.includes(id)) got.set(id, u.replace(/=s\d+$/, '=s2048'));
    } else drop(r);
  } catch (_) {}
  return ids.map(id => got.get(id) || '');
}
