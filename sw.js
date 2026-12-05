const scope = new URL(self.registration.scope);
const prefix = 'kondate-shell-' + scope.pathname + ':';
const version = prefix + '67377c0cd0a0';
const shell = new Set(['./', './style.css', './app.mjs', './model.mjs', './storage.mjs', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './data/ingredients.json', './data/foods.json', './data/recipes.json']
  .map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll([...shell])));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key =>
    key.startsWith(prefix) && key !== version).map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  const navigation = event.request.mode === 'navigate';
  if (event.request.method !== 'GET' || url.origin !== scope.origin ||
      !url.pathname.startsWith(scope.pathname) || (!shell.has(url.href) && !navigation)) return;
  event.respondWith(fetch(event.request).catch(async () => {
    const cache = await caches.open(version);
    return await cache.match(navigation ? scope.href : url.href) ?? Response.error();
  }));
});
