// The build supplies RELEASE and APP_SHELL above.
const scope = self.registration.scope;
const cachePrefix = `snes-rust:app-shell:${scope}:`;
const cacheName = cachePrefix + RELEASE;
const assets = new Map(Object.entries(APP_SHELL).map(([name, integrity]) =>
  [new URL(name, scope).href, integrity]));
const entry = new URL('index.html', scope).href;

self.addEventListener('install', event => {
  // addAll commits as a batch. Integrity checks reject mixed deployments.
  const requests = Array.from(assets, ([url, integrity]) => new Request(url, {
    cache: 'reload', mode: 'same-origin', redirect: 'error', integrity,
  }));
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(requests)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(cachePrefix) && key !== cacheName)
    .map(key => caches.delete(key)))));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (event.request.mode === 'navigate') {
    url.search = '';
    if (url.href !== scope && url.href !== entry) return;
    url.href = entry;
  }
  if (!assets.has(url.href)) return;
  // Serving a missing shell asset from the network could mix releases.
  event.respondWith(caches.match(url.href, { cacheName }).then(response => response ?? Response.error()));
});
