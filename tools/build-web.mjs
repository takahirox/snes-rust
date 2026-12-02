import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const webFiles = [
  'index.html', 'app.js', 'saves.js', 'style.css', 'app.webmanifest',
  'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
];
const demoFiles = ['shionari.sfc', 'yonaki.sfc'];
const wasmFile = 'snes_wasm.wasm';
const shellFiles = [...webFiles, ...demoFiles, wasmFile].sort();

export function buildServiceWorker(dist) {
  const shell = JSON.stringify(Object.fromEntries(shellFiles.map(name => [
    name, `sha256-${createHash('sha256').update(readFileSync(resolve(dist, name))).digest('base64')}`,
  ])), null, 2);
  const worker = readFileSync(resolve(root, 'web/service-worker.js'), 'utf8');
  const release = createHash('sha256').update(shell).update(worker).digest('hex');
  writeFileSync(resolve(dist, 'service-worker.js'),
    `const RELEASE = ${JSON.stringify(release)};\nconst APP_SHELL = ${shell};\n\n${worker}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  execFileSync('cargo', ['build', '--release', '-p', 'snes-wasm', '--target', 'wasm32-unknown-unknown', '--locked'], { cwd: root, stdio: 'inherit' });
  const dist = resolve(root, 'web/dist');
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist);
  for (const name of webFiles) copyFileSync(resolve(root, 'web', name), resolve(dist, name));
  copyFileSync(resolve(root, 'target/wasm32-unknown-unknown/release', wasmFile), resolve(dist, wasmFile));
  for (const name of demoFiles) copyFileSync(resolve(root, 'demos', name), resolve(dist, name));
  buildServiceWorker(dist);
  console.log('Built web/dist; serve it over HTTP.');
}
