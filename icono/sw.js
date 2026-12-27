// Guarda en el iPhone la página del icono, para que ByCash se abra también sin cobertura. Solo toca esa página y su dibujo.
const CAJA = 'bycash-icono-1.2', COSAS = ['./', '../icono.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CAJA).then((c) => c.addAll(COSAS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((n) => Promise.all(n.filter((x) => x.startsWith('bycash-icono-') && x !== CAJA).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => { if (e.request.method === 'GET') e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request))); });
