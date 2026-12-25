/* Rozdily: /c/<номер сторінки розділу в Google Drive> — посилання, надіслані до 2.14.0. Вони відкриваються й далі, так само, як нові
   (_chapter.js). Нові посилання ведуть на /r/<код>: у них номера файлу немає. */
import { ID } from '../_codes.js';
import { base, chapter, only } from '../_chapter.js';

export async function onRequest(ctx) {
  const [id, ...rest] = [].concat(ctx.params.path || []);
  if (!id) return only(ctx.request) || ctx.env.ASSETS.fetch(ctx.request);  // /c — звичайна c.html
  if (!ID.test(id)) return only(ctx.request) || new Response('Rozdily: немає такої сторінки', { status: 404, headers: { ...base, 'content-type': 'text/plain; charset=utf-8' } });
  return chapter(ctx, id, '/c/' + id, rest);
}
