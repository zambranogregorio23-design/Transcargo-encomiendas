import { html, crudo, montar, alEnviar, dialogo, datosDe, aviso, dinero, fechaHora, fecha, estado, opciones, uuid, ubicacion, guardarArchivo, ESTADOS, CONDICION, FORMAS, SRI, TIPO_ID, fotosEntrega } from '../ui.js';
import { errorIdentificacion, totales, xmlFactura } from '../sri.js';
import { svgBarras } from '../barcode.js';
import { ride } from '../pdf.js';
import { guiaTermica } from '../termica.js';
import { filasSiniestros } from './siniestros.js';
const num = v => Number(String(v ?? '').replace(',', '.')) || 0;
const mapa = (la, ln) => html`<a href="https://www.google.com/maps?q=${la},${ln}" target="_blank" rel="noopener">Ver en el mapa</a>`;
const provs = c => Object.fromEntries([['', 'Elige…'], ...c.provincias.map(p => [p.codigo, p.nombre])]);

/** Alta y edición de cliente. Devuelve el cliente guardado o null. */
export function formCliente(api, cat, yo, c = {}) {
  const d = c.direcciones?.[0] || {};
  const dl = dialogo(html`<form class="f" novalidate><h2 class="a">${c.id ? 'Editar cliente' : 'Cliente nuevo'}</h2>
    <label>Tipo de identificación<select name="tipo_identificacion">${opciones(Object.fromEntries(['05', '04', '06', '08'].map(k => [k, TIPO_ID[k]])), c.tipo_identificacion || '05')}</select></label>
    <label>Número<input name="identificacion" value="${c.identificacion}" inputmode="numeric" required></label>
    <label class="a">Nombre o razón social<input name="razon_social" value="${c.razon_social}" required></label>
    <label>Teléfono<input name="telefono" type="tel" value="${c.telefono}"></label><label>Correo para la factura<input name="correo" type="email" value="${c.correo}"></label>
    <label>Provincia<select name="provincia">${opciones(provs(cat), d.provincia)}</select></label><label>Ciudad<input name="ciudad" value="${d.ciudad}"></label>
    <label class="a">Dirección<input name="direccion" value="${d.direccion}"></label><label class="a">Referencia<input name="referencia" value="${d.referencia}"></label>
    <label>Latitud<input name="lat" value="${d.lat}" inputmode="text"></label><label>Longitud<input name="lng" value="${d.lng}" inputmode="text"></label>
    <div class="a"><button type="button" class="b s" data-gps>Usar mi ubicación actual</button><p class="nota">Úsalo solo si estás en el local del cliente.</p></div>
    ${yo.rol === 'admin' && html`<label>Crédito<select name="credito">${opciones({ no: 'Sin crédito', si: 'Aprobado' }, c.credito_aprobado ? 'si' : 'no')}</select></label><label>Cupo en dólares<input name="cupo" value="${c.cupo_credito || ''}" inputmode="decimal"></label>`}
    <p class="error a" role="alert"></p><div class="bs a"><button class="b" type="submit">Guardar cliente</button><button class="b s" type="button" data-cerrar>Cancelar</button></div></form>`);
  const f = dl.querySelector('form'), er = f.querySelector('.error');
  f.querySelector('[data-gps]').onclick = async () => { try { const u = await ubicacion(); f.lat.value = u.lat.toFixed(6); f.lng.value = u.lng.toFixed(6); } catch (e) { er.textContent = e.message; } };
  return new Promise(ok => { let r = null; dl.addEventListener('close', () => ok(r));
    alEnviar(f, async x => {
      er.textContent = errorIdentificacion(x.tipo_identificacion, x.identificacion) || (!x.razon_social && 'Escribe el nombre') || (x.correo && !/^\S+@\S+\.\S+$/.test(x.correo) && 'Revisa el correo') || (x.direccion && (!x.provincia || !x.ciudad) && 'Completa provincia y ciudad') || '';
      if (er.textContent) return;
      const { provincia, ciudad, direccion, referencia, lat, lng, credito, cupo, ...b } = x;
      try { r = await api.guardarCliente({ ...(c.id ? { id: c.id } : { id: uuid() }), ...b, direccion: [direccion, ciudad].filter(Boolean).join(', '), ...(yo.rol === 'admin' ? { credito_aprobado: credito === 'si', cupo_credito: num(cupo) } : {}), direcciones: direccion ? [{ id: d.id || uuid(), provincia, ciudad, direccion, referencia, lat: lat ? num(lat) : null, lng: lng ? num(lng) : null }] : [] }); dl.close(); }
      catch (e) { er.textContent = e.message; }
    }); });
}

// ───────── Nueva guía + factura ─────────
export async function nueva(el, api, codRec, yo) {
  const rec = codRec ? await api.recoleccion(codRec) : null; if (codRec && rec?.estado !== 'recolectada') { location.replace('#recolecciones'); return; }
  const cat = await api.catalogos(), v = { remitente: null, destinatario: null }, id = uuid(), LLAVE = 'borrador-guia';
  const radios = (n, o, sel) => Object.entries(o).map(([k, t]) => html`<label><input type="radio" name="${n}" value="${k}" ${k === sel ? crudo('checked') : ''}><span>${t}</span></label>`);
  montar(el, html`<main><h1>Nueva guía</h1>${rec && html`<p>Viene de la recolección <b>${rec.codigo}</b>, recogida el ${fechaHora(rec.recogido_en)}.</p>`}${!cat.empresa && html`<p class="error">Faltan los datos tributarios de la empresa. Por ahora se puede generar la guía sin factura.</p>`}<form class="guia" autocomplete="off" style="margin-top:20px">
    ${['remitente', 'destinatario'].map(q => html`<fieldset class="sec"><legend>${q === 'remitente' ? 'Quién envía' : 'Quién recibe'}</legend><div data-q="${q}"></div></fieldset>`)}
    <fieldset class="sec"><legend>Destino</legend><div class="f"><label>Provincia<select name="provincia_destino" required>${opciones(provs(cat))}</select></label><label>Ciudad<input name="ciudad_destino" required></label><label class="a">Dirección de entrega<input name="direccion_destino" required></label><label class="a">Referencia<input name="referencia_destino"></label></div></fieldset>
    <fieldset class="sec"><legend>Paquete</legend><div class="f"><label class="a">Descripción detallada<textarea name="descripcion" required placeholder="Qué contiene, material, color o serie"></textarea></label><label>Bultos<input name="bultos" type="number" inputmode="numeric" min="1" max="999" value="1" required></label><label>Peso en kg <small>(opcional)</small><input name="peso_kg" inputmode="decimal"></label><label>Valor declarado <small>(opcional)</small><input name="valor_declarado" inputmode="decimal"></label>
      <div><span class="lb">¿Mercadería frágil?</span><div class="seg"><label class="fr"><input type="radio" name="fragil" value="si"><span>Sí</span></label><label><input type="radio" name="fragil" value="no" checked><span>No</span></label></div></div></div></fieldset>
    <fieldset class="sec"><legend>Cobro</legend><div class="f"><label>Servicio<select name="servicio">${opciones(Object.fromEntries(cat.servicios.filter(s => s.codigo !== 'EMBALAJE').map(s => [s.codigo, `${s.nombre} (IVA ${+s.iva_tarifa}%)`])))}</select></label><label>Valor del envío<input name="flete" inputmode="decimal" required placeholder="0.00"></label><label>Descuento<input name="descuento" inputmode="decimal" placeholder="0.00"></label><label>Embalaje <small>(IVA 15%)</small><input name="embalaje" inputmode="decimal" placeholder="0.00"></label>
      <div class="a"><span class="lb">Condición de pago</span><div class="seg">${radios('condicion', CONDICION, 'pagada')}</div><p class="nota" id="nc"></p></div>
      <label data-pago>Forma de pago<select name="forma_pago">${opciones(FORMAS)}</select></label><label data-pago>Referencia <small>(si es transferencia o tarjeta)</small><input name="referencia_pago"></label></div></fieldset>
    <fieldset class="sec"><legend>Factura electrónica</legend><div class="f">${yo.rol === 'admin' && html`<label>Oficina de emisión<select name="oficina_id">${opciones(Object.fromEntries(cat.oficinas.map(o => [o.id, o.nombre])))}</select></label>`}<label>Facturar ahora<select name="facturar">${opciones({ si: 'Sí, emitir factura', no: 'No, solo guía' })}</select></label></div><div class="panel" id="sri" style="margin-top:14px"></div></fieldset>
    <div class="total"><div><small id="det"></small><b id="tot">$0.00</b></div><button class="b r" type="submit">Generar guía</button></div></form></main>`, {
    async elegir(b) { const q = b.closest('[data-q]').dataset.q; poner(q, b._c); }, quitar(b) { poner(b.closest('[data-q]').dataset.q, null); },
    async crear(b) { const q = b.closest('[data-q]').dataset.q, t = b.closest('[data-q]').querySelector('input')?.value || ''; const c = await formCliente(api, cat, yo, /^\d/.test(t) ? { identificacion: t, tipo_identificacion: t.length === 13 ? '04' : '05' } : { razon_social: t }); if (c) poner(q, c); },
  });
  const f = el.querySelector('form'), $ = s => el.querySelector(s);
  function poner(q, c) {
    v[q] = c; const z = $(`[data-q=${q}]`);
    if (c) z.innerHTML = String(html`<div class="panel eleg" style="margin:0"><div><b>${c.razon_social}</b><br><span class="nota">${TIPO_ID[c.tipo_identificacion]} ${c.identificacion}${c.telefono && ` · ${c.telefono}`}${c.credito_aprobado && ` · Cupo ${dinero(c.cupo_credito)}`}</span></div><button type="button" class="b s" data-a="quitar">Cambiar</button></div>`);
    else { z.innerHTML = String(html`<label>Buscar por nombre, cédula o RUC<input type="search" placeholder="Escribe para buscar"></label><div class="sug" hidden></div><button type="button" class="b s" data-a="crear" style="margin-top:8px">Cliente nuevo</button>`);
      const i = z.querySelector('input'), s = z.querySelector('.sug'); let t; const bus = async () => { const l = (await api.clientes(i.value.trim())).filter(c => q === 'remitente' || c.tipo_identificacion !== '07'); s.hidden = false; s.innerHTML = String(l.length ? html`<ul class="lista">${l.map(c => html`<li><button type="button" class="it" data-a="elegir"><span><b>${c.razon_social}</b><span class="nota">${c.identificacion}</span></span><span class="nota">${c.direcciones?.[0]?.ciudad}</span></button></li>`)}</ul>` : html`<p class="nota" style="padding:10px 0">Sin resultados. Crea el cliente.</p>`); s.querySelectorAll('.it').forEach((b, k) => b._c = l[k]); };
      i.oninput = () => { clearTimeout(t); t = setTimeout(() => bus().catch(e => aviso(e.message, true)), 220); }; i.onfocus = i.oninput; }
    if (q === 'destinatario' && c?.direcciones?.[0]) { const d = c.direcciones[0]; f.provincia_destino.value = d.provincia; f.ciudad_destino.value = d.ciudad; f.direccion_destino.value = d.direccion; f.referencia_destino.value = d.referencia || ''; }
    calcular();
  }
  function lineas(x) { const l = [{ servicio: x.servicio, cantidad: 1, precio: num(x.flete), descuento: num(x.descuento), descripcion: `${cat.servicios.find(s => s.codigo === x.servicio).nombre} a ${x.ciudad_destino || '…'}` }]; if (num(x.embalaje)) l.push({ servicio: 'EMBALAJE', cantidad: 1, precio: num(x.embalaje) }); return l; }
  function calcular() {
    const x = { facturar: 'no', ...datosDe(f) }, t = totales(lineas(x), cat.servicios), pag = x.condicion === 'al_cobro' ? v.destinatario : v.remitente, o = cat.oficinas.find(o => o.id === (x.oficina_id || yo.oficina_id)), p = cat.puntos.find(p => p.oficina_id === o?.id);
    $('#tot').textContent = dinero(t.total); $('#det').textContent = `Subtotal ${dinero(t.sin)} + IVA ${dinero(t.iva)}`;
    el.querySelectorAll('[data-pago]').forEach(e => e.hidden = x.condicion !== 'pagada');
    $('#nc').textContent = { pagada: 'Entra a la caja de hoy.', al_cobro: 'Paga quien recibe. El courier no podrá cerrar la entrega sin registrar el cobro.', credito: !v.remitente ? 'Se descuenta del cupo de quien envía.' : v.remitente.credito_aprobado ? `Cupo aprobado: ${dinero(v.remitente.cupo_credito)}` : 'Este cliente no tiene crédito aprobado.' }[x.condicion];
    $('#sri').innerHTML = String(x.facturar === 'no' ? html`<p class="nota">Se genera solo la guía. Quedará sin factura asociada.</p>` : html`<dl class="datos" style="border:0;margin:0;padding:0"><div><dt>Establecimiento</dt><dd>${o?.establecimiento}</dd></div><div><dt>Punto de emisión</dt><dd>${p?.codigo}</dd></div><div><dt>Secuencial y clave de acceso</dt><dd>Se asignan al generar</dd></div><div><dt>Comprador</dt><dd>${pag ? pag.razon_social : 'Por elegir'}</dd></div><div><dt>Identificación</dt><dd>${pag ? `${pag.tipo_identificacion} · ${pag.identificacion}` : '-'}</dd></div><div><dt>Correo</dt><dd>${pag ? pag.correo || 'Sin correo' : '-'}</dd></div></dl>`);
    if (!rec) try { sessionStorage.setItem(LLAVE, JSON.stringify({ x, v })); } catch { /* */ }
  }
  let b; if (!rec) try { b = JSON.parse(sessionStorage.getItem(LLAVE)); } catch { /* */ }          // recupera lo escrito si se recarga
  poner('remitente', rec?.cliente || b?.v.remitente || null); poner('destinatario', b?.v.destinatario || null);
  if (b) { for (const [k, w] of Object.entries(b.x)) { const c = f.elements[k]; if (c) c.value = w; } calcular(); }
  if (rec) { if (f.oficina_id) f.oficina_id.value = rec.oficina_id; f.descripcion.value = rec.descripcion; f.bultos.value = rec.bultos_recogidos; el.querySelector('[data-q=remitente] [data-a=quitar]').hidden = true; }
  if (!cat.empresa) { f.facturar.value = 'no'; f.facturar.disabled = true; } calcular();
  f.addEventListener('input', calcular); f.addEventListener('change', calcular);
  alEnviar(f, async x => {
    if (!v.remitente || !v.destinatario) throw new Error('Elige quién envía y quién recibe');
    if (!num(x.flete)) throw new Error('Escribe el valor del envío');
    const r = await api.crearGuia({ id, oficina_id: x.oficina_id || yo.oficina_id, remitente_id: v.remitente.id, destinatario_id: v.destinatario.id, pagador_id: (x.condicion === 'al_cobro' ? v.destinatario : v.remitente).id,
      provincia_destino: x.provincia_destino, ciudad_destino: x.ciudad_destino, direccion_destino: x.direccion_destino, referencia_destino: x.referencia_destino, destino_lat: v.destinatario.direcciones?.[0]?.lat ?? null, destino_lng: v.destinatario.direcciones?.[0]?.lng ?? null,
      descripcion: x.descripcion, bultos: +x.bultos, peso_kg: num(x.peso_kg) || null, valor_declarado: num(x.valor_declarado) || null, fragil: x.fragil === 'si', condicion: x.condicion, forma_pago: x.condicion === 'pagada' ? x.forma_pago : null, referencia_pago: x.referencia_pago || null, facturar: x.facturar === 'si', recoleccion_id: rec?.id || null, detalles: lineas(x) });
    try { sessionStorage.removeItem(LLAVE); } catch { /* */ }
    aviso(`Guía ${r.numero} generada`); location.hash = 'guia-' + r.numero;
  });
}

// ───────── Lista y detalle ─────────
export async function guias(el, api) {
  montar(el, html`<main><h1>Guías</h1><form class="f" style="margin:16px 0"><label>Buscar<input name="q" type="search" placeholder="Número o destinatario"></label><label>Estado<select name="estado">${opciones({ '': 'Todos', ...ESTADOS })}</select></label></form><div id="l"></div></main>`);
  const f = el.querySelector('form'); let t;
  const ver = async () => { const l = await api.guias(datosDe(f)); el.querySelector('#l').innerHTML = String(l.length ? html`<ul class="lista">${l.map(g => html`<li><a class="it" href="#guia-${g.numero}"><span><span class="num">${g.numero}</span> ${g.fragil && html`<span class="marca-f">FRÁGIL</span>`}<br><span class="nota">${g.destinatario_nombre}, ${g.ciudad_destino}</span></span><span>${estado(g.estado)}<br><b>${dinero(g.total)}</b></span></a></li>`)}</ul>` : html`<p>No hay guías con ese filtro.</p>`); };
  f.oninput = () => { clearTimeout(t); t = setTimeout(() => ver().catch(e => aviso(e.message, true)), 220); }; f.onsubmit = e => e.preventDefault(); await ver();
}
export async function detalle(el, api, numero, yo) {
  const g = await api.guia(numero); if (!g) { montar(el, html`<main><h1>Guía no disponible</h1><p>No existe o pertenece a otra oficina.</p><a class="b" href="#guias">Ver guías</a></main>`); return; }
  const [cat, danos] = await Promise.all([api.catalogos(), api.siniestros(g.numero).catch(() => [])]), fa = g.factura, saldo = Math.round((g.total - g.pagado) * 100) / 100, e = g.entrega;
  const recargar = () => detalle(el, api, numero, yo);
  montar(el, html`<main><div class="eleg" style="margin-bottom:18px"><h1 style="margin:0">Guía ${g.numero}</h1>${estado(g.estado)}</div><div class="dos"><div>
    <div class="etq"><div class="eleg"><span class="eleg"><img src="marca.svg" alt="" height="34"><b>TRANSCARGO S.A</b></span><span>${g.bultos} ${g.bultos === 1 ? 'bulto' : 'bultos'}</span></div><hr><div class="d">${g.ciudad_destino}</div><b>${g.destinatario_nombre}</b><br>${g.direccion_destino}<br>${g.destinatario_telefono}<div class="bs" style="margin:10px 0">${g.fragil && html`<span class="marca-f">FRÁGIL</span>`}${g.condicion === 'al_cobro' && html`<b>COBRAR ${dinero(g.total)}</b>`}</div>${crudo(svgBarras(g.numero))}<div class="n">${g.numero}</div></div>
    <div class="bs" style="margin:14px 0 24px"><button class="b" data-a="ter">Imprimir guía</button>${fa && html`<button class="b s" data-a="ride">Factura PDF</button><button class="b s" data-a="xml">XML</button>`}</div></div>
    <div><h2>Cobro</h2><dl class="datos" style="margin-top:0"><div><dt>Total</dt><dd>${dinero(g.total)}</dd></div><div><dt>Condición</dt><dd>${CONDICION[g.condicion]}</dd></div><div><dt>Saldo</dt><dd>${dinero(saldo)}</dd></div></dl>
    ${saldo > 0 && g.condicion === 'pagada' && g.estado === 'generada' && html`<p class="panel">El cliente la marcó como cancelada. Cobra ${dinero(saldo)} y regístralo: hasta entonces no puede salir a bodega.</p>`}
    ${saldo > 0 && g.estado !== 'anulada' && (g.condicion === 'credito' || g.estado !== 'en_ruta') && html`<button class="b s" data-a="cobrar" style="margin-bottom:20px">Registrar cobro</button>`}
    ${g.lineas?.length > 0 && html`<h2>Bultos acordados</h2><table style="margin-bottom:20px">${[...g.lineas].sort((a, b) => a.linea - b.linea).map(b => html`<tr><td>${b.cantidad} × ${b.nombre}</td><td class="der">${dinero(b.precio)}</td></tr>`)}</table><p class="nota">La generó el cliente desde su portal.</p>`}
    <h2>Factura</h2>${fa ? html`<div class="panel"><b>${fa.numero}</b> · ${SRI[fa.estado_sri]}<br><span class="nota">${fecha(fa.fecha_emision)} · ambiente de ${+fa.ambiente === 2 ? 'producción' : 'pruebas'}<br>${fa.comprador_razon_social}, ${fa.comprador_identificacion}<br>Subtotal ${dinero(fa.total_sin_impuestos)} · IVA ${dinero(fa.total_iva)}</span><p style="margin:8px 0 0;overflow-wrap:anywhere"><span class="nota">Clave de acceso</span><br>${fa.clave_acceso}</p></div>` : html`<p class="nota">Esta guía no tiene factura.</p>`}</div></div>
    ${danos.length > 0 && html`<h2>Siniestros</h2>${filasSiniestros(danos)}<div style="height:18px"></div>`}
    ${e && html`<h2>Constancia de entrega</h2><div class="panel"><b>${e.recibe_nombre}</b>${e.recibe_identificacion && ` · ${e.recibe_identificacion}`}${e.recibe_parentesco && ` · ${e.recibe_parentesco}`}<br><span class="nota">${fechaHora(e.entregado_en)} ${e.lat != null ? mapa(e.lat, e.lng) : `· Sin GPS: ${e.gps_omitido_motivo}`}${e.observaciones && html`<br>${e.observaciones}`}</span><p style="margin:8px 0"><b>${e.verificada_en ? `Guía firmada verificada el ${fechaHora(e.verificada_en)}` : 'Falta entregar la guía firmada en la matriz'}</b></p>${fotosEntrega(e.fotos)}</div>`}
    <h2>Historial</h2><ul class="hist">${[...g.eventos].reverse().map(x => html`<li><time>${fechaHora(x.ocurrio_en)}</time><span>${x.detalle}${x.nota_interna && html`<br><span class="nota">${x.nota_interna}</span>`}</span></li>`)}</ul>
    ${['generada', 'en_bodega'].includes(g.estado) && html`<button class="b s p" data-a="anular" style="margin-top:18px">Anular guía</button>`}</main>`, {
    ter: () => guiaTermica(g, cat), ride: () => ride(g, cat.empresa), xml: () => guardarArchivo(`${fa.clave_acceso}.xml`, new Blob([xmlFactura({ factura: fa, empresa: cat.empresa, oficina: g.oficina, guia: g })], { type: 'application/xml' })),
    cobrar() { const d = dialogo(html`<form class="f"><h2 class="a">Registrar cobro</h2><label>Monto<input name="monto" inputmode="decimal" value="${saldo.toFixed(2)}" required></label><label>Forma<select name="forma">${opciones(FORMAS)}</select></label><label class="a">Referencia<input name="referencia"></label><div class="bs a"><button class="b" type="submit">Registrar</button><button type="button" class="b s" data-cerrar>Cancelar</button></div></form>`); alEnviar(d.querySelector('form'), async x => { await api.cobrar({ guia_id: g.id, monto: num(x.monto), forma: x.forma, referencia: x.referencia }); d.close(); aviso('Cobro registrado'); await recargar(); }); },
    anular() { const d = dialogo(html`<form class="f"><h2 class="a">Anular ${g.numero}</h2><p class="a">No se puede deshacer.${g.pagado > 0 && ` Se registrará la devolución de ${dinero(g.pagado)}.`}</p><label class="a">Motivo<input name="m" required minlength="5"></label><div class="bs a"><button class="b r" type="submit">Anular guía</button><button type="button" class="b s" data-cerrar>Conservar</button></div></form>`); alEnviar(d.querySelector('form'), async x => { await api.anular(g.id, x.m); d.close(); aviso('Guía anulada'); await recargar(); }); },
  });
}

// ───────── Clientes ─────────
export async function clientes(el, api, _a, yo) {
  const cat = await api.catalogos(); let l = [], t;
  montar(el, html`<main><div class="eleg"><h1>Clientes</h1><button class="b" data-a="nuevo">Cliente nuevo</button></div><label style="margin:14px 0">Buscar<input id="q" type="search" placeholder="Nombre, cédula o RUC"></label><div id="l"></div></main>`, {
    async nuevo() { if (await formCliente(api, cat, yo)) { aviso('Cliente guardado'); await ver(); } },
    async abrir(b) { const c = l[b.dataset.i], h = await api.historial(c.id), d = c.direcciones?.[0]; const dl = dialogo(html`<h2>${c.razon_social}</h2><p>${TIPO_ID[c.tipo_identificacion]} ${c.identificacion}<br>${c.telefono} · ${c.correo}</p>${d && html`<p>${d.direccion}, ${d.ciudad}<br><span class="nota">${d.referencia} ${d.lat != null && mapa(d.lat, d.lng)}</span></p>`}<p>${c.credito_aprobado ? `Crédito aprobado, cupo ${dinero(c.cupo_credito)}` : 'Sin crédito aprobado'}</p><h3>Últimos envíos</h3><ul class="lista" style="margin:8px 0 16px">${h.slice(0, 8).map(g => html`<li><a class="it" href="#guia-${g.numero}" data-cerrar><span><b>${g.numero}</b><span class="nota">${fecha(g.creado_en)}, ${g.ciudad_destino}</span></span>${estado(g.estado)}</a></li>`)}${!h.length && html`<li class="nota" style="padding:10px 0">Aún no tiene envíos.</li>`}</ul><div class="bs">${c.tipo_identificacion !== '07' && html`<button class="b" data-ed>Editar</button>`}<button class="b s" data-cerrar>Cerrar</button></div>`);
      const ed = dl.querySelector('[data-ed]'); if (ed) ed.onclick = async () => { dl.close(); if (await formCliente(api, cat, yo, c)) { aviso('Cliente guardado'); await ver(); } }; },
  });
  const q = el.querySelector('#q'), ver = async () => { l = await api.clientes(q.value.trim()); el.querySelector('#l').innerHTML = String(l.length ? html`<ul class="lista">${l.map((c, i) => html`<li><button class="it" data-a="abrir" data-i="${i}"><span><b>${c.razon_social}</b><span class="nota">${c.identificacion}</span></span><span class="nota">${c.direcciones?.[0]?.ciudad}${c.credito_aprobado && html`<br>Crédito`}</span></button></li>`)}</ul>` : html`<p>Sin resultados.</p>`); };
  q.oninput = () => { clearTimeout(t); t = setTimeout(() => ver().catch(e => aviso(e.message, true)), 220); }; await ver();
}
