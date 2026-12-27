// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: yellow; icon-glyph: wallet;

// ByCash: apunta solo lo que pagas con el iPhone. Todo se queda en este iPhone.
// Hace dos cosas: recibir un pago del atajo (lo deja en el buzón, sin abrir nada) y enseñar la app.
// Solo usa internet para descargarse: al instalar y al pulsar «Buscar versión nueva». Nunca manda datos.
const WEB = 'https://bainattitus.github.io/bycash/';
const VERSION = '1.1';
// Solo en las pruebas: dirección a la que se cuenta por qué paso va y qué error sale. Nunca lleva gastos. En lo publicado va vacía.
const DIAGNOSTICO = '';
function paso(t) {
  if (!DIAGNOSTICO) return;
  try {
    const r = new Request(DIAGNOSTICO + '?p=' + encodeURIComponent(VERSION + ' · ' + String(t).slice(0, 600)));
    r.timeoutInterval = 8;
    r.loadString().catch(() => null);
  } catch (e) { /* si no llega, da igual */ }
}

const fm = FileManager.local();
const CASA = fm.joinPath(fm.documentsDirectory(), 'ByCash');
const BUZON = fm.joinPath(CASA, 'buzon');
const DATOS = fm.joinPath(CASA, 'datos.txt');
const RESERVA = fm.joinPath(CASA, 'datos-reserva.txt');
const AJUSTES = fm.joinPath(CASA, 'ajustes.json');
const PAGINA = fm.joinPath(CASA, 'app.html');
const MARCA_INSTALADOR = '// Instalador de ByCash';

function prepararCarpetas() {
  if (!fm.fileExists(BUZON)) fm.createDirectory(BUZON, true);
}
function leer(ruta) { return fm.fileExists(ruta) ? fm.readString(ruta) : null; }

// ── Un pago que llega del atajo ──
// Va a un archivo propio y no a los datos: así no se pisa con la app si está abierta, y pesa tan poco que al iPhone no le cuesta.
function recibir(entrada) {
  prepararCarpetas();
  // Desde Scriptable 1.8.3, según el tipo de entrada que se elija, el pago llega suelto, como texto o dentro de una lista de uno.
  const suelto = (x) => (Array.isArray(x) && x.length === 1 ? x[0] : x);
  let cuerpo = entrada === null || entrada === undefined ? {} : suelto(entrada);
  if (typeof cuerpo === 'string') {
    try { cuerpo = suelto(JSON.parse(cuerpo)); } catch (e) { cuerpo = { aviso: cuerpo }; }
  }
  if (typeof cuerpo !== 'object' || cuerpo === null || Array.isArray(cuerpo)) cuerpo = { aviso: String(cuerpo) };
  const limpio = {};
  for (const k of Object.keys(cuerpo).slice(0, 20)) {
    const v = cuerpo[k];
    if (v !== null && v !== undefined && k !== 'accion') limpio[k] = typeof v === 'number' ? v : String(v).slice(0, 2000);
  }
  const ms = Date.now();
  const nombre = ms + '-' + Math.random().toString(36).slice(2, 8) + '.json';
  const ruta = fm.joinPath(BUZON, nombre);
  const texto = JSON.stringify({ ms, cuerpo: limpio });
  fm.writeString(ruta, texto);
  if (leer(ruta) !== texto) throw new Error('ByCash no ha podido guardar el pago. Apúntalo con el botón + de la app.');
  const algo = ['importe', 'comercio', 'aviso'].map((k) => String(limpio[k] === undefined ? '' : limpio[k]).trim()).filter(Boolean);
  return algo.length ? 'Apuntado en ByCash: ' + algo.join(' · ') : 'El atajo ya habla con ByCash';
}
function cartas() {
  return fm.listContents(BUZON).filter((n) => /^\d+-\w+\.json$/.test(n)).sort().slice(0, 200).map((nombre) => {
    try {
      const c = JSON.parse(fm.readString(fm.joinPath(BUZON, nombre)));
      return { nombre, ms: c.ms, cuerpo: c.cuerpo };
    } catch (e) { return null; }
  }).filter(Boolean);
}

// ── Los datos: la primera línea es el número de versión, y el resto, los gastos ──
function abrirDatos(ruta) {
  const t = leer(ruta);
  if (!t) return null;
  const i = t.indexOf('\n'), rev = +t.slice(0, i), texto = t.slice(i + 1);
  if (!(rev > 0)) throw new Error('Datos dañados');
  JSON.parse(texto);
  return { rev, texto };
}
function leerDatos() {
  let d = null, fallo = null;
  try { d = abrirDatos(DATOS); } catch (e) { fallo = e; }
  if (d) return d;
  d = abrirDatos(RESERVA);
  if (!d && fallo) throw fallo;
  return d;
}
function guardar(m) {
  const ahora = leerDatos();
  // Si otra ventana de ByCash ha guardado entretanto, no se pisa: se le devuelve lo último y lo vuelve a intentar.
  if ((ahora ? ahora.rev : 0) !== m.base) return { cambiado: true, rev: ahora ? ahora.rev : 0, texto: ahora ? ahora.texto : null };
  // Primero la reserva y luego los datos: si el iPhone se apaga a mitad, siempre queda uno de los dos entero.
  const rev = m.base + 1, nuevo = rev + '\n' + m.texto;
  for (const ruta of [RESERVA, DATOS]) {
    fm.writeString(ruta, nuevo);
    if (leer(ruta) !== nuevo) throw new Error('El iPhone no ha guardado los datos');
  }
  for (const n of m.borrar || []) if (/^\d+-\w+\.json$/.test(n) && fm.fileExists(fm.joinPath(BUZON, n))) fm.remove(fm.joinPath(BUZON, n));
  copiar(m.texto);
  return { ok: true, rev };
}

// ── La copia, en el iCloud de cada uno (en la app Archivos: iCloud Drive › Scriptable › ByCash) ──
function nube() {
  try {
    const n = FileManager.iCloud(), carpeta = n.joinPath(n.documentsDirectory(), 'ByCash');
    if (!n.fileExists(carpeta)) n.createDirectory(carpeta, true);
    return { n, carpeta };
  } catch (e) { return null; }
}
function copiar(texto) {
  const i = nube();
  if (!i) return false;
  try { i.n.writeString(i.n.joinPath(i.carpeta, 'Copia ' + new Date().toISOString().slice(0, 7) + '.json'), texto); return true; } catch (e) { return false; }
}
function copias() {
  const i = nube();
  if (!i) return [];
  // Lo que aún no ha bajado de iCloud sale como «.Copia 2026-12.json.icloud».
  return [...new Set(i.n.listContents(i.carpeta).map((n) => n.replace(/^\.(.+)\.icloud$/, '$1')))].filter((n) => /^Copia \d{4}-\d{2}\.json$/.test(n)).sort();
}
async function recuperar() {
  const i = nube(), ultima = copias().pop();
  if (!i || !ultima) throw new Error('No hay ninguna copia en iCloud');
  const ruta = i.n.joinPath(i.carpeta, ultima);
  await i.n.downloadFileFromiCloud(ruta);
  const texto = i.n.readString(ruta);
  if (!JSON.parse(texto).hojas) throw new Error('Esa copia no es de ByCash');
  return { texto };
}

// ── Descargar la app y las versiones nuevas ──
async function bajar(archivo) {
  const r = new Request(WEB + archivo + '?t=' + Date.now());
  r.timeoutInterval = 40;
  const t = await r.loadString();
  if (r.response && r.response.statusCode && r.response.statusCode !== 200) throw new Error('La descarga ha fallado (' + r.response.statusCode + ')');
  return t;
}
async function bajarPagina() {
  const t = await bajar('app.html');
  if (!/^<!doctype html>/i.test(t) || !/<!-- fin de ByCash -->\s*$/.test(t)) throw new Error('La descarga ha llegado a medias. Inténtalo otra vez.');
  return t;
}
async function actualizar() {
  const [pagina, codigo] = [await bajarPagina(), await bajar('ByCash.js')];
  if (!/\/\/ fin de ByCash\s*$/.test(codigo)) throw new Error('La descarga ha llegado a medias. Inténtalo otra vez.');
  fm.writeString(PAGINA, pagina);
  const yo = module.filename, donde = fm.isFileStoredIniCloud(yo) ? FileManager.iCloud() : fm;
  donde.writeString(yo, codigo);
  return { ok: true };
}
/** El código que se pega para instalar ya no hace falta: se borra solo, y solo si es ese. */
function quitarInstalador() {
  try {
    const yo = module.filename, donde = fm.isFileStoredIniCloud(yo) ? FileManager.iCloud() : fm;
    const carpeta = yo.slice(0, yo.lastIndexOf('/'));
    for (const n of donde.listContents(carpeta)) {
      const ruta = donde.joinPath(carpeta, n);
      if (!/\.js$/.test(n) || ruta === yo) continue;
      const t = donde.readString(ruta) || '';
      if (t.length < 4000 && t.includes(MARCA_INSTALADOR)) donde.remove(ruta);
    }
  } catch (e) { /* se queda ahí y no molesta */ }
}

// ── Lo que pide la pantalla ──
const SE_ABRE = /^(https:\/\/www\.icloud\.com\/shortcuts\/|https:\/\/apps\.apple\.com\/|shortcuts:\/\/)/;
const atiende = {
  inicio() {
    let datos = null, danados = false;
    try { datos = leerDatos(); } catch (e) {
      // Ni los datos ni la reserva se pueden abrir: se apartan sin borrarlos y se ofrece la copia de iCloud.
      danados = true;
      if (fm.fileExists(DATOS)) fm.move(DATOS, fm.joinPath(CASA, 'datos-danados-' + Date.now() + '.txt'));
      if (fm.fileExists(RESERVA)) fm.remove(RESERVA);
    }
    return { datos, danados, copia: copias().pop() || null, version: VERSION };
  },
  buzon() { return { cartas: cartas() }; },
  hola(m) { paso('por dentro: alto ' + m.alto + ', ' + m.estado + ', pintadas ' + m.pintadas + ', letras ' + m.letras + ', fallos ' + JSON.stringify(m.fallos)); return { ok: true }; },
  tocada() { return { ok: true }; },
  guardar,
  ajustes(m) { fm.writeString(AJUSTES, JSON.stringify(m.ajustes)); return { ok: true }; },
  /** El icono, a Fotos (el iPhone pide permiso la primera vez); y la dirección que abre ByCash, al portapapeles, para no escribirla. */
  icono(m) { Pasteboard.copy('scriptable:///run/ByCash'); Photos.save(Image.fromData(Data.fromBase64String(m.png))); return { ok: true }; },
  abrir(m) { if (!SE_ABRE.test(m.url)) throw new Error('Enlace no permitido'); Safari.open(m.url); return { ok: true }; },
  exportar(m) {
    const i = nube();
    if (!i) throw new Error('Activa iCloud Drive para Scriptable en los Ajustes del iPhone');
    i.n.writeString(i.n.joinPath(i.carpeta, 'Mis gastos.csv'), m.csv);
    return { ok: true };
  },
  recuperar,
  estado() {
    const i = nube(), ultima = copias().pop() || null, d = leerDatos();
    let alDia = false;
    try { alDia = !!(i && ultima && d) && i.n.readString(i.n.joinPath(i.carpeta, ultima)) === d.texto; } catch (e) { alDia = false; }
    return { version: VERSION, nube: !!i, alDia };
  },
  async version() { return JSON.parse(await bajar('version.json')); },
  actualizar,
  borrarTodo() {
    for (const f of [DATOS, RESERVA, AJUSTES]) if (fm.fileExists(f)) fm.remove(f);
    for (const n of fm.listContents(BUZON)) fm.remove(fm.joinPath(BUZON, n));
    const i = nube();
    if (i) for (const n of copias().concat('Mis gastos.csv')) if (i.n.fileExists(i.n.joinPath(i.carpeta, n))) i.n.remove(i.n.joinPath(i.carpeta, n));
    return { ok: true };
  }
};

// ── Enseñar la app ──
// Ojo: si se llama a evaluateJavaScript antes de que la página esté en pantalla, Scriptable la deja en blanco (visto el 26/12).
// Por eso se espera a que la propia página avise de que se ve. Por si algún iPhone falla igual, hay cuatro formas de abrirla: mientras no
// se sepa cuál va, al cerrar una sin haberla tocado sale la siguiente; la que se toca es la buena y se recuerda.
const FORMAS = { normal: {}, antes: { antes: true }, avisos: { avisos: true }, todo: { antes: true, avisos: true, hoja: true } };
const FORMA = fm.joinPath(CASA, 'forma.txt');
const relojes = new Set();
function dormir(ms) {
  return new Promise((ok) => { const t = new Timer(); relojes.add(t); t.timeInterval = ms; t.repeats = false; t.schedule(() => { relojes.delete(t); ok(); }); });
}

async function ensenar(nombre) {
  const forma = FORMAS[nombre], pantalla = new WebView();
  let abierta = true, tocada = false, lista = false, alVerse, cerrada, turno = Promise.resolve();
  const seVe = new Promise((ok) => { alVerse = ok; });
  const cortado = (e) => { if (!abierta) return; console.error(e); paso('se ha cortado: ' + ((e && e.message) || e)); };

  // Los primeros datos van dentro de la página: así pinta algo aunque la conexión con Scriptable tarde.
  let ajustes = '{}';
  try { ajustes = JSON.stringify(JSON.parse(leer(AJUSTES) || '{}')); } catch (e) { ajustes = '{}'; }
  const dentro = (t) => t.replace(/</g, '\\u003c');
  const html = fm.readString(PAGINA).replace('/*AJUSTES*/{}', () => dentro(ajustes)).replace('/*AVISOS*/false', () => String(!!forma.avisos))
    .replace('/*INICIO*/null', () => dentro(JSON.stringify(atiende.inicio())));

  const contestar = async (texto) => {
    const m = JSON.parse(texto);
    let r;
    if (m.tipo === 'tocada') { tocada = true; paso('tocada: se ve'); }
    try { r = { r: await atiende[m.tipo](m) }; } catch (e) { r = { error: String((e && e.message) || e) }; }
    if (abierta) await pantalla.evaluateJavaScript('window.PUENTE.llega(' + m.id + ',' + JSON.stringify(r) + ');0');
  };
  // La página avisa «navegando» a bycash://…, que no va a ningún sitio: aquí se lee y se para.
  pantalla.shouldAllowRequest = (peticion) => {
    const u = String((peticion && peticion.url) || '').toLowerCase();
    if (!u.startsWith('bycash:')) return true;
    if (u.includes('visible')) alVerse(true);
    if (u.includes('pide') && lista) {
      turno = turno.then(async () => { if (abierta) for (const t of JSON.parse(await pantalla.evaluateJavaScript('window.PUENTE.tomar()'))) await contestar(t); }).catch(cortado);
    }
    return false;
  };
  const presentar = () => { cerrada = pantalla.present(!forma.hoja).then(() => { abierta = false; alVerse(false); }); };
  if (forma.antes) {
    presentar();
    await dormir(900);
    if (abierta) await Promise.race([pantalla.loadHTML(html, 'https://bycash.invalid/'), cerrada]);
  } else {
    await pantalla.loadHTML(html, 'https://bycash.invalid/');
    presentar();
  }
  const vista = await Promise.race([seVe, dormir(4000).then(() => 'no')]);
  paso(nombre + ': ' + (vista === true ? 'la página dice que se ve' : vista === 'no' ? 'la página no dice nada' : 'cerrada antes'));
  await dormir(500); // que acabe la animación de abrirse
  lista = true;

  // La pantalla pide una cosa, se atiende, se le contesta y se espera la siguiente. De una en una.
  if (!forma.avisos) (async () => { while (abierta) await contestar(await pantalla.evaluateJavaScript('window.PUENTE.esperar(completion)', true)); })().catch(cortado);
  await cerrada;
  paso(nombre + ': cerrada ' + (tocada ? 'tras usarla' : 'sin tocarla'));
  return tocada;
}

async function abrir() {
  prepararCarpetas();
  // La pantalla guardada tiene que ser de esta misma versión: si no, se descarga otra vez.
  if (!(leer(PAGINA) || '').includes("var VERSION = '" + VERSION + "';")) fm.writeString(PAGINA, await bajarPagina());
  // Recién instalada, el código pegado aún está en marcha y abierto: se borra la próxima vez.
  if (!module.instalando) quitarInstalador();
  else if (fm.fileExists(FORMA)) fm.remove(FORMA);
  const buena = leer(FORMA);
  if (FORMAS[buena]) { await ensenar(buena); return; }
  for (const nombre of Object.keys(FORMAS)) {
    if (await ensenar(nombre)) { fm.writeString(FORMA, nombre); return; }
  }
}

const recado = args.shortcutParameter;
if (config.runsWithSiri || (recado !== null && recado !== undefined && recado !== '')) {
  Script.setShortcutOutput(recibir(recado));
} else {
  try {
    paso(module.instalando ? 'abre recién instalada' : 'abre desde la lista');
    await abrir();
    paso('cerrada');
  } catch (e) {
    paso('error: ' + ((e && e.message) || e));
    const a = new Alert();
    a.title = 'ByCash no ha podido abrirse';
    a.message = String((e && e.message) || e);
    a.addCancelAction('Vale');
    await a.presentAlert();
  }
}
Script.complete();
// fin de ByCash
