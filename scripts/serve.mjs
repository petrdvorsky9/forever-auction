import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { loadAssets } from './assets.mjs';
import { app } from '../server/app.mjs';

try { process.loadEnvFile(); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const onRender = process.env.RENDER === 'true';
const password = process.env.APP_ACCESS_PASSWORD;
if (onRender && !password) throw new Error('APP_ACCESS_PASSWORD is required on Render.');

const port = Number(process.env.PORT ?? (onRender ? 10000 : 4173));
const host = onRender ? '0.0.0.0' : '127.0.0.1';
const origin = `http://${host}:${port}`;
const digest = (value) => createHash('sha256').update(value).digest();
const expected = password ? digest(`auction:${password}`) : null;
const handler = app(await loadAssets());

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, origin);
    if (url.pathname === '/healthz' && (request.method === 'GET' || request.method === 'HEAD')) {
      response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
      return;
    }
    if (expected) {
      const basic = request.headers.authorization?.match(/^Basic ([A-Za-z0-9+/]+={0,2})$/i);
      const valid = basic && timingSafeEqual(digest(Buffer.from(basic[1], 'base64')), expected);
      if (!valid) {
        response.writeHead(401, {
          'WWW-Authenticate': 'Basic realm="Forever Auction", charset="UTF-8"',
          'Cache-Control': 'no-store',
        }).end('Forever Auction');
        return;
      }
    }
    const result = await handler.fetch(new Request(url, { method: request.method, headers: request.headers }), process.env);
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    response.writeHead(500).end('Chyba serveru');
  }
}).listen(port, host, function ready() {
  console.log(`Forever Auction: http://${host}:${this.address().port}`);
});
