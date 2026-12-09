// Service worker: funciona sin conexión. Sube VERSION al publicar cambios.
const VERSION = 'enfertest3-v5';
const FILES = ['./', './index.html', './css/styles.css', './js/config.js', './js/temas.js', './js/preguntas.js', './js/consejos.js', './js/online.js', './js/app.js', './manifest.json', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/logro_temas.png', './icons/logro_simulacros.png', './icons/logro_repasos.png', './icons/logro_superate.png', './icons/logro_platino.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))));
  self.clients.claim();
});
// Red primero (para recibir preguntas nuevas), caché si no hay conexión
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(VERSION).then(ca => ca.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
