/**
 * legacy.lumenize.com, the Mesh docs and blog as they were when they left lumenize.com. The pages
 * are the files of the `lumenize-website` Worker, untouched. Each one names lumenize.com as its own
 * address, so this Worker corrects that as it serves them, and adds a banner.
 */

const OLD = 'https://lumenize.com';
const NOW = 'https://legacy.lumenize.com';

/** Change this with anything below that changes what a page says, so no browser keeps its old copy. */
const EDITION = '-1"';

const BANNER = `<div style="background:#2b1402;color:#fff3df;padding:10px 20px;text-align:center;font-size:16px;line-height:1.4">These pages are for developers who use the Lumenize Mesh packages. <a href="${OLD}/" style="color:#f0b057;text-decoration:underline">See what Lumenize is now</a></div>`;

export default {
  async fetch(request, env) {
    const headers = new Headers(request.headers);
    const known = headers.get('If-None-Match');
    if (known?.endsWith(EDITION)) headers.set('If-None-Match', known.slice(0, -EDITION.length) + '"');
    else headers.delete('If-None-Match');
    const response = await env.OLD_SITE.fetch(new Request(request, { headers }));

    const type = response.headers.get('Content-Type') ?? '';
    const isPage = type.includes('text/html');
    // The scripts carry the address too, and write it back into the page once it loads. The feeds
    // keep theirs, since a reader app would show every post again.
    const names = isPage || type.includes('javascript') || new URL(request.url).pathname === '/sitemap.xml';

    const out = new Response(response.body, response);
    const tag = out.headers.get('ETag');
    if (tag) out.headers.set('ETag', tag.slice(0, -1) + EDITION);
    if (!names || !response.body || request.method === 'HEAD') return out;

    let text = (await response.text()).replaceAll(OLD, NOW);
    if (isPage) text = text.replace(/<body[^>]*>/, (body) => body + BANNER);
    out.headers.delete('Content-Length');
    return new Response(text, out);
  },
};
