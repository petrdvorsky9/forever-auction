import { currentAuction, directConfigured } from './blizzard.mjs';

export function app(assets) {
  return {
    async fetch(request, env = {}) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
      const url = new URL(request.url);
      if (url.pathname === '/api/config') return Response.json({ direct: directConfigured(env) }, { headers: { 'Cache-Control': 'no-store' } });
      if (url.pathname === '/api/blizzard') return currentAuction(env, url);
      const asset = assets[url.pathname];
      if (!Array.isArray(asset)) return new Response('Stránka nebyla nalezena.', { status: 404 });
      const [type, body] = asset;
      return new Response(request.method === 'HEAD' ? null : body, {
        headers: {
          'Content-Type': type,
          'Cache-Control': 'private, no-cache',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'strict-origin-when-cross-origin',
          'Content-Security-Policy': "default-src 'self'; connect-src 'self' https://umbralmarket.com https://auctionhouse.tk.gg; img-src 'self' data: https://wow.zamimg.com https://render.worldofwarcraft.com; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'",
        },
      });
    },
  };
}
