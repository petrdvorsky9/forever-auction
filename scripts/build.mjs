import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadAssets } from './assets.mjs';

const root = new URL('../', import.meta.url);
const dest = new URL('dist/server/', root);
await mkdir(dest, { recursive: true });
const assets = await loadAssets();
const server = await readFile(new URL('server/app.mjs', root), 'utf8');
const blizzard = await readFile(new URL('server/blizzard.mjs', root), 'utf8');
const bundle = `${blizzard}\n${server.replace(/^import .*?\n/, '')}\nexport default app(${JSON.stringify(assets)});\n`;
await writeFile(new URL('index.js', dest), bundle);
