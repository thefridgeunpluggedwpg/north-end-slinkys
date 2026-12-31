// North End Slinkys offline cache. Network-first keeps published updates current; cache serves offline play.
const VERSION = '0.1.12';
const CACHE = 'north-end-slinkys-v' + VERSION;
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./style.css",
  "./CREDITS.md",
  "./src/audio.js",
  "./src/audio-bank.js",
  "./assets/audio/death-1.mp3",
  "./assets/audio/dry-1.mp3",
  "./assets/audio/hit-1.mp3",
  "./assets/audio/hit-2.mp3",
  "./assets/audio/hit-3.mp3",
  "./assets/audio/hurt-1.mp3",
  "./assets/audio/hurt-2.mp3",
  "./assets/audio/hurt-3.mp3",
  "./assets/audio/pickup-1.mp3",
  "./assets/audio/pickup-2.mp3",
  "./assets/audio/pickup-3.mp3",
  "./assets/audio/pistol-1.mp3",
  "./assets/audio/pistol-2.mp3",
  "./assets/audio/pistol-3.mp3",
  "./assets/audio/pistol-4.mp3",
  "./assets/audio/pump-1.mp3",
  "./assets/audio/reloada1-1.mp3",
  "./assets/audio/reloada2-1.mp3",
  "./assets/audio/reloada3-1.mp3",
  "./assets/audio/reloadb1-1.mp3",
  "./assets/audio/reloadb2-1.mp3",
  "./assets/audio/reloadb3-1.mp3",
  "./assets/audio/rifle-1.mp3",
  "./assets/audio/rifle-2.mp3",
  "./assets/audio/rifle-3.mp3",
  "./assets/audio/rifle-4.mp3",
  "./assets/audio/shotgun-1.mp3",
  "./assets/audio/shotgun-2.mp3",
  "./assets/audio/shotgun-3.mp3",
  "./assets/audio/shotgun-4.mp3",
  "./assets/audio/slinky-1.mp3",
  "./assets/audio/slinky-2.mp3",
  "./assets/audio/slinky-3.mp3",
  "./assets/audio/smg-1.mp3",
  "./assets/audio/smg-2.mp3",
  "./assets/audio/smg-3.mp3",
  "./assets/audio/smg-4.mp3",
  "./assets/audio/step-1.mp3",
  "./assets/audio/step-2.mp3",
  "./assets/audio/step-3.mp3",
  "./assets/audio/step-4.mp3",
  "./assets/audio/swap-1.mp3",
  "./assets/audio/swap-2.mp3",
  "./assets/audio/wave-1.mp3",
  "./assets/audio/zombieattack-1.mp3",
  "./assets/audio/zombieattack-2.mp3",
  "./assets/audio/zombieattack-3.mp3",
  "./assets/audio/zombiedeath-1.mp3",
  "./assets/audio/zombiedeath-2.mp3",
  "./assets/audio/zombiedeath-3.mp3",
  "./assets/audio/zombiegroan-1.mp3",
  "./assets/audio/zombiegroan-2.mp3",
  "./assets/audio/zombiegroan-3.mp3",
  "./assets/audio/zombiegroan-4.mp3",
  "./assets/audio/zombiehit-1.mp3",
  "./assets/audio/zombiehit-2.mp3",
  "./assets/audio/zombiehit-3.mp3",
  "./assets/audio/zombiehit-4.mp3",
  "./src/blackcard-mansion.js",
  "./src/block.js",
  "./src/boundary.js",
  "./src/culling.js",
  "./src/enemies.js",
  "./src/enemy-markers.js",
  "./src/threat-indicators.js",
  "./src/estate-forest.js",
  "./src/controls-guide.js",
  "./src/fullscreen.js",
  "./src/player.js",
  "./src/props.js",
  "./src/sky.js",
  "./src/vista.js",
  "./src/zombies.js",
  "./src/main.js",
  "./src/mansion-site.js",
  "./src/neighbourhood.js",
  "./src/polish.js",
  "./src/rng.js",
  "./src/roofs.js",
  "./src/placement.js",
  "./src/placement-check.js",
  "./src/slinkys.js",
  "./src/textures.js",
  "./src/walk.js",
  "./src/weapons.js",
  "./src/world.js",
  "./vendor/addons/loaders/GLTFLoader.js",
  "./vendor/addons/postprocessing/EffectComposer.js",
  "./vendor/addons/postprocessing/MaskPass.js",
  "./vendor/addons/postprocessing/OutputPass.js",
  "./vendor/addons/postprocessing/Pass.js",
  "./vendor/addons/postprocessing/RenderPass.js",
  "./vendor/addons/postprocessing/ShaderPass.js",
  "./vendor/addons/postprocessing/UnrealBloomPass.js",
  "./vendor/addons/shaders/CopyShader.js",
  "./vendor/addons/shaders/LuminosityHighPassShader.js",
  "./vendor/addons/shaders/OutputShader.js",
  "./vendor/addons/utils/BufferGeometryUtils.js",
  "./vendor/addons/utils/SkeletonUtils.js",
  "./vendor/three.core.js",
  "./vendor/three.module.js",
  "./assets/LICENSE-iStep.txt",
  "./assets/bangers.woff2",
  "./assets/blackcard-crest.png",
  "./assets/game.glb",
  "./assets/zombie.glb",
  "./assets/props.glb",
  "./assets/tumnus-golden-boy.glb",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png"
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('north-end-slinkys-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  // Link-preview art is for sharing apps; don't store it in the offline game cache.
  if (url.pathname.endsWith('/assets/share-preview-v0.1.6.jpg')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok && res.type === 'basic') {
        const key = url.origin + url.pathname;
        await cache.put(key, res.clone());
      }
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await cache.match('./index.html') || await cache.match('./');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
