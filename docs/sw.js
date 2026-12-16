// Service worker : met l'application en cache pour un fonctionnement 100 % hors connexion.
// La liste des fichiers et la version sont générées par tools/build-sw.mjs (ne pas modifier à la main).
const CACHE = 'lp-cockpit-a0de843023c5';
const ASSETS = [
 "./",
 "./css/app.css",
 "./fonts/fraunces-latin-600-normal.woff2",
 "./fonts/fraunces-latin-700-normal.woff2",
 "./fonts/manrope-latin-400-normal.woff2",
 "./fonts/manrope-latin-500-normal.woff2",
 "./fonts/manrope-latin-600-normal.woff2",
 "./fonts/manrope-latin-700-normal.woff2",
 "./icons/icon-192.png",
 "./icons/icon-512.png",
 "./icons/icon-maskable-512.png",
 "./index.html",
 "./js/backup.js",
 "./js/backupfile.js",
 "./js/brief.js",
 "./js/calc.js",
 "./js/charts.js",
 "./js/csv.js",
 "./js/demo.js",
 "./js/forms.js",
 "./js/icons.js",
 "./js/main.js",
 "./js/migrationui.js",
 "./js/pictos.js",
 "./js/report.js",
 "./js/schema.js",
 "./js/store.js",
 "./js/ui.js",
 "./js/util.js",
 "./js/views/clients.js",
 "./js/views/crm.js",
 "./js/views/dashboard.js",
 "./js/views/finances.js",
 "./js/views/parametres.js",
 "./js/views/pilotage.js",
 "./js/views/plan.js",
 "./js/views/reco.js",
 "./manifest.webmanifest"
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('lp-cockpit-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', event => { if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') { const idx = await cache.match('./index.html'); if (idx) return idx; }
    return fetch(req);
  }));
});
