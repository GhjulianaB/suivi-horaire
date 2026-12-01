// Service worker : permet d'ouvrir l'application même sans réseau.
// Stratégie « réseau d'abord » : on charge toujours la version la plus récente quand on est en ligne,
// et la copie en cache sert de secours hors ligne. Les appels à Firebase ne passent pas par ici.
const CACHE = 'suivi-horaire-8c32fedad6';
const SHELL = ['./', 'index.html', 'app.js', 'app.css', 'firebase-config.js', 'manifest.webmanifest', 'fonts/dm-sans-latin-wght-normal.woff2', 'fonts/fraunces-latin-wght-normal.woff2', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('suivi-horaire-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match('./'))),
  );
});
