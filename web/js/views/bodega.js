import { html, crudo, montar, aviso, opciones, alEnviar, uuid, fechaHora } from '../ui.js';
import { DEMO } from '../config.js';
import { abrirCamara, leerFoto } from '../scanner.js';
import { ejecutar } from '../offline.js';
/** Lector compartido: láser (teclado + Enter), cámara, foto del código o escritura manual. */
const lector = html`<div class="visor" hidden><video muted playsinline></video></div><form class="lect"><input id="lec" name="c" aria-label="Código de guía" placeholder="Escanea o escribe el código" autocomplete="off" autocapitalize="characters" enterkeyhint="done"><button class="b" type="submit">Registrar</button></form><div class="bs" style="margin:10px 0 18px"><button type="button" class="b s" data-a="camara">Usar cámara</button><label class="b s" style="position:relative;overflow:hidden">Foto del código<input type="file" accept="image/*" capture="environment" style="position:absolute;inset:0;opacity:0"></label></div>`;
function activarLector(el, alLeer) {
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
  const pinta = () => { el.querySelector('#h').innerHTML = String(hechos.length ? html`<h2>Escaneadas ahora: ${hechos.length}</h2><ul class="lista">${hechos.map(h => html`<li class="it" style="cursor:default"><span class="num">${h.n}</span><span class="nota">${h.t}</span></li>`)}</ul>` : ''); };
  const leer = async codigo => {
    const r = await ejecutar('recibir', { codigo, ocurrio: new Date().toISOString() }, `Recepción ${codigo}`), n = r.numero || codigo.toUpperCase();
    hechos.unshift({ n, t: r.pendiente ? 'Guardada, por enviar' : r.repetida ? 'Ya estaba en bodega' : 'En bodega' }); pinta(); esp = esp.filter(g => g.numero !== n); pintaEsp();
    aviso(r.pendiente ? `${n} guardada en el teléfono` : r.repetida ? `${n} ya estaba en bodega` : `${n} en bodega`);
  };
  montar(el, html`<main style="max-width:640px"><h1>Recepción en bodega</h1><p class="nota">Cada lectura pasa la guía a “En bodega” y el cliente lo ve en el portal.</p><div style="height:12px"></div>${lector}<div id="esp"></div><div id="h" aria-live="polite"></div></main>`, { camara: b => lec.camara(b), ej: b => leer(b.dataset.n) });
  pintaEsp(); lec = activarLector(el, leer); return () => lec.parar();
}
export async function despacho(el, api) {
  const [inv, cat, cou, veh] = await Promise.all([api.inventario(), api.catalogos(), api.couriers(), api.vehiculos().catch(() => [])]), sel = new Set(), id = uuid(); let lec;
  const grupos = cat.provincias.map(p => ({ ...p, g: inv.filter(g => g.provincia === p.codigo) })).filter(p => p.g.length).sort((a, b) => b.g.length - a.g.length);
  const marcar = (g, si) => { si ? sel.add(g.id) : sel.delete(g.id); const c = el.querySelector(`[value="${g.id}"]`); if (c) c.checked = si; cuenta(); };
  const cuenta = () => { const s = inv.filter(g => sel.has(g.id)); el.querySelector('#n').textContent = `${s.length} ${s.length === 1 ? 'guía' : 'guías'}`; el.querySelector('#nb').textContent = `${s.reduce((a, g) => a + g.bultos, 0)} bultos para cargar`; const p = new Set(s.map(g => g.provincia)); const d = el.querySelector('[name=provincia_destino]'); if (p.size === 1) d.value = [...p][0]; };
  montar(el, html`<main style="max-width:760px"><h1>Clasificar y dar salida</h1>${!inv.length ? html`<p>No hay guías en tu bodega. Recíbelas primero en Recepción.</p>` : html`<p class="nota">La carga está agrupada por provincia. Escanea o marca lo que sube a un mismo carro.</p><div style="height:12px"></div>${lector}
    ${grupos.map(p => html`<section style="margin-bottom:22px"><div class="eleg"><h2 style="margin:0">${p.nombre}</h2><button type="button" class="b s" data-a="todo" data-p="${p.codigo}">Marcar ${p.g.length}</button></div><ul class="lista" style="margin-top:8px">${p.g.map(g => html`<li><label class="it chk"><input type="checkbox" value="${g.id}"><span style="flex:1;text-align:start"><b class="num">${g.numero}</b><span class="nota">${g.destino} · ${g.descripcion}<br>${g.courier && `Courier: ${g.courier}`}</span></span><span>${g.bultos} b.<br>${g.fragil && html`<span class="marca-f">FRÁGIL</span>`}</span></label></li>`)}</ul></section>`)}
    <form class="desp"><h2>Carro y courier</h2><div class="f" style="margin-bottom:20px"><label>Destino del viaje<select name="provincia_destino" required>${opciones({ '': 'Elige…', ...Object.fromEntries(cat.provincias.map(p => [p.codigo, p.nombre])) })}</select></label><label>Placa<input name="placa" list="placas" required placeholder="ABC-1234" autocapitalize="characters" autocomplete="off"><datalist id="placas">${veh.map(v => html`<option value="${v.placa}">${v.chofer}</option>`)}</datalist></label><label>Chofer<input name="chofer" required></label><label>Courier<select name="courier_id" required>${opciones({ '': 'Elige…', ...Object.fromEntries(cou.map(c => [c.id, c.nombre])), otro: 'Sin courier: va a otra bodega' })}</select></label><label>Ayudante <small>(opcional)</small><input name="ayudante"></label><label>Costo del viaje <small>(opcional, para ver el margen)</small><input name="costo" inputmode="decimal" placeholder="0.00"></label></div>
    <div class="total"><div><b id="n">0 guías</b><small id="nb">Nada marcado</small></div><button class="b r" type="submit">Dar salida</button></div></form>`}</main>`, { camara: b => lec.camara(b), todo(b) { inv.filter(g => g.provincia === b.dataset.p).forEach(g => marcar(g, true)); } });
  if (!inv.length) return;
  lec = activarLector(el, async c => { const k = c.toUpperCase().replace(/[^0-9A-Z]/g, ''), g = inv.find(g => g.numero === k); if (!g) throw new Error(`${k} no está en tu bodega`); if (sel.has(g.id)) return aviso(`${k} ya estaba marcada`); marcar(g, true); aviso(`${k} marcada, ${g.bultos} bultos`); });
  el.addEventListener('change', e => { if (e.target.type === 'checkbox') marcar(inv.find(g => g.id === e.target.value), e.target.checked); });
  const f = el.querySelector('.desp'); f.placa.onchange = () => { const v = veh.find(v => v.placa === f.placa.value.toUpperCase()); if (v && !f.chofer.value) f.chofer.value = v.chofer; };
  alEnviar(f, async x => {
    if (!sel.size) throw new Error('Escanea o marca al menos una guía');
    const placa = x.placa.toUpperCase().replace(/\s/g, ''); if (!/^[A-Z]{2,3}-?\d{3,4}[A-Z]?$/.test(placa)) throw new Error('Revisa la placa, por ejemplo ABC-1234');
    const r = await api.despachar({ id, provincia_destino: x.provincia_destino, placa, chofer: x.chofer, courier_id: x.courier_id === 'otro' ? null : x.courier_id, ayudante: x.ayudante || cou.find(c => c.id === x.courier_id)?.nombre || 'Sin ayudante', costo_viaje: x.costo ? +x.costo.replace(',', '.') : null, guias: [...sel] });
    aviso(`${r.guias} guías en ruta`); lec.parar(); await despacho(el, api);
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
