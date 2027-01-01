import { html, crudo, montar, aviso, dinero, opciones, alEnviar, dialogo, uuid, fecha, ubicacion, comprimir, FORMAS } from '../ui.js';
import { ejecutar, cola, kv, red, esRed } from '../offline.js';
import { DEMO } from '../config.js';
import { enlaceMaps } from '../ruteo.js';
import { campoVoucher, activarVoucher, numeroVoucher } from './voucher.js';
/** Con señal descarga la ruta y la guarda; sin señal usa la última copia. Oculta lo ya registrado en el teléfono. */
async function misGuias(api, yo) {
  const k = 'ruta:' + yo.id; let l;
  if (red.ok) try { l = await api.misEntregas(); await kv.set(k, l); } catch (e) { if (!esRed(e)) throw e; }
  l ??= await kv.get(k) || []; const c = await cola(), hechas = new Set(c.filter(o => o.tipo === 'entregar' && !o.error).map(o => o.datos.guia_id)), nov = new Set(c.filter(o => o.tipo === 'novedad').map(o => o.datos.guia_id));
  return l.filter(g => !hechas.has(g.id)).map(g => nov.has(g.id) ? { ...g, estado: 'novedad' } : g);
}
async function misRecogidas(api, yo) {
  const k = 'ruta:rec:' + yo.id; let l;
  if (red.ok) try { l = await api.misRecolecciones(); await kv.set(k, l); } catch (e) { if (!esRed(e)) throw e; }
  l ??= await kv.get(k) || []; const h = new Set((await cola()).filter(o => ['recolectar', 'recoleccionFallida'].includes(o.tipo) && !o.error).map(o => o.datos.id)); return l.filter(r => !h.has(r.id));
}
export async function ruta(el, api, _a, yo) {
  let guias = await misGuias(api, yo), recs = await misRecogidas(api, yo), vivo = true, ocupado;
  pintarRuta(el, guias, recs);
  // la ruta cambia cuando reasignan: se revisa sola y avisa qué cambió
  const mirar = async () => {
    if (!vivo || ocupado || document.hidden || !red.ok) return; ocupado = true;
    try {
      const g = await misGuias(api, yo), r = await misRecogidas(api, yo); if (!vivo || JSON.stringify([g, r]) === JSON.stringify([guias, recs])) return;
      const k = [...g, ...r].map(x => x.id), antes = [...guias, ...recs].map(x => x.id), mas = k.filter(x => !antes.includes(x)).length, menos = antes.filter(x => !k.includes(x)).length;
      guias = g; recs = r; pintarRuta(el, g, r); if (mas || menos) aviso(['Tu ruta cambió:', [mas && `${mas} ${mas === 1 ? 'nueva' : 'nuevas'}`, menos && `${menos} ${menos === 1 ? 'salió' : 'salieron'} de tu lista`].filter(Boolean).join(' y ')].join(' '));
    } catch { /* sin señal: queda la última copia */ } finally { ocupado = false; }
  };
  const t = setInterval(mirar, 60000); document.addEventListener('visibilitychange', mirar); addEventListener('online', mirar);
  return () => { vivo = false; clearInterval(t); document.removeEventListener('visibilitychange', mirar); removeEventListener('online', mirar); };
}
function pintarRuta(el, todas, rs) {
  const hora = d => new Intl.DateTimeFormat('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Guayaquil' }).format(new Date(d)), l = todas.filter(g => g.estado !== 'en_bodega'), pts = l.filter(g => g.lat != null && g.estado === 'en_ruta'), esp = todas.filter(g => g.estado === 'en_bodega'), cobrar = l.reduce((a, g) => a + g.por_cobrar, 0);
  montar(el, html`<main style="max-width:640px"><h1>${l.length ? `${l.length} ${l.length === 1 ? 'entrega pendiente' : 'entregas pendientes'}` : 'No tienes entregas pendientes'}</h1><p>${cobrar > 0 ? html`Por cobrar hoy: <b>${dinero(cobrar)}</b>` : l.length ? 'Nada por cobrar en esta ruta.' : 'Cuando bodega te asigne entregas, aparecerán aquí.'}</p>${pts.length > 1 && html`<a class="b" style="margin-bottom:16px" target="_blank" rel="noopener" href="${enlaceMaps(pts)}">Abrir la ruta en Google Maps</a>${pts.length > 10 && html`<p class="nota">Abre las primeras 10 paradas. Al entregarlas aparecen las siguientes.</p>`}`}
    ${rs.length > 0 && html`<h2 style="margin-top:20px">Por recoger: ${rs.length}</h2><ul class="lista" style="margin-bottom:26px">${rs.map(r => html`<li><a class="it" href="#recoger-${r.codigo}"><span><b>${r.cliente}</b><span class="nota">${r.direccion}, ${r.ciudad}<br>${r.descripcion}, ${r.bultos} ${r.bultos === 1 ? 'bulto' : 'bultos'}</span></span><span class="nota">${fecha(r.fecha).slice(0, 5)}<br>${r.franja}</span></a></li>`)}</ul>${l.length > 0 && html`<h2>Por entregar</h2>`}`}<ul class="lista">${l.map(g => html`<li><a class="it" href="#entrega-${g.numero}"><span><b>${g.orden && `${g.orden}. `}${g.destinatario}</b><span class="nota">${g.llegada && html`Llegada estimada ${hora(g.llegada)}<br>`}${g.direccion}, ${g.ciudad}<br>${g.numero} · ${g.bultos} ${g.bultos === 1 ? 'bulto' : 'bultos'}${g.estado === 'novedad' && ' · con novedad'}</span></span><span>${g.fragil && html`<span class="marca-f">FRÁGIL</span><br>`}${g.por_cobrar > 0 && html`<b>${dinero(g.por_cobrar)}</b>`}</span></a></li>`)}</ul>${esp.length > 0 && html`<h2 style="margin-top:26px">Aún en bodega: ${esp.length}</h2><p class="nota">Podrás entregarlas cuando bodega les dé salida.</p><ul class="lista">${esp.map(g => html`<li class="it" style="cursor:default"><span><b>${g.destinatario}</b><span class="nota">${g.numero} · ${g.ciudad}</span></span></li>`)}</ul>`}</main>`);
}
const CAM = crudo('<svg viewBox="0 0 34 28" fill="none" stroke="currentColor" stroke-width="2.200" aria-hidden="true"><path d="M3 7h7l2.500-4h9L24 7h7v18H3z"/><circle cx="17" cy="15.500" r="5.500"/></svg>');
const FOTOS = { paquete: 'Paquete entregado', receptor: 'Persona que recibe', guia_firmada: 'Guía firmada' };
/** GPS automático y fotos: compartido por recolección y entrega. */
function capturar(el) {
  const caja = el.querySelector('#gps'), urls = [], c = { fotos: {}, gps: null, fin: () => urls.forEach(u => URL.revokeObjectURL(u)), alto(m, s) { el.querySelector(s)?.scrollIntoView({ block: 'center' }); throw new Error(m); },
    ejemplo() { c.gps = { lat: -2.1709, lng: -79.9224, precision_m: 12 }; pinta('Ubicación de ejemplo'); },
    async buscar() {
      caja.textContent = 'Buscando señal GPS…';
      try { c.gps = await ubicacion(); if (caja.isConnected) pinta('Ubicación capturada'); }
      catch (e) { caja.innerHTML = String(html`<p class="error">${e.message}</p><div class="bs"><button type="button" class="b s" data-a="gps">Reintentar</button>${DEMO && html`<button type="button" class="b s" data-a="ejemplo">Usar ubicación de ejemplo</button>`}</div><label style="margin-top:12px">Si no hay forma de obtenerla, explica por qué<input name="gps_omitido_motivo"></label>`); }
    } };
  const pinta = t => caja.innerHTML = String(html`<b>${t}</b><br><span class="nota">${c.gps.lat.toFixed(5)}, ${c.gps.lng.toFixed(5)} · precisión ${Math.round(c.gps.precision_m)} m</span>`);
  el.querySelectorAll('.foto').forEach(z => z.querySelector('input').onchange = async e => { const a = e.target.files[0]; if (!a) return; try { const b = await comprimir(a), u = URL.createObjectURL(b); urls.push(u); c.fotos[z.dataset.f] = b; z.style.backgroundImage = `url(${u})`; z.classList.add('ok'); z.querySelector('span').textContent = 'Lista'; } catch (x) { aviso(x.message, true); } });
  c.buscar(); return c;
}
const contacto = g => html`<div class="bs" style="margin-bottom:26px">${g.telefono && html`<a class="b s" href="tel:${g.telefono}">Llamar ${g.telefono}</a>`}<a class="b s" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(g.lat != null ? `${g.lat},${g.lng}` : `${g.direccion}, ${g.ciudad}, Ecuador`)}">Cómo llegar</a></div>`;
const cajaFoto = (k, t) => html`<label class="foto" data-f="${k}"><input type="file" accept="image/*" capture="environment" aria-label="Foto: ${t}"><span>${CAM}${t}</span></label>`;
const noSePudo = (titulo, motivos, enviar) => { const d = dialogo(html`<form class="f"><h2 class="a">${titulo}</h2><label class="a">Motivo<select name="m">${opciones(Object.fromEntries(motivos.map(x => [x, x])))}</select></label><label class="a">Detalle<input name="d"></label><div class="bs a"><button class="b" type="submit">Reportar</button><button type="button" class="b s" data-cerrar>Cancelar</button></div></form>`); alEnviar(d.querySelector('form'), async x => { const r = await enviar([x.m, x.d].filter(Boolean).join('. ')); d.close(); aviso(r?.pendiente ? 'Novedad guardada en el teléfono' : 'Novedad reportada'); location.hash = 'ruta'; }); };

export async function recoger(el, api, codigo, yo) {
  const g = (await misRecogidas(api, yo)).find(g => g.codigo === codigo); if (!g) { location.replace('#ruta'); return; }
  montar(el, html`<main style="max-width:640px"><a href="#ruta">Volver a mi ruta</a><h1 style="margin-top:10px">Recoger en ${g.cliente}</h1><p>${g.direccion}, ${g.ciudad}${g.referencia && html`<br><span class="nota">${g.referencia}</span>`}<br><b>${g.codigo}</b> · ${g.descripcion}</p>${contacto(g)}
    <form novalidate><fieldset class="sec"><legend>Carga recibida</legend><div class="f"><label>Bultos que recoges<input name="bultos" type="number" inputmode="numeric" min="1" max="999" value="${g.bultos}"></label><label>Quién te la entrega<input name="entrega_nombre" autocomplete="off" placeholder="Nombre y apellido"></label></div></fieldset>
    <fieldset class="sec"><legend>Foto de la carga</legend><div class="fotos">${cajaFoto('paquete', 'Toda la carga')}</div></fieldset><fieldset class="sec"><legend>Ubicación</legend><div class="panel" id="gps" aria-live="polite"></div></fieldset>
    <button class="b g r" type="submit">Confirmar recolección</button><button class="b g s p" type="button" data-a="fallo" style="margin-top:10px">No se pudo recoger</button></form></main>`, { gps: () => cap.buscar(), ejemplo: () => cap.ejemplo(), fallo: () => noSePudo('No se pudo recoger', ['Local cerrado', 'La carga no estaba lista', 'Dirección incorrecta', 'El cliente canceló', 'No cabe en el vehículo'], motivo => ejecutar('recoleccionFallida', { id: g.id, motivo }, `Recolección ${g.codigo}`)) });
  const cap = capturar(el);
  alEnviar(el.querySelector('form'), async x => {
    if (x.entrega_nombre.length < 5) cap.alto('Escribe quién te entrega la carga', '[name=entrega_nombre]'); if (!(+x.bultos >= 1)) cap.alto('Revisa la cantidad de bultos', '[name=bultos]');
    if (!cap.fotos.paquete) cap.alto('Falta la foto de la carga', '.fotos'); if (!cap.gps && !x.gps_omitido_motivo) cap.alto('Falta la ubicación. Reintenta o explica el motivo.', '#gps');
    const r = await ejecutar('recolectar', { id: g.id, ...x, bultos: +x.bultos, ...(cap.gps || {}), gps_omitido_motivo: cap.gps ? null : x.gps_omitido_motivo, recogido_en: new Date().toISOString(), foto: cap.fotos.paquete }, `Recolección ${g.codigo}`);
    aviso(r?.pendiente ? 'Recolección guardada en el teléfono' : 'Carga recolectada. Llévala a la oficina.'); location.hash = 'ruta';
  });
  return cap.fin;
}
export async function entrega(el, api, numero, yo) {
  const g = (await misGuias(api, yo)).find(g => g.numero === numero && g.estado !== 'en_bodega'); if (!g) { location.replace('#ruta'); return; }
  const id = uuid();
  montar(el, html`<main style="max-width:640px"><a href="#ruta">Volver a mi ruta</a><h1 style="margin-top:10px">${g.destinatario}</h1><p>${g.direccion}, ${g.ciudad}${g.referencia && html`<br><span class="nota">${g.referencia}</span>`}<br><b>${g.numero}</b> · ${g.bultos} ${g.bultos === 1 ? 'bulto' : 'bultos'} · ${g.descripcion} ${g.fragil && html`<span class="marca-f">FRÁGIL</span>`}</p>
    ${contacto(g)}
    <form novalidate>${g.por_cobrar > 0 && html`<fieldset class="sec"><legend>Cobra ${dinero(g.por_cobrar)}</legend><div class="f"><label>Forma de pago<select name="cobro_forma">${opciones({ '': 'Elige…', ...FORMAS })}</select></label><div class="a f" id="vou" hidden>${campoVoucher('cobro_referencia')}</div><label class="chk a"><input type="checkbox" name="cobrado"><span>Recibí el valor completo</span></label></div></fieldset>`}
    <fieldset class="sec"><legend>Quién recibe</legend><div class="f"><label class="a">Nombre completo<input name="recibe_nombre" autocomplete="off"></label><label>Cédula <small>(opcional)</small><input name="recibe_identificacion" inputmode="numeric" autocomplete="off"></label><label>Relación <small>(opcional)</small><select name="recibe_parentesco">${opciones({ '': 'Titular', Familiar: 'Familiar', Empleado: 'Empleado', Guardia: 'Guardia', Vecino: 'Vecino' })}</select></label></div></fieldset>
    <fieldset class="sec"><legend>3 fotos obligatorias</legend><div class="fotos">${Object.entries(FOTOS).map(([k, t]) => cajaFoto(k, t))}</div></fieldset>
    <fieldset class="sec"><legend>Ubicación</legend><div class="panel" id="gps" aria-live="polite">Buscando señal GPS…</div></fieldset>
    <fieldset class="sec"><legend>Observaciones</legend><label>Novedades o estado del paquete<textarea name="observaciones"></textarea></label></fieldset>
    <button class="b g r" type="submit">Registrar entrega</button><button class="b g s p" type="button" data-a="novedad" style="margin-top:10px">No se pudo entregar</button></form></main>`, {
    gps: () => cap.buscar(), ejemplo: () => cap.ejemplo(),
    novedad: () => noSePudo('No se pudo entregar', ['Local cerrado', 'Destinatario ausente', 'Dirección incorrecta', 'No quiso pagar', 'Rechazó el paquete', 'Paquete con daños'], motivo => ejecutar('novedad', { guia_id: g.id, motivo, ocurrio: new Date().toISOString() }, `Novedad ${g.numero}`)),
  });
  const f = el.querySelector('form'), cap = capturar(el), vou = g.por_cobrar > 0 && activarVoucher(f); if (vou) f.cobro_forma.onchange = () => el.querySelector('#vou').hidden = f.cobro_forma.value !== 'transferencia';
  alEnviar(f, async ({ cobrado, cobro_forma, cobro_referencia, gps_omitido_motivo, ...x }) => {
    const alto = cap.alto, { fotos, gps } = cap;
    if (g.por_cobrar > 0 && (!cobrado || !cobro_forma)) alto(`Registra el cobro de ${dinero(g.por_cobrar)} antes de entregar`, '[name=cobro_forma]');
    const tr = g.por_cobrar > 0 && cobro_forma === 'transferencia'; if (tr && !numeroVoucher(cobro_referencia)) alto('Escribe el número del voucher', '#vou'); if (tr && !vou.foto) alto('Agrega la foto o imagen del voucher', '#vou');
    if (x.recibe_nombre.length < 5 || !x.recibe_nombre.includes(' ')) alto('Escribe nombre y apellido de quien recibe', '[name=recibe_nombre]');
    const falta = Object.keys(FOTOS).find(k => !fotos[k]); if (falta) alto(`Falta la foto: ${FOTOS[falta].toLowerCase()}`, '.fotos');
    if (!gps && !gps_omitido_motivo) alto('Falta la ubicación. Reintenta o explica el motivo.', '#gps');
    const r = await ejecutar('entregar', { id, guia_id: g.id, ...x, ...(gps || {}), gps_omitido_motivo: gps ? null : gps_omitido_motivo, entregado_en: new Date().toISOString(), ...(g.por_cobrar > 0 ? { cobro_monto: +g.por_cobrar, cobro_forma, cobro_referencia: tr ? cobro_referencia : null } : {}), courier_id: yo.id, voucher: tr ? vou.foto : null, fotos }, `Entrega ${g.numero}`);
    aviso(r?.pendiente ? 'Entrega guardada en el teléfono. Se enviará al recuperar señal.' : 'Entrega registrada'); location.hash = 'ruta';
  });
  return cap.fin;
}
