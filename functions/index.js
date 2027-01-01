/* Rozdily: головна сторінка адрес на Cloudflare Pages (24.12.2026; тестова версія — 2.29.0, 01.01.2027).

   my-chapters.pages.dev і my.rozdily.workers.dev показують лише розділи за посиланням. Самого застосунку тут немає: вхід у Google працює
   тільки на його сайті. Тому на головній — коротке пояснення (404.html).

   test.my-chapters.pages.dev і test.rozdily.workers.dev — тестова версія застосунку, гілка test на GitHub. Файли ті самі, що й у людей,
   іншими є лише назва та значок: на екрані телефона її не сплутати з основною. Решту (папка в Google Drive, посилання, позначка) вирішує
   config.js. */
const TEST = [
  ['href="manifest.webmanifest"', 'href="test.webmanifest"'],
  ['href="icons/apple-touch-icon.png', 'href="icons/test-apple-touch-icon.png'],
  ['href="icons/favicon-32.png', 'href="icons/test-favicon-32.png'],
  ['name="apple-mobile-web-app-title" content="Rozdily"', 'name="apple-mobile-web-app-title" content="Rozdily тест"'],
  ['<title>Rozdily</title>', '<title>Rozdily тест</title>'],
  ['src="icons/qr.png', 'src="icons/test-qr.png']
];

export async function onRequest({ request, env }) {
  const url = new URL(request.url), test = /^test\./.test(url.hostname);
  const r = await env.ASSETS.fetch(new URL(test ? '/' : '/404', url)); let html = await r.text();
  if (test) for (const [a, b] of TEST) html = html.replace(a, b);
  return new Response(request.method === 'HEAD' ? null : html, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': test ? 'no-cache' : 'public, max-age=600', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex' }
  });
}
