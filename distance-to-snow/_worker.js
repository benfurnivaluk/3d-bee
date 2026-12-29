/* Runs on Cloudflare Pages, for /api/* only (see _routes.json). Browsers may not load the airport
   reports from their source, so this passes the file on, fetching it at most every five minutes. */
const SOURCE = 'https://aviationweather.gov/data/cache/metars.cache.csv.gz';
const KEEP = 300;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/airports') return env.ASSETS.fetch(request);
    if (request.method !== 'GET') return new Response('Not allowed', { status: 405 });
    const key = new Request(new URL('/api/airports', url)), kept = await caches.default.match(key);
    if (kept) return kept;
    try {
      const got = await fetch(SOURCE, { headers: { 'User-Agent': 'distance-to-snow' }, signal: AbortSignal.timeout(15000) });
      if (!got.ok) throw new Error(got.status);
      // sent as plain bytes, still gzipped: the page unpacks it
      const reply = new Response(await got.arrayBuffer(), { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': `public, max-age=${KEEP}, no-transform` } });
      ctx.waitUntil(caches.default.put(key, reply.clone()));
      return reply;
    } catch {
      return new Response('The airport reports can’t be reached.', { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }
  }
};
