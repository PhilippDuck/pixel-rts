// Pixelfront Service Worker: App-Dateien und Three.js offline verfügbar machen
const CACHE = 'pixel-rts-v375';
const CORE = [
  './orders/ammo.png', './orders/binoc.png', './orders/blast.png', './orders/bolt.png', './orders/bomb.png', './orders/cloud.png', './orders/cross.png', './orders/eye.png', './orders/fire.png', './orders/heart.png', './orders/jam.png', './orders/minefield.png', './orders/seamines.png', './orders/shield.png', './orders/star.png', './orders/target.png', './orders/trapline.png',
  './', './index.html', './game.css', './game.js', './audio.js', './overlay.js', './endboard.js', './card-art.js', './gallery.js', './rush-controls.js', './rush-score.js', './minimap.js', './ar.js', './special-towers.js', './weather.js', './weather-fx.js', './game-data.js', './graphics.js', './math.js', './terrain/generator.js', './terrain/urban.js', './terrain/occlusion.js', './terrain/world-plan.js', './terrain/landforms.js', './terrain/config.js', './terrain/biomes.js', './terrain/lab.js', './storage.js', './aircraft.js', './ai.js', './cards.js', './missions/index.js', './missions/conquest.js', './missions/defense.js', './booster.js', './booster-rewards.js', './coins.js', './deck.js', './pathfinding.js', './manifest.json', './brand.png', './wordmark.png', './icon-192.png', './icon-512.png', './icon-maskable-512.png',
  'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); // 'reload': am Browser-Cache vorbei, sonst landen alte Dateien im neuen Cache
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const cacheable = url.origin === location.origin || /(^|\.)(jsdelivr\.net|googleapis\.com|gstatic\.com)$/.test(url.hostname);
  if (!cacheable) return;
  // Seite selbst: erst Netz (für Updates), sonst Cache; alles andere: erst Cache
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => { const c = r.clone(); caches.open(CACHE).then(ca => ca.put('./index.html', c)); return r; }).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(CACHE).then(ca => ca.put(req, c)); } return r; })));
});
