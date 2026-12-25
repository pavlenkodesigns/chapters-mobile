/* Rozdily: /r/<код розділу> — розділ за посиланням (2.14.0). Що за кодом і чому — у _codes.js, сам розділ — у _chapter.js. */
import { unseal, ready } from '../_codes.js';
import { chapter } from '../_chapter.js';

export async function onRequest(ctx) {
  const [code = '', ...rest] = [].concat(ctx.params.path || []);
  const x = ready(ctx.env) ? await unseal(ctx.env, 'c', code) : null;
  return chapter(ctx, x ? x.id : '', '/r/' + encodeURIComponent(code), rest);
}
