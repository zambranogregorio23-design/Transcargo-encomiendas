import { html, crudo, montar, aviso, opciones, alEnviar, uuid, fechaHora, dialogo, estado } from '../ui.js';
import { DEMO } from '../config.js';
import { abrirCamara, leerFoto } from '../scanner.js';
import { ejecutar } from '../offline.js';
import { manifiesto, manifiestoCSV, nViaje } from '../pdf.js';
import { marcaS } from './siniestros.js';
import { manifiestoTermico } from '../termica.js';
/** Lector compartido: láser (teclado + Enter), cámara, foto del código o escritura manual. */
export const lector = html`<div class="visor" hidden><video muted playsinline></video></div><form class="lect"><input id="lec" name="c" aria-label="Código de guía" placeholder="Escanea o escribe el código" autocomplete="off" autocapitalize="characters" enterkeyhint="done"><button class="b" type="submit">Registrar</button></form><div class="bs" style="margin:10px 0 18px"><button type="button" class="b s" data-a="camara">Usar cámara</button><label class="b s" style="position:relative;overflow:hidden">Foto del código<input type="file" accept="image/*" capture="environment" style="position:absolute;inset:0;opacity:0"></label></div>`;
export function activarLector(el, alLeer) {
  const i = el.querySelector('#lec'), vis = el.querySelector('.visor'); let parar = null;
  const usar = c => alLeer(c.trim()).catch(e => { navigator.vibrate?.([90, 60, 90]); aviso(e.message, true); });
  el.querySelector('.lect').addEventListener('submit', e => { e.preventDefault(); const c = i.value; i.value = ''; i.focus(); if (c.trim()) usar(c); });
  el.querySelector('[type=file]').onchange = async e => { const a = e.target.files[0]; e.target.value = ''; if (a) try { await usar(await leerFoto(a)); } catch (x) { aviso(x.message, true); } };
  if (matchMedia('(pointer:fine)').matches) i.focus();
  return { async camara(b) { if (parar) { parar(); parar = null; vis.hidden = true; b.textContent = 'Usar cámara'; return; } vis.hidden = false; try { parar = await abrirCamara(vis.querySelector('video'), usar); b.textContent = 'Cerrar cámara'; } catch (e) { vis.hidden = true; throw e; } }, parar: () => parar?.() };
}
export async function recepcion(el, api) {
  const hechos = []; let lec; let esp = await api.porRecibir().catch(() => []);
  const pintaEsp = () => el.querySelector('#esp').innerHTML = String(esp.length ? html`<section class="panel"><h2>Por llegar: ${esp.length}</h2>${DEMO && html`<p class="nota">En la demostración, toca una guía para simular la lectura.</p>`}<ul class="lista">${esp.map(g => html`<li><button type="button" class="it" ${DEMO ? crudo('data-a="ej"') : crudo('disabled style="cursor:default"')} data-n="${g.numero}"><span><b class="num">${g.numero}</b><span class="nota">De ${g.oficina} a ${g.destino} · ${fechaHora(g.enviada_en)}</span></span><span>${g.bultos} b.${g.fragil && html`<br><span class="marca-f">FRÁGIL</span>`}</span></button></li>`)}</ul></section>` : '');
  const pinta = () => { el.querySelector('#h').innerHTML = String(hechos.length ? html`<h2>Escaneadas ahora: ${hechos.length}</h2><ul class="lista">${hechos.map(h => html`<li class="it" style="cursor:default"><span><span class="num">${h.n}</span><span class="nota">${h.t}</span></span><a class="b s" href="#siniestros-nuevo-${h.n}">Reportar daño</a></li>`)}</ul>` : ''); };
  const leer = async codigo => {
    const r = await ejecutar('recibir', { codigo, ocurrio: new Date().toISOString() }, `Recepción ${codigo}`), n = r.numero || codigo.toUpperCase();
    hechos.unshift({ n, t: r.pendiente ? 'Guardada, por enviar' : r.repetida ? 'Ya estaba en bodega' : 'En bodega' }); pinta(); esp = esp.filter(g => g.numero !== n); pintaEsp();
    aviso(r.pendiente ? `${n} guardada en el teléfono` : r.repetida ? `${n} ya estaba en bodega` : `${n} en bodega`);
  };
  montar(el, html`<main style="max-width:640px"><h1>Recepción en bodega</h1><p class="nota">Cada lectura pasa la guía a “En bodega” y el cliente lo ve en el portal.</p><div style="height:12px"></div>${lector}<div id="esp"></div><div id="h" aria-live="polite"></div></main>`, { camara: b => lec.camara(b), ej: b => leer(b.dataset.n) });
  pintaEsp(); lec = activarLector(el, leer); return () => lec.parar();
}
const camposViaje = (cat, cou, veh, v = {}, per = []) => html`<label>Destino del viaje<select name="provincia_destino" required>${opciones({ '': 'Elige…', ...Object.fromEntries(cat.provincias.map(p => [p.codigo, p.nombre])) }, v.provincia_destino)}</select></label><label>Placa<input name="placa" list="placas" value="${v.placa}" required placeholder="ABC-1234" autocapitalize="characters" autocomplete="off"><datalist id="placas">${veh.map(v => html`<option value="${v.placa}">${v.chofer}</option>`)}</datalist></label><label>Chofer<input name="chofer" list="choferes" value="${v.chofer}" required autocomplete="off"><datalist id="choferes">${per.filter(p => p.cargo === 'Chofer').map(p => html`<option value="${p.nombre}"></option>`)}</datalist></label><label>Courier<select name="courier_id" required>${opciones({ '': 'Elige…', ...Object.fromEntries(cou.map(c => [c.id, c.nombre])), otro: 'Sin courier: va a otra bodega' }, v.id ? v.courier_id || 'otro' : '')}</select></label><label>Ayudante <small>(opcional)</small><input name="ayudante" list="ayudantes" value="${v.ayudante === 'Sin ayudante' ? '' : v.ayudante}" autocomplete="off"><datalist id="ayudantes">${per.filter(p => p.cargo === 'Ayudante').map(p => html`<option value="${p.nombre}"></option>`)}</datalist></label><label>Hora de salida <small>${v.id ? '' : '(vacía = ahora)'}</small><input type="datetime-local" name="salida_en" value="${v.salida_en && local(v.salida_en)}"></label><label>Costo del viaje <small>(opcional, para ver el margen)</small><input name="costo" inputmode="decimal" placeholder="0.00" value="${v.costo_viaje}"></label>`;
const local = d => new Date(new Date(d) - 5 * 36e5).toISOString().slice(0, 16);        // hora de Ecuador continental
const sugerirChofer = (f, veh) => f.placa.onchange = () => { const v = veh.find(v => v.placa === f.placa.value.toUpperCase()); if (v) f.chofer.value = v.chofer; };
function datosViaje(x) {
  const placa = x.placa.toUpperCase().replace(/\s/g, ''); if (!/^[A-Z]{2,3}-?\d{3,4}[A-Z]?$/.test(placa)) throw new Error('Revisa la placa, por ejemplo ABC-1234');
  const courier_id = x.courier_id === 'otro' ? null : x.courier_id;
  return { provincia_destino: x.provincia_destino, placa, chofer: x.chofer, courier_id, ayudante: x.ayudante || 'Sin ayudante', costo_viaje: x.costo ? +x.costo.replace(',', '.') : null, salida_en: x.salida_en ? x.salida_en + ':00-05:00' : null };
}
export async function despacho(el, api) {
  const [danos, inv, cat, cou, veh, per] = await Promise.all([api.siniestros().catch(() => []), api.inventario(), api.catalogos(), api.couriers(), api.vehiculos().catch(() => []), api.personalViaje().catch(() => [])]), sel = new Set(), id = uuid(); let lec;
  const grupos = cat.provincias.map(p => ({ ...p, g: inv.filter(g => g.provincia === p.codigo) })).filter(p => p.g.length).sort((a, b) => b.g.length - a.g.length);
  const marcar = (g, si) => { si ? sel.add(g.id) : sel.delete(g.id); const c = el.querySelector(`[value="${g.id}"]`); if (c) c.checked = si; cuenta(); };
  const cuenta = () => { const s = inv.filter(g => sel.has(g.id)); el.querySelector('#n').textContent = `${s.length} ${s.length === 1 ? 'guía' : 'guías'}`; el.querySelector('#nb').textContent = `${s.reduce((a, g) => a + g.bultos, 0)} bultos para cargar`; const p = new Set(s.map(g => g.provincia)); const d = el.querySelector('[name=provincia_destino]'); if (p.size === 1) d.value = [...p][0]; };
  montar(el, html`<main style="max-width:760px"><h1>Clasificar y dar salida</h1>${!inv.length ? html`<p>No hay guías en tu bodega. Recíbelas primero en Recepción.</p>` : html`<p class="nota">La carga está agrupada por provincia. Escanea o marca lo que sube a un mismo carro.</p><div style="height:12px"></div>${lector}
    ${grupos.map(p => html`<section style="margin-bottom:22px"><div class="eleg"><h2 style="margin:0">${p.nombre}</h2><button type="button" class="b s" data-a="todo" data-p="${p.codigo}">Marcar ${p.g.length}</button></div><ul class="lista" style="margin-top:8px">${p.g.map(g => html`<li><label class="it chk"><input type="checkbox" value="${g.id}"><span style="flex:1;text-align:start"><b class="num">${g.numero}</b><span class="nota">${g.destino} · ${g.descripcion}<br>${g.courier && `Courier: ${g.courier}`}</span></span><span>${g.bultos} b.<br>${g.fragil && html`<span class="marca-f">FRÁGIL</span>`}${danos.filter(s => s.guia === g.numero && s.estado !== 'descartado').slice(0, 1).map(s => html`<br>${marcaS(s.estado)}`)}</span></label></li>`)}</ul></section>`)}
    <form class="desp"><h2>Carro y courier</h2><div class="f" style="margin-bottom:20px">${camposViaje(cat, cou, veh, {}, per)}</div>
    <div class="total"><div><b id="n">0 guías</b><small id="nb">Nada marcado</small></div><button class="b r" type="submit">Dar salida</button></div></form>`}</main>`, { camara: b => lec.camara(b), todo(b) { inv.filter(g => g.provincia === b.dataset.p).forEach(g => marcar(g, true)); } });
  if (!inv.length) return;
  lec = activarLector(el, async c => { const k = c.toUpperCase().replace(/[^0-9A-Z]/g, ''), g = inv.find(g => g.numero === k); if (!g) throw new Error(`${k} no está en tu bodega`); if (sel.has(g.id)) return aviso(`${k} ya estaba marcada`); marcar(g, true); aviso(`${k} marcada, ${g.bultos} bultos`); });
  el.addEventListener('change', e => { if (e.target.type === 'checkbox') marcar(inv.find(g => g.id === e.target.value), e.target.checked); });
  const f = el.querySelector('.desp'); sugerirChofer(f, veh);
  alEnviar(f, async x => {
    if (!sel.size) throw new Error('Escanea o marca al menos una guía');
    const r = await api.despachar({ id, ...datosViaje(x), guias: [...sel] });
    aviso(`Viaje ${nViaje(r.numero)}: ${r.guias} ${r.guias === 1 ? 'guía' : 'guías'} en ruta`); location.hash = 'viajes-' + r.numero;
  });
  return () => lec.parar();
}

// ───────── Oficina: salida de la mercadería hacia bodega ─────────
export async function salida(el, api, _a, yo) {
  const [l, cat] = await Promise.all([api.porEnviar(), api.catalogos()]), pend = l.filter(g => !g.enviada_bodega_en), cam = l.filter(g => g.enviada_bodega_en), sel = new Set(); let lec;
  const bod = id => cat.oficinas.find(o => o.id === id)?.nombre, def = (cat.oficinas.find(o => o.es_matriz) || {}).id || yo.oficina_id;
  const cuenta = () => { el.querySelector('#n').textContent = `${sel.size} ${sel.size === 1 ? 'guía' : 'guías'}`; el.querySelector('#nb').textContent = `${pend.filter(g => sel.has(g.id)).reduce((a, g) => a + g.bultos, 0)} bultos`; };
  const marcar = (g, si) => { si ? sel.add(g.id) : sel.delete(g.id); el.querySelector(`[value="${g.id}"]`).checked = si; cuenta(); };
  montar(el, html`<main style="max-width:760px"><h1>Salida a bodega</h1>${pend.length ? html`<p class="nota">Escanea o marca las guías que entregas a bodega.</p><div style="height:12px"></div>${lector}
    <div class="eleg"><h2 style="margin:0">En oficina: ${pend.length}</h2><button type="button" class="b s" data-a="todo">Marcar todas</button></div><ul class="lista" style="margin:8px 0 22px">${pend.map(g => html`<li><label class="it chk"><input type="checkbox" value="${g.id}"><span style="flex:1;text-align:start"><b class="num">${g.numero}</b><span class="nota">${g.destinatario_nombre}, ${g.ciudad_destino}</span></span><span>${g.bultos} b.${g.fragil && html`<br><span class="marca-f">FRÁGIL</span>`}</span></label></li>`)}</ul>
    <form class="env"><label style="margin-bottom:20px">Bodega que recibe<select name="bodega" required>${opciones(Object.fromEntries(cat.oficinas.map(o => [o.id, o.nombre])), def)}</select></label><div class="total"><div><b id="n">0 guías</b><small id="nb">0 bultos</small></div><button class="b" type="submit">Dar salida</button></div></form>` : html`<p>No hay mercadería pendiente de enviar a bodega.</p>`}
    ${cam.length > 0 && html`<h2 style="margin-top:28px">En camino, bodega aún no recibe: ${cam.length}</h2><ul class="lista">${cam.map(g => html`<li><a class="it" href="#guia-${g.numero}"><span><b class="num">${g.numero}</b><span class="nota">Hacia bodega ${bod(g.bodega_destino_id)}</span></span><span class="nota">${fechaHora(g.enviada_bodega_en)}</span></a></li>`)}</ul>`}</main>`, { camara: b => lec.camara(b), todo: () => pend.forEach(g => marcar(g, true)) });
  if (!pend.length) return;
  lec = activarLector(el, async c => { const k = c.toUpperCase().replace(/[^0-9A-Z]/g, ''), g = pend.find(g => g.numero === k); if (!g) throw new Error(`${k} no está pendiente en tu oficina`); marcar(g, true); aviso(`${k} marcada, ${g.bultos} ${g.bultos === 1 ? 'bulto' : 'bultos'}`); });
  el.addEventListener('change', e => { if (e.target.type === 'checkbox') marcar(pend.find(g => g.id === e.target.value), e.target.checked); });
  alEnviar(el.querySelector('.env'), async x => { if (!sel.size) throw new Error('Escanea o marca al menos una guía'); const n = await api.enviarABodega([...sel], x.bodega); aviso(`${n} ${n === 1 ? 'guía salió' : 'guías salieron'} hacia bodega`); lec.parar(); await salida(el, api, _a, yo); });
  return () => lec.parar();
}

// ───────── Viajes: manifiesto, verificación y corrección ─────────
const bultos = v => v.guias.reduce((a, g) => a + g.bultos, 0);
export async function viajes(el, api, num, yo) {
  const l = await api.viajes();
  if (num) { const v = l.find(v => String(v.numero) === num); if (v) return viaje(el, api, v, yo); location.replace('#viajes'); return; }
  montar(el, html`<main style="max-width:760px"><h1>Viajes</h1>${l.length ? html`<ul class="lista" style="margin-top:14px">${l.map(v => html`<li><a class="it" href="#viajes-${v.numero}"><span><b>${v.placa} → ${v.destino}</b><span class="nota">${nViaje(v.numero)} · ${v.courier || 'Sin courier'}<br>${v.guias.length} ${v.guias.length === 1 ? 'guía' : 'guías'}, ${bultos(v)} bultos</span></span><span class="nota">${fechaHora(v.salida_en)}<br><b style="color:var(--ink)">${v.anulado ? 'Anulado' : v.guias.some(g => g.activa) ? 'En curso' : 'Terminado'}</b></span></a></li>`)}</ul>` : html`<p>Aún no hay viajes. Se crean al dar salida en Despacho.</p>`}</main>`);
}
function viaje(el, api, v, yo) {
  const curso = !v.anulado && v.guias.some(g => g.activa), visto = new Set(); let lec;
  const reabrir = async () => { lec?.parar(); await viajes(el, api, String(v.numero), yo); };
  montar(el, html`<main style="max-width:760px"><a href="#viajes">Todos los viajes</a><div class="eleg" style="margin-top:10px"><h1>${v.placa}</h1><span class="num">${nViaje(v.numero)}</span></div>${v.version > 1 && html`<p><b>Corregido, versión ${v.version}.</b> Imprime el manifiesto nuevo y retira el anterior.</p>`}${v.anulado && html`<p class="error">Este viaje fue anulado.</p>`}
    <dl class="datos"><div><dt>Salida</dt><dd>${fechaHora(v.salida_en)}</dd></div><div><dt>Destino</dt><dd>${v.destino}</dd></div><div><dt>Chofer</dt><dd>${v.chofer}</dd></div><div><dt>Courier</dt><dd>${v.courier || 'Sin courier'}</dd></div><div><dt>Carga</dt><dd>${v.guias.length} ${v.guias.length === 1 ? 'guía' : 'guías'}, ${bultos(v)} bultos</dd></div></dl>
    <div class="bs" style="margin-bottom:24px">${v.guias.length > 0 && html`<button class="b" data-a="csv">Descargar CSV</button><button class="b s" data-a="ter">Imprimir manifiesto (80 mm)</button><button class="b s" data-a="imp">Manifiesto en A4</button>`}${curso && html`<button class="b s" data-a="cor">Corregir viaje</button><button class="b s p" data-a="anu">Anular viaje</button>`}</div>
    ${curso && html`<h2>Verificar la carga</h2><p class="nota">Escanea cada producto que ya está en el carro.</p>${lector}`}<p id="ver" aria-live="polite" style="font-weight:700"></p>
    <ul class="lista">${v.guias.map(g => html`<li class="it" style="cursor:default" data-g="${g.numero}"><span><b class="num">${g.numero}</b><span class="nota">${g.destinatario}, ${g.ciudad}<br>${g.descripcion}</span></span><span>${g.bultos} b.${g.fragil && html` <span class="marca-f">FRÁGIL</span>`}<br><span class="marca-v">${!g.activa && estado(g.estado)}</span></span></li>`)}</ul></main>`, {
    camara: b => lec.camara(b), csv: () => manifiestoCSV(v), imp: () => manifiesto(v), ter: () => manifiestoTermico(v),
    async cor() {
      const [inv, cat, cou, veh, per] = await Promise.all([yo.rol === 'bodega' ? api.inventario() : [], api.catalogos(), api.couriers(), api.vehiculos().catch(() => []), api.personalViaje().catch(() => [])]);
      const fila = (g, si, fijo) => html`<li><label class="it chk"><input type="checkbox" name="g" value="${g.id}" ${si && crudo('checked')} ${fijo && crudo('disabled')}><span style="flex:1;text-align:start"><b class="num">${g.numero}</b><span class="nota">${g.ciudad || g.destino} · ${g.descripcion}${fijo && ' · ya cerrada'}</span></span><span>${g.bultos} b.</span></label></li>`;
      const d = dialogo(html`<form class="f"><h2 class="a">Corregir ${nViaje(v.numero)}</h2>${camposViaje(cat, cou, veh, v, per)}<div class="a"><h3>Carga del viaje</h3><p class="nota">Desmarca lo que no va en este carro: vuelve a bodega.</p><ul class="lista">${v.guias.map(g => fila(g, true, !g.activa))}</ul></div>${inv.length > 0 && html`<div class="a"><h3>Agregar de bodega</h3><ul class="lista">${inv.map(g => fila(g))}</ul></div>`}<label class="a">Motivo <small>(opcional)</small><input name="motivo" placeholder="Por ejemplo: carro equivocado"></label><div class="bs a"><button class="b" type="submit">Guardar corrección</button><button type="button" class="b s" data-cerrar>Cancelar</button></div></form>`);
      const f = d.querySelector('form'); sugerirChofer(f, veh);
      alEnviar(f, async x => { const guias = [...f.querySelectorAll('[name=g]:checked')].map(c => c.value); if (!guias.length) throw new Error('El viaje quedaría vacío. Si no sale, usa Anular viaje.'); const r = await api.corregirViaje({ id: v.id, version: v.version, ...datosViaje(x.salida_en === local(v.salida_en) ? { ...x, salida_en: '' } : x), guias, motivo: x.motivo }); d.close(); aviso(`Viaje corregido, versión ${r.version}. Imprime el manifiesto nuevo.`); await reabrir(); });
    },
    anu() { const n = v.guias.filter(g => g.activa).length, d = dialogo(html`<form class="f"><h2 class="a">Anular ${nViaje(v.numero)}</h2><p class="a">${n} ${n === 1 ? 'guía vuelve' : 'guías vuelven'} a bodega y el courier deja de verlas.</p><label class="a">Motivo<input name="motivo" required minlength="5"></label><div class="bs a"><button class="b" type="submit">Anular viaje</button><button type="button" class="b s" data-cerrar>Conservar</button></div></form>`); alEnviar(d.querySelector('form'), async x => { await api.corregirViaje({ id: v.id, version: v.version, guias: [], motivo: x.motivo }); d.close(); aviso('La carga volvió a bodega'); await reabrir(); }); },
  });
  if (!curso) return;
  const act = v.guias.filter(g => g.activa), pinta = () => { const f = act.length - visto.size; el.querySelector('#ver').textContent = f ? `Verificadas ${visto.size} de ${act.length}. ${f === 1 ? 'Falta 1.' : `Faltan ${f}.`}` : 'Carga completa: coincide con el manifiesto.'; };
  lec = activarLector(el, async c => { const k = c.toUpperCase().replace(/[^0-9A-Z]/g, ''), g = act.find(g => g.numero === k); if (!g) throw new Error(`${k} NO va en este carro`); visto.add(k); el.querySelector(`[data-g="${k}"] .marca-v`).innerHTML = '<b style="color:var(--ok)">✓ Verificada</b>'; pinta(); aviso(`${k} correcta, ${g.bultos} ${g.bultos === 1 ? 'bulto' : 'bultos'}`); });
  pinta(); return () => lec.parar();
}
