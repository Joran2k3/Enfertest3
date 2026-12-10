// Service worker: funciona sin conexión. Sube VERSION al publicar cambios.
const VERSION = 'enfertest3-v14';
const FILES = ['./', './index.html', './css/styles.css', './js/config.js', './js/temas.js', './js/preguntas.js', './js/consejos.js', './js/online.js', './js/app.js', './manifest.json', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/logros/temas.svg', './icons/logros/simulacros.svg', './icons/logros/repasos.svg', './icons/logros/anki.svg', './icons/logros/superate.svg', './icons/logros/platino.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))));
  self.clients.claim();
});
// Red primero (para recibir preguntas nuevas), caché si no hay conexión
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) return;
  // no-cache: siempre pregunta al servidor si hay versión nueva (evita los 10 min de caché de GitHub Pages)
  const req = e.request.mode === 'navigate' ? e.request : new Request(e.request, { cache: 'no-cache' });
  e.respondWith(fetch(req).then(r => { if (r.ok) { const c = r.clone(); caches.open(VERSION).then(ca => ca.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
