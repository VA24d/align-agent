// Serves web/dist at /align-agent/, compressing as a static host would. For local use and the tests.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const dist = fileURLToPath(new URL('dist', import.meta.url));
const port = Number(process.env.PORT ?? 4740);
const base = '/align-agent/';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.zip': 'application/zip',
  '.gz': 'application/gzip',
};
const compressed = new Set(['.html', '.css', '.js', '.mjs', '.json', '.txt']);

createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  if (path === base.slice(0, -1)) return response.writeHead(301, { Location: base }).end();
  const file = normalize(join(dist, path.slice(base.length) || 'index.html'));
  if (!path.startsWith(base) || !file.startsWith(dist + sep)) return response.writeHead(404).end();
  try {
    let body = await readFile(file);
    const extension = extname(file);
    const headers = { 'Content-Type': types[extension] ?? 'application/octet-stream' };
    if (compressed.has(extension) && /\bgzip\b/.test(request.headers['accept-encoding'] ?? '')) {
      body = gzipSync(body);
      headers['Content-Encoding'] = 'gzip';
    }
    headers['Content-Length'] = body.length;
    response.writeHead(200, headers).end(body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}${base}`));
