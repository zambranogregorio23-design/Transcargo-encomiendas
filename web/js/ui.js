// Utilidades de interfaz: plantillas que escapan siempre, formatos, avisos y archivos.
class Seguro { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const val = v => v instanceof Seguro ? v.s : Array.isArray(v) ? v.map(val).join('') : v == null || v === false ? '' : esc(v);
export const html = (p, ...v) => new Seguro(p.reduce((a, s, i) => a + s + (i < v.length ? val(v[i]) : ''), ''));
export const crudo = s => new Seguro(s);          // solo para SVG generado por este código

const TZ = 'America/Guayaquil';
const pos = n => new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' }).format(+n || 0);
export const dinero = n => +n < 0 ? '-' + pos(-n) : pos(n);
export const fechaHora = d => new Intl.DateTimeFormat('es-EC', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d));
export const fecha = d => new Intl.DateTimeFormat('es-EC', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(/^\d{4}-\d\d-\d\d$/.test(d) ? d + 'T12:00:00-05:00' : d));
export const diaEC = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
export const haceDias = n => diaEC(Date.now() - n * 864e5);
export const uuid = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));
export const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

export const ESTADOS = { por_recolectar: 'Por recolectar', recolectada: 'Recolectada', generada: 'En oficina', en_bodega: 'En bodega', en_ruta: 'En ruta', novedad: 'Con novedad', entregada: 'Entregada', anulada: 'Anulada' };
export const CONDICION = { pagada: 'Cancelada', al_cobro: 'Por cobrar', credito: 'A crédito' };
export const FORMAS = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta' };
export const SRI = { borrador: 'Borrador, sin enviar', pendiente: 'Por enviar', firmada: 'Firmada', recibida: 'Recibida', autorizada: 'Autorizada', devuelta: 'Devuelta', no_autorizada: 'No autorizada', anulada: 'Anulada' };
export const TIPO_ID = { '05': 'Cédula', '04': 'RUC', '06': 'Pasaporte', '08': 'Identificación del exterior', '07': 'Consumidor final' };
export const estado = e => html`<span class="estado e-${e}">${ESTADOS[e]}</span>`;
export const opciones = (o, sel) => Object.entries(o).map(([k, v]) => html`<option value="${k}" ${k === String(sel ?? '') ? crudo('selected') : ''}>${v}</option>`);

let tAviso;
export function aviso(txt, malo) {
  const a = document.getElementById('aviso');
  ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append(a);        // visible también sobre una ventana abierta
  a.textContent = txt; a.className = 'ver' + (malo ? ' malo' : ''); a.setAttribute('role', malo ? 'alert' : 'status');
  clearTimeout(tAviso); tAviso = setTimeout(() => a.className = '', malo ? 6000 : 3500);
}
export const datosDe = f => Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));

/** Vista: pinta en un contenedor nuevo y delega clics por data-a. */
export function montar(el, contenido, acciones = {}) {
  el.innerHTML = String(contenido);
  el.onclick = async e => {
    const b = e.target.closest('[data-a]'); if (!b || !el.contains(b) || b.disabled) return;
    const f = acciones[b.dataset.a]; if (!f) return;
    if (b.tagName === 'BUTTON') b.disabled = true;
    try { await f(b, e); } catch (x) { console.error(x); aviso(x.message, true); }
    finally { if (b.isConnected && b.tagName === 'BUTTON') b.disabled = false; }
  };
}
export async function alEnviar(form, fn) {
  form.addEventListener('submit', async e => {
    e.preventDefault(); const b = form.querySelector('[type=submit]'); if (b?.disabled) return;
    if (b) b.disabled = true;
    try { await fn(datosDe(form)); } catch (x) { console.error(x); aviso(x.message, true); }
    finally { if (b) b.disabled = false; }
  });
}
export function dialogo(contenido) {
  const d = document.createElement('dialog'); d.innerHTML = String(contenido); document.body.append(d);
  d.addEventListener('close', () => { const v = d.querySelector('#aviso'); if (v) document.body.append(v); d.remove(); }); d.addEventListener('click', e => { if (e.target.closest('[data-cerrar]')) d.close(); });
  d.showModal(); return d;
}
const cargados = {};
export const cargar = n => cargados[n] ??= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = `vendor/${n}.js`; s.onload = ok;
  s.onerror = () => { delete cargados[n]; no(new Error('No se pudo cargar un componente. Revisa la conexión.')); }; document.head.append(s);
});
export async function guardarArchivo(nombre, blob) {
  if (window.claude?.use) {                         // vista previa publicada en Claude
    const d = await window.claude.use('downloads');
    if (!d) throw new Error('Esta vista previa no permite descargas; en la app instalada sí funcionan.');
    await d.save({ filename: nombre, data: blob }); return;
  }
  if (window.Capacitor?.isNativePlatform?.()) {       // APK: se guarda y se abre el menú de compartir o imprimir de Android
    const { Filesystem, Share } = window.Capacitor.Plugins; if (!Filesystem || !Share) throw new Error('Actualiza la app para abrir documentos.');
    const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = () => no(new Error('No se pudo preparar el documento')); r.readAsDataURL(blob); });
    const { uri } = await Filesystem.writeFile({ path: nombre, data, directory: 'CACHE' });
    try { await Share.share({ title: nombre, files: [uri], dialogTitle: 'Imprimir o compartir' }); } catch (e) { if (!/cancel/i.test(e?.message || '')) throw e; }
    return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3e4);
}
/** En computadora abre el PDF listo para imprimir; en teléfono lo descarga o comparte. */
export async function imprimirPDF(nombre, doc) {
  if (!window.claude?.use && !window.Capacitor?.isNativePlatform?.() && matchMedia('(pointer:fine)').matches) {
    doc.autoPrint(); const u = URL.createObjectURL(doc.output('blob')), v = window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 12e4); if (v) return;
  }
  return guardarArchivo(nombre, doc.output('blob'));
}
export function ubicacion() {
  return new Promise((ok, no) => {
    if (!navigator.geolocation) return no(new Error('Este dispositivo no tiene GPS disponible'));
    navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude, precision_m: p.coords.accuracy }),
      e => no(new Error(e.code === 1 ? 'Permiso de ubicación denegado' : 'No se obtuvo señal GPS')), { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 });
  });
}
export const fotosEntrega = l => l?.some(f => f.url) ? html`<div class="fotos">${l.filter(f => f.url).map(f => html`<a class="foto ok" target="_blank" rel="noopener" href="${f.url}" style="background-image:url('${f.url}')"><span>${{ paquete: 'Paquete', receptor: 'Quien recibió', guia_firmada: 'Guía firmada', guia: 'Guía', dano1: 'Daño', dano2: 'Daño', dano3: 'Daño' }[f.tipo]}</span></a>`)}</div>` : html`<p class="nota">Este registro no tiene fotos.</p>`;
/** Reduce la foto a 1280 px y JPEG: ~150-300 KB, viable con mala señal. */
export async function comprimir(archivo, max = 1280) {
  const u = URL.createObjectURL(archivo);
  try {
    const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('No se pudo leer la foto')); i.src = u; });
    const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('No se pudo procesar la foto')), 'image/jpeg', .72));
  } finally { URL.revokeObjectURL(u); }
}
