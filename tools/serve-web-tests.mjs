import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const types = {
  'index.html': 'text/html', 'app.js': 'text/javascript', 'saves.js': 'text/javascript', 'style.css': 'text/css',
  'snes_wasm.wasm': 'application/wasm', 'shionari.sfc': 'application/octet-stream', 'yonaki.sfc': 'application/octet-stream',
  'app.webmanifest': 'application/manifest+json', 'service-worker.js': 'text/javascript',
  'icon-192.png': 'image/png', 'icon-512.png': 'image/png', 'apple-touch-icon.png': 'image/png',
};

export function createWebTestServer({
  prefix = '/',
  directory = new URL('../web/dist/', import.meta.url),
  audioProbe = false,
} = {}) {
  const files = new Map(Object.entries(types).map(([name, type]) => [
    prefix + name, { file: new URL(name, directory), type },
  ]));
  files.set(prefix, files.get(prefix + 'index.html'));
  if (audioProbe) files.set(prefix + 'queued-volume-probe.js', {
    file: new URL('../web/tests/queued-volume-probe.js', import.meta.url), type: 'text/javascript',
  });
  return createServer((request, response) => {
    const entry = files.get(new URL(request.url, 'http://localhost').pathname);
    if (!entry || !['GET', 'HEAD'].includes(request.method)) { response.writeHead(404).end(); return; }
    try {
      const body = readFileSync(entry.file);
      response.writeHead(200, {
        'Content-Type': entry.type, 'Content-Length': body.length, 'Cache-Control': 'no-cache',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch { response.writeHead(500).end(); }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createWebTestServer({ audioProbe: true }).listen(Number(process.argv[2] ?? 8080), '127.0.0.1');
}
