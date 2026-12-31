import { html, crudo, montar, fechaHora, fecha, fotosEntrega, ESTADOS } from '../ui.js';
import { CONFIG, DEMO } from '../config.js';
// la creó el remitente desde su portal y aún no lleva la mercadería a la oficina
const porEntregar = g => g.estado === 'generada' && g.eventos?.length === 1 && g.eventos[0].detalle === 'Guía creada por el remitente';
const PASOS = [['recolectada', 'Recolectada'], ['generada', 'En oficina'], ['en_bodega', 'En bodega'], ['en_ruta', 'En ruta'], ['entregada', 'Entregada']];
function tarjeta(g) {
  const ps = g.recoleccion ? PASOS : PASOS.slice(1).map(p => p[0] === 'generada' && porEntregar(g) ? [p[0], 'Guía creada'] : p), k = ps.findIndex(p => p[0] === (g.estado === 'novedad' ? 'en_ruta' : g.estado));
  return html`<section class="tarj" aria-label="Estado del envío"><div class="eleg"><span class="num">${g.numero}</span>${g.fragil && html`<span class="marca-f">FRÁGIL</span>`}</div>
    <div class="ruta"><div><small>Desde</small>${g.origen}</div><div><small>Hacia</small>${g.destino || 'Por definir'}</div></div>
    ${g.estado === 'anulada' ? html`<p class="error">Este envío fue anulado. Comunícate con la oficina de origen.</p>` : html`<ol class="pasos" style="--n:${ps.length}">${ps.map(([e, t], i) => html`<li class="${i < k ? 'h' : i === k ? 'h ya' : ''}" ${i === k && html`aria-current="step"`}>${t}${e === 'en_ruta' && i <= k && html`<br>hacia ${g.provincia_destino}`}</li>`)}</ol>`}
    ${g.estado === 'por_recolectar' && html`<p><b>${g.fallida ? 'No pudimos recoger la carga. Coordinaremos otra visita.' : `Pasaremos a recoger el ${fecha(g.fecha)}. Horario: ${g.franja.toLowerCase()}.`}</b></p>`}
    ${g.estado === 'novedad' && html`<p class="error">Se intentó la entrega sin éxito. Coordinaremos un nuevo intento.</p>`}
    <dl class="datos"><div><dt>Bultos</dt><dd>${g.bultos}</dd></div><div><dt>Última actualización</dt><dd>${fechaHora(g.actualizado_en)}</dd></div>${g.entrega && html`<div><dt>Entregado</dt><dd>${fechaHora(g.entrega.en)}</dd></div><div><dt>Recibido por</dt><dd>${g.entrega.recibio}</dd></div>`}</dl>
    ${g.entrega && (g.entrega.verificada ? html`<div class="panel" id="cons"><h2>¿Quién recibió tu paquete?</h2><p>Para proteger los datos de quien recibió, confirma que eres quien envía o quien recibe.</p><form class="cons"><label>Tu cédula, RUC o teléfono${DEMO && html` <small>(demostración: ${g.pista})</small>`}<input name="dato" inputmode="numeric" autocomplete="off" required maxlength="20"></label><p class="error" role="alert"></p><button class="b" type="submit">Ver nombre y fotos</button></form></div>` : html`<p class="nota">El nombre completo y las fotos estarán disponibles cuando la oficina verifique la guía firmada.</p>`)}
    <ul class="hist">${[...g.eventos].reverse().map(e => html`<li><time>${fechaHora(e.en)}</time><span>${e.detalle || ESTADOS[e.estado]}</span></li>`)}</ul></section>`;
}
const ico = d => crudo(`<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${d}</svg>`);
const VIAJE = [['Recolección', 'Vamos por la carga y la registramos con foto y ubicación.', '<path d="M4 15 16 5l12 10M8 13v14h16V13M13 27v-8h6v8"/>'], ['Oficina', 'Se emite tu guía con código de barras y la factura.', '<path d="M7 4h13l5 5v19H7zM12 13v9M15.500 13v9M20 13v9"/>'], ['Bodega', 'Cada guía se escanea al entrar y se clasifica por destino.', '<path d="M16 4 28 10v12l-12 6L4 22V10zM4 10l12 6 12-6M16 16v12"/>'], ['En ruta', 'Sale en el vehículo asignado hacia tu provincia.', '<path d="M2 8h17v15H2zM19 13h6l5 5v5H19z"/><circle cx="8" cy="24" r="3"/><circle cx="24" cy="24" r="3"/>'], ['Entrega', 'Puedes ver quién recibió y las fotos de la entrega.', '<path d="M5 17l8 8L28 7"/>']];
export default async function (el, api, arg) {
  let codigo = arg || '', ej = DEMO ? await api.ejemplos() : [], huella = '';
  montar(el, html`<div class="hero"><div><img class="cam" src="camion.svg" alt=""><h1>¿Dónde está tu encomienda?</h1><p>${CONFIG.lema}</p><form class="busca" role="search"><input id="cod" name="cod" aria-label="Número de guía, factura o recolección" placeholder="Guía o factura" autocomplete="off" autocapitalize="characters" required maxlength="49"><button class="b" type="submit">Rastrear</button></form>
    ${ej.length > 0 && html`<div class="ej">Prueba con: ${ej.map(e => html`<button data-a="ej" data-n="${e.numero}">${e.numero}</button>`)}</div>`}</div></div><div class="res" aria-live="polite"></div><section class="viaje"><h2>De la recolección a la entrega</h2><ol>${VIAJE.map(([t, d, i]) => html`<li>${ico(i)}<div><h3>${t}</h3><p>${d}</p></div></li>`)}</ol></section>
    <section class="cont"><div><h2>¿Tienes carga por enviar?</h2><p>Escríbenos y programamos la recolección. ${CONFIG.frase}.</p><div class="bs">${CONFIG.whatsapp.map(([t, n]) => html`<a class="b" target="_blank" rel="noopener" href="https://wa.me/${n}?text=${encodeURIComponent('Hola, quiero programar una recolección de carga.')}">WhatsApp ${t}</a>`)}</div></div></section><div class="pie">${CONFIG.giro} ${CONFIG.marca}</div>`, { ej: b => { i.value = b.dataset.n; return buscar(b.dataset.n); } });
  const i = el.querySelector('#cod'), r = el.querySelector('.res');
  async function buscar(c, callado) {
    if (!callado) { codigo = ''; r.innerHTML = '<div class="tarj"><p style="margin:0"><b>Buscando tu envío…</b></p></div>'; }
    let g; try { g = await api.rastrear(c); } catch (e) { if (!callado) r.innerHTML = '<div class="tarj"><h2>No pudimos consultar</h2><p>Revisa tu conexión y pulsa Rastrear otra vez.</p></div>'; throw e; }
    codigo = g ? c : ''; const h = JSON.stringify(g); if (callado && h === huella) return; huella = h;
    r.innerHTML = String(g ? tarjeta(g) : html`<div class="tarj"><h2>No encontramos ese número</h2><p>Revisa que esté completo. La guía se ve como UIO000118402 y la factura como 001-001-000000123.</p></div>`);
  }
  r.addEventListener('submit', async e => {
    const f = e.target.closest('.cons'); if (!f) return; e.preventDefault(); const er = f.querySelector('.error'), b = f.querySelector('button'); if (b.disabled) return; b.disabled = true; er.textContent = '';
    try { const c = await api.constancia({ codigo, dato: f.dato.value.trim() }); if (c.error) er.textContent = c.error; else el.querySelector('#cons').innerHTML = String(html`<h2>Recibió ${c.recibio}</h2><p>${c.relacion && `${c.relacion}. `}${fechaHora(c.en)}</p>${fotosEntrega(c.fotos)}`); }
    catch { er.textContent = 'No se pudo consultar. Revisa tu conexión.'; } finally { b.disabled = false; }
  });
  el.querySelector('form').addEventListener('submit', e => { e.preventDefault(); buscar(i.value.trim()).catch(() => {}); });
  const ini = codigo || ej[0]?.numero; if (ini) { i.value = ini; buscar(ini).catch(() => {}); }
  const t = setInterval(() => codigo && !document.hidden && buscar(codigo, true).catch(() => {}), 20000);      // se actualiza solo
  return () => clearInterval(t);
}
