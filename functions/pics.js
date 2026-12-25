/* Rozdily: /pics?f=<код>.<код>… — тимчасові адреси фото розділу за посиланням (2.14.0), до 40 за раз. Фото йдуть до читача прямо з
   Google, швидко й не більшими за 2048 точок, а номерів файлів у цих адресах немає. Відповідь: { u: [адреса або ''] } у тому самому
   порядку; '' — сторінка візьме це фото через /f/. Самі адреси живуть кілька годин, тому їх не зберігаємо. */
import { unseal, ready } from './_codes.js';
import { addresses, googleKey } from './_google.js';
import { base, none, only } from './_chapter.js';

export async function onRequest({ request, env }) {
  const url = new URL(request.url), no = only(request);
  if (no) return no;
  if (!ready(env)) return none(503);
  const codes = (url.searchParams.get('f') || '').split('.').filter(Boolean).slice(0, 40);
  const ids = (await Promise.all(codes.map(c => unseal(env, 'p', c)))).map(x => x ? x.id : '');
  const u = ids.some(Boolean) ? await addresses(ids, await googleKey(env, url)) : ids;
  return new Response(request.method === 'HEAD' ? null : JSON.stringify({ u }), { headers: { ...base, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}
