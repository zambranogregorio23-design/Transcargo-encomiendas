import { CONFIG, DEMO } from './config.js';
import { html, crudo, montar, aviso, alEnviar } from './ui.js';
import { iniciarCola, cola, alCambiar, red, forzarSync, kv } from './offline.js';
import rastreo from './views/rastreo.js';
import { nueva, guias, detalle, clientes } from './views/oficina.js';
import { asignar, miCaja } from './views/asignacion.js';
import { nomina, verificar } from './views/nomina.js';
import { siniestros } from './views/siniestros.js';
import { licencia, textoLicencia } from './views/licencia.js';
import { cierres } from './views/cierres.js';
import { creditos } from './views/creditos.js';
import { enviar, misGuias } from './views/portal.js';
import { rutas } from './views/rutas.js';
import { camiones } from './views/camiones.js';
import { campoClave, miClave, olvide } from './views/acceso.js';
import { iniciarActualizacion } from './actualizar.js';
import { recolecciones } from './views/recoleccion.js';
import { recepcion, despacho, salida, viajes } from './views/bodega.js';
import { ruta, entrega, recoger } from './views/courier.js';
import { caja, gerencia, ajustes } from './views/gestion.js';

const { api } = await import(DEMO ? './data/demo.js' : './data/supabase.js');
// cada rol ve solo sus pantallas; la base de datos vuelve a exigirlo
const MENU = { admin: ['gerencia', 'cierres', 'creditos', 'siniestros', 'asignar', 'guias', 'nueva', 'recolecciones', 'clientes', 'rutas', 'viajes', 'caja', 'verificar', 'nomina', 'camiones', 'ajustes'], oficina: ['nueva', 'salida', 'recolecciones', 'guias', 'siniestros', 'clientes', 'caja', 'verificar'], bodega: ['recepcion', 'despacho', 'rutas', 'viajes', 'siniestros'], courier: ['ruta', 'micaja'], proveedor: [], cliente: ['misguias', 'enviar'] };
const VISTAS = { rutas: ['Rutas', rutas], camiones: ['Camiones', camiones], creditos: ['Clientes crédito', creditos], misguias: ['Mis guías', misGuias], enviar: ['Nueva guía', enviar], gerencia: ['Gerencia', gerencia], cierres: ['Cierres', cierres], guias: ['Guías', guias], nueva: ['Nueva guía', nueva], recolecciones: ['Recolección', recolecciones], clientes: ['Clientes', clientes], caja: ['Caja', caja], ajustes: ['Ajustes', ajustes], recepcion: ['Recepción', recepcion], despacho: ['Despacho', despacho], ruta: ['Mi ruta', ruta], asignar: ['Reasignar', asignar], viajes: ['Viajes', viajes], nomina: ['Nómina', nomina], verificar: ['Verificar', verificar], salida: ['A bodega', salida], siniestros: ['Siniestros', siniestros], micaja: ['Mi caja', miCaja], licencia: ['Licencia', licencia] };
// verificar guías firmadas es solo de la oficina matriz y de gerencia
const menu = u => [...MENU[u.rol].filter(k => k !== 'verificar' || u.rol === 'admin' || u.oficina?.es_matriz), ...(u.proveedor ? ['licencia'] : [])];
const app = document.getElementById('app'); let yo = null, limpiar, turno = 0;
export const LOGO = html`<img src="marca.svg" alt="" width="75" height="46"><span><b>TRANSCARGO S.A</b><small>${CONFIG.giro}</small></span>`;
export const ir = h => { if (location.hash === '#' + h) pintar(); else location.hash = h; };

async function pintar() {
  const n = ++turno; limpiar?.(); limpiar = null;
  if (!location.hash && window.Capacitor) return location.replace('#ingreso');
  const [r, arg] = location.hash.slice(1).split(/-(.*)/s);
  if (!r || r === 'rastreo') return marco(false, el => rastreo(el, api, arg));
  if (!yo) { try { yo = await api.sesion(); } catch (e) { aviso(e.message, true); } if (n !== turno) return; if (yo) iniciar(); }
  if (!yo) return marco(false, ingreso);
  const m = menu(yo), v = r === 'guia' && ['admin', 'oficina'].includes(yo.rol) ? detalle : r === 'entrega' && yo.rol === 'courier' ? entrega : r === 'recoger' && yo.rol === 'courier' ? recoger : m.includes(r) ? VISTAS[r][1] : null;
  if (!v) return location.replace('#' + m[0]);
  marco(true, el => v(el, api, arg, yo), r === 'guia' ? 'guias' : r === 'entrega' || r === 'recoger' ? 'ruta' : r);
}
async function marco(dentro, vista, activa) {
  const n = turno;
  montar(app, html`<header class="top"><div><a class="logo" href="#rastreo">${LOGO}</a>${dentro ? html`<button class="b" data-a="salir">Salir</button>` : html`<a class="b" href="#ingreso">${yo ? 'Mi panel' : 'Ingreso'}</a>`}</div></header>
    ${DEMO && html`<div class="cinta"><div><span>Demostración con datos inventados${dentro ? `. Entraste como ${yo.nombre.replace(' (demo)', '')}` : ''}</span>${dentro && html`<button data-a="red">${red.simulada ? 'Recuperar señal' : 'Simular sin señal'}</button><button data-a="reiniciar">Reiniciar datos</button>`}</div></div>`}
    <div id="lic"></div><div id="cola"></div>${dentro && html`<nav class="tabs" aria-label="Secciones">${menu(yo).map(k => html`<a href="#${k}" ${k === activa ? crudo('aria-current="page"') : ''}>${VISTAS[k][0]}</a>`)}</nav>`}
    <div id="vista"><main><p class="nota">Cargando…</p></main></div>${dentro && !DEMO && html`<p style="text-align:center;margin:0 0 32px"><button class="enlace" data-a="miclave">Cambiar mi contraseña</button></p>`}`, {
    miclave: () => miClave(api),
    async salir() { if ((await cola()).length) { aviso('Hay registros sin enviar. Conéctate y sincroniza antes de salir.', true); return; } await api.salir(); yo = null; ir('rastreo'); },
    async red() { red.simulada = !red.simulada; if (!red.simulada) await forzarSync(); pintar(); },
    async reiniciar() { await api.reiniciar(); aviso('Datos de ejemplo restaurados'); pintar(); },
    async sync() { await forzarSync(); }, async descartar(b) { await kv.del(`cola:${yo.id}:${b.dataset.id}`); verCola(await cola()); },
  });
  scrollTo(0, 0); document.querySelector('nav.tabs [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); if (dentro) { verLicencia(); contarSiniestros(); verCola(await cola()); }
  const el = document.getElementById('vista');
  try { const f = await vista(el); if (n === turno) limpiar = f; else f?.(); }
  catch (e) { console.error(e); if (n === turno) el.innerHTML = String(html`<main><h1>No se pudo cargar</h1><p>${red.ok ? e.message : 'Estás sin señal. Esta pantalla necesita conexión.'}</p></main>`); }
}
let lic, licEn = 0;
async function verLicencia(forzar) {
  if (red.ok && (forzar || Date.now() - licEn > 5 * 60e3)) { try { lic = await api.licencia(); licEn = Date.now(); } catch { /* sin conexión: queda el último dato */ } }
  const el = document.getElementById('lic'), x = yo && textoLicencia(lic, yo.rol); if (el) el.innerHTML = x ? String(html`<div class="cinta" role="status" style="${x.malo ? 'background:#a3231b;color:#fff' : ''}"><div><span>${x.t}</span></div></div>`) : '';
}
addEventListener('licencia', () => verLicencia(true));
// avisa en el menú cuántos daños faltan por verificar
async function contarSiniestros() {
  if (!['admin', 'oficina'].includes(yo?.rol) || !red.ok) return; const n = await api.siniestrosPendientes().catch(() => 0), a = document.querySelector('nav.tabs [href="#siniestros"]');
  if (a) a.textContent = n ? `Siniestros (${n})` : 'Siniestros';
}
addEventListener('siniestros', contarSiniestros);
function verCola(c) {
  const el = document.getElementById('cola'); if (!el || !yo || !document.querySelector('nav.tabs')) return;
  const mal = c.filter(o => o.error);
  el.innerHTML = !c.length && red.ok ? '' : String(html`<div class="cinta" style="background:${mal.length ? '#a3231b' : '#7a4a00'};color:#fff"><div role="status"><span>${red.ok ? '' : 'Sin señal. '}${c.length ? `${c.length} ${c.length === 1 ? 'registro guardado' : 'registros guardados'} en el teléfono, por enviar.` : 'Lo que registres se enviará al reconectar.'}</span>${c.length > 0 && red.ok && html`<button data-a="sync">Enviar ahora</button>`}${mal.map(o => html`<span>${o.titulo}: ${o.error} <button data-a="descartar" data-id="${o.id}">Descartar</button></span>`)}</div></div>`);
}
function ingreso(el) {
  const ROL = { admin: ['Gerencia', 'Tablero, ajustes y todas las oficinas'], oficina: ['Oficina matriz', 'Guías, salida a bodega, caja y liquidación'], bodega: ['Bodeguero', 'Recibe, asigna carro y courier, y reporta daños'], courier: ['Courier', 'Recoge y entrega con fotos y GPS'], cliente: ['Cliente a crédito', 'Genera sus guías con el precio acordado'], proveedor: ['Proveedor del sistema', 'Licencia, pagos y suspensión del servicio'] };
  const entrar = async d => { yo = await api.entrar(d); iniciar(); ir(menu(yo)[0]); };
  montar(el, DEMO ? html`<main style="max-width:620px"><h1>¿Con qué rol quieres probar?</h1><p class="nota">En producción se entra con correo y contraseña.</p><ul class="lista">${Object.entries(ROL).map(([k, [a, b]]) => html`<li><button class="it" data-a="rol" data-r="${k}"><span><b>${a}</b><span class="nota">${b}</span></span><span aria-hidden="true">→</span></button></li>`)}</ul></main>`
    : html`<main style="max-width:420px"><h1>Ingreso</h1><p class="nota">Personal y clientes a crédito.</p><form class="f"><label class="a">Número de cédula o correo<input name="usuario" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>${campoClave('clave', 'Contraseña', 'autocomplete="current-password" required')}<button class="b g a" type="submit">Entrar</button><button class="enlace a" type="button" data-a="olvide">¿Olvidaste tu contraseña?</button></form></main>`, { olvide: () => olvide(el.querySelector('[name=usuario]').value.trim()), rol: b => entrar({ rol: b.dataset.r }) });
  const f = el.querySelector('form'); if (f) alEnviar(f, entrar);
}
let iniciada; function iniciar() { if (iniciada) return; iniciada = true; iniciarCola(api, () => yo?.id || ''); alCambiar(verCola); }
addEventListener('hashchange', pintar);
pintar();
iniciarActualizacion();
