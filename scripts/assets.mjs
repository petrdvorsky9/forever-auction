import { readFile } from 'node:fs/promises';

const files = {
  '/': ['text/html; charset=utf-8', 'index.html'],
  '/style.css': ['text/css; charset=utf-8', 'style.css'],
  '/app.js': ['text/javascript; charset=utf-8', 'app.js'],
  '/market.js': ['text/javascript; charset=utf-8', 'market.js'],
  '/mark.svg': ['image/svg+xml', 'mark.svg'],
};

export async function loadAssets() {
  return Object.fromEntries(await Promise.all(Object.entries(files).map(async ([route, [type, file]]) => [route, [type, await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8')]])));
}
