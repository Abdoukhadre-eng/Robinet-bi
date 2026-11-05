// Robinet Bi : l'application s'ouvre même sans réseau.
// Les chiffres sont gardés par l'application elle-même ; le Google Sheet reste la référence.
const CACHE = 'robinet-bi-v2';
const FICHIERS = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;                       // envoi des données : direct
  const local = url.origin === self.location.origin;
  const police = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!local && !police) return;
  // Réseau d'abord (mises à jour), copie gardée pour le hors connexion
  e.respondWith(
    fetch(req).then(r => {
      if (r.ok || r.type === 'opaque') { const copie = r.clone(); caches.open(CACHE).then(c => c.put(req, copie)); }
      return r;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (local ? caches.match('index.html') : undefined)))
  );
});
