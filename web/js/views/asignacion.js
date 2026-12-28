import { html, montar, aviso, alEnviar, dialogo, opciones, estado, dinero, fechaHora, uuid, r2, ESTADOS, FORMAS } from '../ui.js';
import { red } from '../offline.js';
export const totalCobros = c => { const s = f => r2(c.filter(f).reduce((a, x) => a + +x.monto, 0)); return { efectivo: s(x => x.forma === 'efectivo'), otros: s(x => x.forma !== 'efectivo'), todo: s(() => true) }; };
const tablaCobros = c => html`<ul class="lista">${c.map(x => html`<li class="it" style="cursor:default"><span><b>${x.guia}</b><span class="nota">${x.cliente}<br>${fechaHora(x.en)} · ${FORMAS[x.forma]}${x.referencia && ` ${x.referencia}`}</span></span><b>${dinero(x.monto)}</b></li>`)}</ul>`;

// ───────── Gerencia asigna entregas ─────────
export async function asignar(el, api) {
  const [todas, cou, cat] = await Promise.all([api.porAsignar(), api.couriers(), api.catalogos()]), sel = new Set(); let ver = [];
  if (!cou.length) { montar(el, html`<main><h1>Reasignar courier</h1><p>Primero crea un usuario courier en Ajustes.</p><a class="b" href="#ajustes">Ir a Ajustes</a></main>`); return; }
  montar(el, html`<main style="max-width:820px"><h1>Reasignar courier</h1><p class="nota">El bodeguero asigna el courier al dar salida. Usa esta pantalla solo para corregir o cambiarlo.</p><form class="f" id="fil" style="margin:16px 0"><label>Mostrar<select name="quien">${opciones({ '': 'Todas', sin: 'Sin courier', ...Object.fromEntries(cou.map(c => [c.id, c.nombre])) })}</select></label><label>Provincia<select name="prov">${opciones({ '': 'Todas', ...Object.fromEntries(cat.provincias.map(p => [p.codigo, p.nombre])) })}</select></label><label>Estado<select name="est">${opciones({ '': 'Todos', generada: ESTADOS.generada, en_bodega: ESTADOS.en_bodega, en_ruta: ESTADOS.en_ruta, novedad: ESTADOS.novedad })}</select></label></form>
    <div id="l"></div><form class="total" id="asi" style="flex-wrap:wrap"><div><b id="n">0 guías</b></div><select name="courier" aria-label="Courier" required style="flex:1 1 180px;width:auto;margin:0;color:var(--ink)">${opciones({ '': 'Elige el courier…', ...Object.fromEntries(cou.map(c => [c.id, c.nombre])), quitar: 'Quitar asignación' })}</select><button class="b" type="submit">Asignar</button></form></main>`, { todo() { ver.forEach(g => sel.add(g.id)); pinta(); } });
  const f = el.querySelector('#fil'), cuenta = () => el.querySelector('#n').textContent = `${sel.size} ${sel.size === 1 ? 'guía' : 'guías'}`;
  const pinta = () => {
    ver = todas.filter(g => (f.quien.value === '' || (f.quien.value === 'sin' ? !g.courier_id : g.courier_id === f.quien.value)) && (!f.prov.value || g.provincia_destino === f.prov.value) && (!f.est.value || g.estado === f.est.value));
    el.querySelector('#l').innerHTML = String(ver.length ? html`<div class="eleg"><h2 style="margin:0">${ver.length} ${ver.length === 1 ? 'guía' : 'guías'}</h2><button type="button" class="b s" data-a="todo">Marcar todas</button></div><ul class="lista" style="margin:8px 0 20px">${ver.map(g => html`<li><label class="it chk"><input type="checkbox" value="${g.id}"><span style="flex:1;text-align:start"><b>${g.destinatario_nombre}</b><span class="nota">${g.direccion_destino}, ${g.ciudad_destino}<br>${g.numero} · ${g.bultos} b.${g.courier && ` · ${g.courier.nombre}`}</span></span><span>${estado(g.estado)}${g.condicion === 'al_cobro' && g.total > g.pagado && html`<br><b>${dinero(g.total - g.pagado)}</b>`}</span></label></li>`)}</ul>` : html`<p>No hay guías con ese filtro.</p>`);
    el.querySelectorAll('#l input').forEach(c => c.checked = sel.has(c.value)); cuenta();
  };
  f.onchange = () => { sel.clear(); pinta(); }; f.onsubmit = e => e.preventDefault();
  el.querySelector('#l').addEventListener('change', e => { e.target.checked ? sel.add(e.target.value) : sel.delete(e.target.value); cuenta(); });
  alEnviar(el.querySelector('#asi'), async x => { if (!sel.size) throw new Error('Marca al menos una guía'); const q = x.courier === 'quitar', n = await api.asignar([...sel], q ? null : x.courier); aviso(q ? `${n} sin courier` : `${n} asignadas a ${cou.find(c => c.id === x.courier).nombre}`); await asignar(el, api); });
  pinta();
}

// ───────── Matriz recibe el dinero del courier ─────────
export async function liquidaciones(el, api, alTerminar) {
  const [l, h] = await Promise.all([api.porLiquidar(), api.liquidaciones()]); if (!l.length && !h.length) return void (el.innerHTML = '');
  montar(el, html`<section class="panel" style="margin-top:16px"><h2>Couriers por liquidar</h2>${l.length ? html`<ul class="lista">${l.map((c, i) => { const t = totalCobros(c.cobros); return html`<li class="it" style="cursor:default"><span><b>${c.nombre}</b><span class="nota">${c.cobros.length} ${c.cobros.length === 1 ? 'cobro' : 'cobros'} · efectivo ${dinero(t.efectivo)}${t.otros > 0 && ` · otros medios ${dinero(t.otros)}`}</span></span><button class="b" data-a="liq" data-i="${i}">Recibir</button></li>`; })}</ul>` : html`<p>Ningún courier tiene dinero pendiente.</p>`}
    ${h.length > 0 && html`<details style="margin-top:12px"><summary>Últimas liquidaciones</summary><ul class="lista" style="margin-top:8px">${h.map(x => html`<li class="it" style="cursor:default"><span><b>${x.courier?.nombre}</b><span class="nota">${fechaHora(x.recibido_en)}${+x.diferencia !== 0 && html`<br><span class="error">Diferencia ${dinero(x.diferencia)}: ${x.observacion}</span>`}</span></span><b>${dinero(x.efectivo_recibido)}</b></li>`)}</ul></details>`}</section>`, {
    liq(b) {
      const c = l[b.dataset.i], t = totalCobros(c.cobros), id = uuid();
      const d = dialogo(html`<form class="f"><h2 class="a">Liquidar a ${c.nombre}</h2><div class="a">${tablaCobros(c.cobros)}</div><p class="a">Debe entregar en efectivo <b>${dinero(t.efectivo)}</b>.${t.otros > 0 && ` Verifica en el banco ${dinero(t.otros)}.`}</p><label>Efectivo recibido<input name="rec" inputmode="decimal" required placeholder="0.00"></label><label>Observación <small>(obligatoria si falta o sobra)</small><input name="obs"></label><div class="bs a"><button class="b" type="submit">Registrar liquidación</button><button type="button" class="b s" data-cerrar>Cancelar</button></div></form>`);
      alEnviar(d.querySelector('form'), async x => { const m = Number(x.rec.replace(',', '.')); if (!(m >= 0)) throw new Error('Escribe el efectivo recibido'); await api.liquidar({ id, courier_id: c.id, pagos: c.cobros.map(p => p.id), efectivo_recibido: m, observacion: x.obs }); d.close(); aviso('Liquidación registrada'); await alTerminar?.(); await liquidaciones(el, api, alTerminar); });
    } });
}

// ───────── Caja del courier ─────────
export async function miCaja(el, api) {
  if (!red.ok) throw new Error('sin señal');
  const c = await api.miCaja(), t = totalCobros(c.cobros);
  montar(el, html`<main style="max-width:640px"><h1>Mi caja</h1><div class="cifra" style="margin-top:14px"><span>Efectivo por entregar en la matriz</span><b>${dinero(t.efectivo)}</b><div class="kp"><div><span>Transferencias y tarjetas</span><strong>${dinero(t.otros)}</strong></div><div><span>Cobros sin liquidar</span><strong>${c.cobros.length}</strong></div></div></div>
    ${c.cobros.length > 0 && html`<h2>Cobros sin liquidar</h2>${tablaCobros(c.cobros)}`}
    <h2 style="margin-top:26px">Entregas realizadas</h2>${c.entregas.length ? html`<ul class="lista">${c.entregas.map(e => html`<li class="it" style="cursor:default"><span><b>${e.guia}</b><span class="nota">${e.ciudad} · recibió ${e.recibio}</span></span><span class="nota">${fechaHora(e.en)}</span></li>`)}</ul>` : html`<p>Aún no registras entregas.</p>`}
    ${c.liquidaciones.length > 0 && html`<h2 style="margin-top:26px">Liquidaciones</h2><ul class="lista">${c.liquidaciones.map(l => html`<li class="it" style="cursor:default"><span><b>${fechaHora(l.en)}</b>${+l.diferencia !== 0 && html`<span class="error">Diferencia ${dinero(l.diferencia)}</span>`}</span><b>${dinero(l.efectivo_recibido)}</b></li>`)}</ul>`}</main>`);
}
