const scope = new URL(self.registration.scope);
const prefix = 'kondate-shell-' + scope.pathname + ':';
const version = prefix + '8a07d7c5f7ca';
const shell = new Set(['./', './config.js', './style.css', './app.mjs', './model.mjs', './storage.mjs', './shelf.mjs', './photo.mjs', './feedback.mjs', './usage.mjs', './legal.mjs', './account.mjs', './manual.mjs', './family-recipes.mjs', './favorites.mjs', './allergy-settings.mjs', './raw-foods.mjs', './recipe-amounts.mjs', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './data/ingredients.json', './data/foods.json', './data/recipes.json', './data/retired-recipe-ids.json', './data/recipe-measures.json',
  './data/shelf-life.json', './data/asset-sources.json', './data/ingredient-categories.json', "./art/apple.svg", "./art/banana.svg", "./art/bean.svg", "./art/bell-pepper.svg", "./art/bread.svg", "./art/broccoli.svg", "./art/can.svg", "./art/cheese.svg", "./art/corn.svg", "./art/cucumber.svg", "./art/daikon.svg", "./art/dairy.svg", "./art/dry-goods.svg", "./art/edible-mushrooms.svg", "./art/egg.svg", "./art/eggplant.svg", "./art/fish.svg", "./art/fruit.svg", "./art/garlic.svg", "./art/ginger.svg", "./art/grain.svg", "./art/leaf.svg", "./art/mandarin.svg", "./art/meat.svg", "./art/miso.svg", "./art/mushroom.svg", "./art/noodles.svg", "./art/onion.svg", "./art/pantry.svg", "./art/potato.svg", "./art/poultry.svg", "./art/produce.svg", "./art/root.svg", "./art/salt.svg", "./art/seasoning.svg", "./art/shrimp.svg", "./art/soybeans.svg", "./art/sprouts.svg", "./art/sweet-potato.svg", "./art/tofu.svg", "./art/yogurt.svg", "./icons/camera.svg", "./icons/check.svg", "./icons/chevron-left.svg", "./icons/chevron-right.svg", "./icons/clipboard-list.svg", "./icons/clock.svg", "./icons/heart-filled.svg", "./icons/heart.svg", "./icons/plus.svg", "./icons/refrigerator.svg", "./icons/search.svg", "./icons/settings.svg", "./icons/shield.svg", "./icons/snowflake.svg", "./icons/users.svg", "./icons/utensils.svg", "./icons/wallet.svg", "./icons/x.svg"]
  .map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll([...shell].map(url => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key =>
    key.startsWith(prefix) && key !== version).map(key => caches.delete(key)))).then(() => self.clients.claim()));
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
