/* Rozdily: /seal/<номер сторінки розділу в Google Drive> — код цього розділу для посилання (2.14.0). Питає застосунок у телефоні
   автора й програма на його компʼютері, коли створюють посилання. Назад, із коду в номер, тут не дізнатися нічого. */
import { ID, seal, ready } from '../_codes.js';
import { base, only } from '../_chapter.js';

export async function onRequest({ request, env, params }) {
  const [id = '', more] = [].concat(params.path || []), no = only(request);
  if (no) return no;
  // застосунок живе на іншій адресі (GitHub Pages), тому дозволяємо читати відповідь звідусіль: секрету в ній немає
  const h = { ...base, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' };
  const say = (status, o) => new Response(request.method === 'HEAD' ? null : JSON.stringify(o), { status, headers: h });
  if (!ID.test(id) || more !== undefined) return say(404, {});
  return ready(env) ? say(200, { code: await seal(env, 'c', id) }) : say(503, {});
}
