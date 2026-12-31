/* Rozdily: коди замість номерів файлів Google Drive (помічник посилань на Cloudflare Pages, 2.14.0, 25.12.2026).

   Навіщо. До 2.14.0 у посиланні стояв номер файлу в Google Drive автора. За номером Google називає кожному, хто вміє спитати,
   власника файлу: імʼя, пошту й фото акаунта. Тепер у посиланні й на сторінці розділу замість номерів — коди, а відкрити код може
   лише помічник. Секрет, яким він це робить (LINK_SECRET), лежить тільки в налаштуваннях проєкту my-chapters у Cloudflare: у файлах
   сайту його немає і бути не повинно. Змінити чи загубити секрет — і всі надіслані посилання перестануть відкриватися.

   Код — це літера й 43 знаки: c — розділ, p — картинка, v — відео, a — голосове, d — документ PDF (2.23.0). Той самий файл завжди має той самий код, тому нічого
   записувати не треба. Усередині: 8 байтів підпису (HMAC-SHA-256 від літери й номера) і зашифрований номер (AES-CTR, лічильник — той
   самий підпис; цей порядок зветься SIV). Зміненого чи вигаданого коду помічник не прийме: підпис не зійдеться.
   Звичайний номер Google — «1» і ще 32 знаки, вони точно вкладаються у 24 байти. Номер іншого вигляду шифруємо як текст,
   тоді літера велика. */

export const ID = /^[A-Za-z0-9_-]{10,200}$/;             // номер файлу в Google Drive
const CODE = /^([cpvadCPVAD])([A-Za-z0-9_-]{24,280})$/;
const USUAL = /^1[A-Za-z0-9_-]{32}$/;
const te = new TextEncoder(), td = new TextDecoder();
const pack = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unpack = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

const secret = env => { const s = String((env && env.LINK_SECRET) || '').trim(); return s.length >= 24 ? s : ''; };
export const ready = env => !!secret(env);               // чи вставлено секрет у налаштування

let K = null;                                            // ключі рахуємо один раз на весь час життя помічника
async function keys(env) {
  const s = secret(env);
  if (!s) throw new Error('no secret');
  if (K && K.s === s) return K;
  const raw = what => crypto.subtle.digest('SHA-256', te.encode(`Rozdily link ${what}\n${s}`));
  const mac = await crypto.subtle.importKey('raw', await raw('mac'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const enc = await crypto.subtle.importKey('raw', await raw('code'), 'AES-CTR', false, ['encrypt', 'decrypt']);
  return (K = { s, mac, enc });
}
const sign = async (k, text) => new Uint8Array(await crypto.subtle.sign('HMAC', k.mac, te.encode(text))).subarray(0, 8);
const ctr = tag => { const counter = new Uint8Array(16); counter.set(tag); return { name: 'AES-CTR', counter, length: 64 }; };

// номер файлу → код. kind — що це за файл: c, p, v, a чи d
export async function seal(env, kind, id) {
  const k = await keys(env), usual = USUAL.test(id), mark = usual ? kind : kind.toUpperCase();
  const tag = await sign(k, mark + id), body = new Uint8Array(await crypto.subtle.encrypt(ctr(tag), k.enc, usual ? unpack(id.slice(1)) : te.encode(id)));
  const all = new Uint8Array(8 + body.length); all.set(tag); all.set(body, 8);
  return mark + pack(all);
}

// код → { kind, id } або null, якщо код чужий, змінений чи не того виду. kinds — які види тут приймаємо, наприклад 'pva'
export async function unseal(env, kinds, code) {
  const m = CODE.exec(code || '');
  if (!m || !kinds.includes(m[1].toLowerCase())) return null;
  const k = await keys(env), usual = m[1] === m[1].toLowerCase();
  let all; try { all = unpack(m[2]); } catch (_) { return null; }
  if (all.length < 9 || (usual && all.length !== 32)) return null;
  const tag = all.subarray(0, 8), body = new Uint8Array(await crypto.subtle.decrypt(ctr(tag), k.enc, all.subarray(8)));
  const id = usual ? '1' + pack(body) : td.decode(body), want = ID.test(id) ? await sign(k, m[1] + id) : null;
  let bad = want ? 0 : 1;
  for (let i = 0; i < 8; i++) bad |= (want ? want[i] : 0) ^ tag[i];
  return bad ? null : { kind: m[1].toLowerCase(), id };
}
