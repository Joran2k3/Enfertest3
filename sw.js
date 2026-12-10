// Service worker: funciona sin conexión. Sube VERSION al publicar cambios.
const VERSION = 'enfertest3-v21';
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

// Notificaciones diarias (Web Push desde Supabase)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || '📚 EnferTest', {
    body: d.body || 'Toca repasar un poco hoy.', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
    tag: 'enfertest-diario', renotify: true, data: { url: d.url || './' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => x.url.startsWith(self.registration.scope));
    return c ? c.focus() : self.clients.openWindow(self.registration.scope);
  }));
});
