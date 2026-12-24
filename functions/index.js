/* Chapters: головна сторінка адреси, де відкриваються розділи за посиланням (Cloudflare Pages, 24.12.2026).
   Самого застосунку за цією адресою немає: вхід у Google працює лише на його сайті. Тому показуємо коротке пояснення (404.html). */
export async function onRequest({ request, env }) {
  const r = await env.ASSETS.fetch(new URL('/404', request.url));
  return new Response(request.method === 'HEAD' ? null : await r.text(), {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=600', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex' }
  });
}
