/* Rozdily: /f/<код файлу> — відео, голосове, фото чи документ PDF розділу за посиланням (2.14.0, документи — 2.23.0). Беремо файл у Google Drive автора й одразу
   передаємо читачеві, частинами, як їх просить плеєр (Range). Нічого не зберігаємо. Номер файлу, його імʼя й решту відповіді Google
   читач не бачить. Фото сторінка звичайно бере прямо з Google за тимчасовою адресою (functions/pics.js), сюди приходить, коли там
   не вийшло. HEAD — чи є файл: так сторінка дізнається, чому він не відкрився. */
import { unseal, ready } from '../_codes.js';
import { addresses, googleKey, info, isPage, load, refusal } from '../_google.js';
import { base, none, only } from '../_chapter.js';

// види файлів, які віддаємо. Решту (сторінки, картинки з кодом) — ні: за нашою адресою не має відкриватися нічого стороннього
const OK = { p: /^image\/(jpeg|png|webp|gif|avif|bmp|hei[cf])$/, v: /^video\//, a: /^(audio\/|video\/(mp4|webm|ogg|3gpp)|application\/ogg)/, d: /^application\/pdf$/ };
const GUESS = { v: 'video/mp4', a: 'audio/mp4' };  // старі голосові Drive віддає як «невідомий файл»: справжній вид сторінка знає з розділу

async function photo(id, key) {
  const [u] = await addresses([id], key);
  if (u) { try { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); if (r.ok && !isPage(r)) return r; } catch (_) {} }
  return load(id, key);
}

export async function onRequest({ request, env, params }) {
  const url = new URL(request.url), [code, more] = [].concat(params.path || []), no = only(request);
  if (no) return no;
  if (!ready(env)) return none(503);
  const x = more === undefined ? await unseal(env, 'pvad', code) : null;
  if (!x) return none();
  const key = await googleKey(env, url);
  if (request.method === 'HEAD') { const r = await info(x.id, 'id', key); return none(r && r.ok ? 200 : await refusal(r)); }
  const range = request.headers.get('range') || '', part = x.kind !== 'p' && /^bytes=(\d+-\d*|-\d+)$/.test(range) ? range : '';
  const r = x.kind === 'p' ? await photo(x.id, key) : await load(x.id, key, part);
  if (r && r.status === 416) {  // просять частину за кінцем файлу: кажемо лише, який він завдовжки
    try { r.body.cancel(); } catch (_) {}
    return new Response(null, { status: 416, headers: { ...base, 'cache-control': 'no-store', 'content-range': r.headers.get('content-range') || 'bytes */*' } });
  }
  if (!r || !r.ok || isPage(r)) return none(await refusal(r));
  let type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(), guess = false;
  if (!OK[x.kind].test(type)) {
    if (!GUESS[x.kind] || !/^(|application\/octet-stream|binary\/octet-stream)$/.test(type)) { try { r.body.cancel(); } catch (_) {} return none(415); }
    type = GUESS[x.kind]; guess = true;
  }
  const h = new Headers({ ...base, 'content-type': type, 'cache-control': 'private, max-age=86400', 'cross-origin-resource-policy': 'same-origin' });
  for (const n of ['content-length', 'content-range']) if (r.headers.has(n)) h.set(n, r.headers.get(n));
  if (x.kind !== 'p') h.set('accept-ranges', 'bytes');  // плеєр може просити будь-яку частину
  if (guess) h.set('x-chapters', 'guess');
  if (x.kind === 'd') h.set('content-disposition', 'attachment; filename="document.pdf"');  // документ показує сторінка розділу; сама адреса його лише зберігає
  return new Response(r.body, { status: r.status, headers: h });
}
