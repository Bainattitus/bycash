// La parte de ByCash que sigue despierta con la app cerrada: recibe los pagos y guarda la app para abrirla sin cobertura.
// No manda nada a ningún sitio. Los pagos los manda Scriptable desde este mismo iPhone, cifrados: solo se pueden abrir aquí.
const GUARDADO = 'bycash-app-2.0-3f3c2804be', COSAS = ['./', 'manifest.webmanifest', 'icono.png'];
// Dónde guarda ByCash las cosas en este iPhone. Lo usan la pantalla y sw.js, que es quien recibe los pagos con la app cerrada.
const CAJA = (function () {
  let abierta = null;
  function abrir() {
    if (!abierta) {
      abierta = new Promise((ok, mal) => {
        const p = indexedDB.open('bycash-iphone', 1);
        p.onupgradeneeded = () => { p.result.createObjectStore('cosas'); p.result.createObjectStore('buzon'); };
        p.onsuccess = () => { const b = p.result; b.onversionchange = () => { b.close(); abierta = null; }; b.onclose = () => { abierta = null; }; ok(b); };
        p.onerror = () => { abierta = null; mal(p.error); };
      });
    }
    return abierta;
  }
  /** Todo lo que haga «f» se guarda junto o no se guarda nada. Si el iPhone cerró la caja mientras la app dormía, se abre otra vez. */
  async function con(modo, f, segunda) {
    const b = await abrir();
    try {
      return await new Promise((ok, mal) => {
        let r;
        const t = b.transaction(['cosas', 'buzon'], modo, { durability: 'strict' });
        t.oncomplete = () => ok(r);
        t.onabort = t.onerror = () => mal(t.error || new Error('El iPhone no ha guardado los datos'));
        f(t.objectStore('cosas'), t.objectStore('buzon'), (x) => { r = x; });
      });
    } catch (e) {
      if (segunda || (e && e.name === 'QuotaExceededError')) throw e;
      try { b.close(); } catch (x) { /* ya estaba cerrada */ }
      abierta = null;
      return con(modo, f, true);
    }
  }
  return {
    con,
    leer: (k) => con('readonly', (c, b, sale) => { c.get(k).onsuccess = (e) => sale(e.target.result === undefined ? null : e.target.result); }),
    poner: (k, v) => con('readwrite', (c) => { c.put(v, k); }),
    cartas: () => con('readonly', (c, b, sale) => { b.getAll().onsuccess = (e) => sale(e.target.result.sort((x, y) => x.ms - y.ms || (x.nombre < y.nombre ? -1 : 1)).slice(0, 200)); }),
    /** Deja en el buzón los pagos que llegan y devuelve los que no se habían visto: cada aviso repite los últimos, por si alguno se perdió. */
    recibir: (cartas) => con('readwrite', (c, b, sale) => {
      c.get('recibidas').onsuccess = (e) => {
        const ya = e.target.result || [], nuevas = cartas.filter((x) => !ya.includes(x.nombre));
        nuevas.forEach((x) => b.put(x, x.nombre));
        if (nuevas.length) c.put(ya.concat(nuevas.map((x) => x.nombre)).slice(-600), 'recibidas');
        sale(nuevas);
      };
    })
  };
})();

self.addEventListener('install', (e) => { e.waitUntil(caches.open(GUARDADO).then((c) => c.addAll(COSAS.map((x) => new Request(x, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((n) => Promise.all(n.filter((x) => x.startsWith('bycash-app-') && x !== GUARDADO).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url), aqui = new URL('./', self.location);
  if (e.request.method !== 'GET' || u.origin !== aqui.origin || !COSAS.some((x) => new URL(x, aqui).pathname === u.pathname)) return;
  e.respondWith(caches.open(GUARDADO).then((c) => c.match(u.origin + u.pathname)).then((r) => r || fetch(e.request)));
});

const euros = (x) => (typeof x === 'number' ? x.toLocaleString('es-ES', { minimumFractionDigits: 2 }) + ' €' : String(x === undefined || x === null ? '' : x).trim());
function contar(m, nuevas, primera) {
  if (m.copia) return ['Copia guardada en tu iCloud', 'Toca aquí para volver a ByCash.'];
  if (m.nombre === 0) return ['Falta el nombre', 'En Scriptable, llama «ByCash» al código y pulsa ▶.'];
  if (primera) return ['¡Conectado!', 'Toca aquí para volver a ByCash y seguir.'];
  if (!nuevas.length) return ['ByCash está al día', 'No faltaba ningún pago.'];
  if (nuevas.length > 1) return [nuevas.length + ' pagos nuevos', nuevas.map((x) => x.cuerpo.comercio || x.cuerpo.titulo).filter(Boolean).slice(0, 4).join(', ')];
  const c = nuevas[0].cuerpo, que = [euros(c.importe), String(c.comercio || c.titulo || '').trim()].filter(Boolean).join(' · ');
  if (que || c.aviso) return [que || 'Aviso del banco', 'Recibido en ByCash'];
  return ['El atajo funciona', 'Toca aquí para volver a ByCash y seguir.'];
}
self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let m = {}, nuevas = [], primera = false;
    try { m = e.data.json(); } catch (x) { m = {}; }
    try {
      nuevas = await CAJA.recibir((Array.isArray(m.cartas) ? m.cartas : []).filter((x) => x && /^\d+-\w+$/.test(x.nombre) && x.cuerpo));
      primera = !(await CAJA.leer('conectado')) && m.nombre === 1;
      if (m.v && m.nombre !== 0) await CAJA.poner('conectado', Date.now()); // lo que llega con otro nombre no cuenta: el atajo no lo encontraría
      await CAJA.poner('mal-nombre', m.nombre === 0);
      if (m.copia) await CAJA.poner('copia', m.copia);
      for (const v of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) v.postMessage('hay');
    } finally {
      // Apple exige enseñar un aviso cada vez; si no, deja de repartirlos.
      const [titulo, texto] = contar(m, nuevas, primera);
      await self.registration.showNotification(titulo, { body: texto, icon: 'icono.png', tag: nuevas.length === 1 ? nuevas[0].nombre : 'bycash' });
    }
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((v) => (v.length ? v[0].focus() : self.clients.openWindow('./'))));
});
