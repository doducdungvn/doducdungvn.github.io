const CACHE_NAME = 'vltk20-v5';
const ASSETS = [
  './',
  './index.html',
  './game.html',
  './css/game.css',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './js/data.js',
  './js/audio.js',
  './js/renderer.js',
  './js/engine.js',
  './js/ui.js',
  './assets/maps/map_balang.jpg',
  './assets/maps/map_wild.jpg',
  './assets/tiles/tile_town_stone.jpg',
  './assets/tiles/tile_wild_grass.jpg',
  './assets/tiles/tile_snow.jpg',
  './assets/sprites/hero_kim.png',
  './assets/sprites/hero_moc.png',
  './assets/sprites/hero_thuy.png',
  './assets/sprites/hero_hoa.png',
  './assets/sprites/rider_white.png',
  './assets/sprites/rider_fire.png',
  './assets/sprites/rider_gold.png',
  './assets/sprites/rider_brown.png',
  './assets/sprites/mob_wolf.png',
  './assets/sprites/mob_bear.png',
  './assets/sprites/mob_bandit.png',
  './assets/sprites/mob_boss.png',
  './assets/sprites/prop_stele.png',
  './assets/sprites/prop_chests_npc.png',
  './assets/sprites/prop_pavilion.png',
  './assets/sprites/prop_tree.png',
  './assets/sprites/npc_sage.png',
  './assets/sprites/npc_merchant.png',
  './assets/sprites/npc_smith.png',
  './assets/sprites/npc_general.png',
  './assets/items/weapon_sword.png',
  './assets/items/weapon_staff.png',
  './assets/items/weapon_spear.png',
  './assets/items/weapon_dart.png',
  './assets/items/helm.png',
  './assets/items/armor.png',
  './assets/items/belt.png',
  './assets/items/boots.png',
  './assets/items/amulet.png',
  './assets/items/ring1.png',
  './assets/items/ring2.png',
  './assets/items/pendant.png',
  './assets/items/mask.png',
  './assets/items/horse_icon.png',
  './assets/items/potion_hp.png',
  './assets/items/potion_mp.png',
  './assets/items/huyen_tinh.png',
  './assets/items/gold_shard.png',
  './assets/items/chest.png',
  './assets/items/mattich.png',
  './assets/items/scroll_home.png',
  './assets/items/khinh_cong.png',
  './assets/items/bao_vat.png',
  './assets/items/trophy.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(ASSETS).catch(function () {});
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k !== CACHE_NAME; }).map(function (k) { return caches.delete(k); })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request).then(function (response) {
      if (response && response.status === 200 && event.request.url.startsWith(self.location.origin)) {
        var copy = response.clone();
        caches.open(CACHE_NAME).then(function (cache) { cache.put(event.request, copy); });
      }
      return response;
    }).catch(function () {
      return caches.match(event.request);
    })
  );
});
