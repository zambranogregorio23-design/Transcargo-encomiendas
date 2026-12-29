import { html, crudo, montar, aviso, alEnviar, dialogo, datosDe, opciones, dinero, fecha, fechaHora, diaEC, haceDias, uuid, r2, FORMAS, fotosEntrega } from '../ui.js';
import { errorIdentificacion } from '../sri.js';
import { activarLector, lector } from './bodega.js';
import { DESTINO } from './asignacion.js';
import { verVoucher } from './voucher.js';
import { nominaExcel, cuentaExcel } from '../pdf.js';
const CARGOS = ['Courier', 'Chofer', 'Ayudante', 'Bodeguero', 'Encargado de oficina', 'Gerencia', 'Otro'], num = v => Number(String(v ?? '').replace(',', '.'));
const suma = (l, f = () => true) => r2(l.filter(f).reduce((a, x) => a + +x.monto, 0));

// ───────── Nómina ─────────
export async function nomina(el, api, id, yo) {
  const [l, cat, us] = await Promise.all([api.empleados(), api.catalogos(), api.usuarios()]), volver = () => nomina(el, api, id, yo);
  if (id) { const e = l.find(e => e.id === id); if (e) return ficha(el, api, e, cat, () => form(e)); location.replace('#nomina'); return; }
  async function form(e = {}) {
    const ligados = new Set(l.filter(x => x.id !== e.id && x.perfil_id).map(x => x.perfil_id)), C = (n, t, x) => html`<label>${t}<input name="${n}" value="${e[n]}" ${crudo(x || '')}></label>`;
    const d = dialogo(html`<form class="f"><h2 class="a">${e.id ? 'Editar empleado' : 'Empleado nuevo'}</h2><label class="a">Nombre completo<input name="nombre" value="${e.nombre}" required minlength="5"></label>${C('cedula', 'Cédula', 'required inputmode="numeric"')}<label>Cargo<select name="cargo">${opciones(Object.fromEntries(CARGOS.map(c => [c, c])), e.cargo || 'Courier')}</select></label>${C('telefono', 'Teléfono', 'type="tel"')}${C('correo', 'Correo', 'type="email"')}${C('direccion', 'Dirección')}<label>Oficina<select name="oficina_id">${opciones({ '': 'Ninguna', ...Object.fromEntries(cat.oficinas.map(o => [o.id, o.nombre])) }, e.oficina_id)}</select></label>${C('fecha_ingreso', 'Fecha de ingreso', `type="date" max="${diaEC()}"`)}${C('sueldo', 'Sueldo mensual', 'inputmode="decimal" placeholder="0.00"')}
      <label class="a">Usuario en la app <small>(une al courier con sus cobros y gastos)</small><select name="perfil_id">${opciones({ '': 'Sin usuario', ...Object.fromEntries(us.filter(u => !ligados.has(u.id)).map(u => [u.id, u.nombre])) }, e.perfil_id)}</select></label><label>Estado<select name="activo">${opciones({ si: 'Activo', no: 'Ya no trabaja aquí' }, e.activo === false ? 'no' : 'si')}</select></label>${C('notas', 'Notas')}<div class="bs a"><button class="b" type="submit">Guardar empleado</button><button type="button" class="b s" data-cerrar>Cancelar</button></div></form>`);
    alEnviar(d.querySelector('form'), async x => {
      const er = /^\d{10}$/.test(x.cedula) ? errorIdentificacion('05', x.cedula) : /^[A-Za-z0-9-]{5,20}$/.test(x.cedula) && !/^\d+$/.test(x.cedula) ? '' : 'La cédula no es válida'; if (er) throw new Error(er);
      if (x.sueldo && !(num(x.sueldo) >= 0)) throw new Error('Revisa el sueldo');
      await api.guardarEmpleado({ id: e.id || uuid(), ...x, sueldo: x.sueldo ? num(x.sueldo) : null, oficina_id: x.oficina_id || null, perfil_id: x.perfil_id || null, fecha_ingreso: x.fecha_ingreso || null, activo: x.activo === 'si' }); d.close(); aviso('Empleado guardado'); await volver();
    });
  }
  const act = l.filter(e => e.activo);
  montar(el, html`<main style="max-width:820px"><div class="eleg"><h1>Nómina</h1><button class="b r" data-a="nuevo">Agregar</button></div>${l.length ? html`<p>${act.length} ${act.length === 1 ? 'empleado activo' : 'empleados activos'} · sueldos ${dinero(act.reduce((a, e) => a + (+e.sueldo || 0), 0))} al mes</p><button class="b s" data-a="xls">Descargar Excel</button>
    ${CARGOS.filter(c => l.some(e => e.cargo === c)).map(c => html`<h2 style="margin-top:24px">${c}</h2><ul class="lista">${l.filter(e => e.cargo === c).map(e => html`<li><a class="it" href="#nomina-${e.id}"><span><b>${e.nombre}</b><span class="nota">${e.cedula}${e.telefono && ` · ${e.telefono}`}${!e.activo && ' · ya no trabaja aquí'}</span></span><span>${e.sueldo != null && dinero(e.sueldo)}</span></a></li>`)}</ul>`)}` : html`<p>Registra a tus couriers, choferes, ayudantes y personal de oficina. Los choferes aparecerán como sugerencia al dar salida.</p>`}</main>`, { nuevo: () => form(), xls: () => nominaExcel(l, cat) });
}
async function ficha(el, api, e, cat, editar) {
  montar(el, html`<main style="max-width:820px"><a href="#nomina">Toda la nómina</a><div class="eleg" style="margin-top:10px"><h1>${e.nombre}</h1><button class="b s" data-a="ed">Editar</button></div>
    <dl class="datos"><div><dt>Cargo</dt><dd>${e.cargo}</dd></div><div><dt>Cédula</dt><dd>${e.cedula}</dd></div><div><dt>Teléfono</dt><dd>${e.telefono || '-'}</dd></div><div><dt>Oficina</dt><dd>${cat.oficinas.find(o => o.id === e.oficina_id)?.nombre || 'Ninguna'}</dd></div><div><dt>Ingreso</dt><dd>${e.fecha_ingreso ? fecha(e.fecha_ingreso) : '-'}</dd></div><div><dt>Sueldo</dt><dd>${e.sueldo != null ? dinero(e.sueldo) : '-'}</dd></div></dl>${e.notas && html`<p>${e.notas}</p>`}
    ${e.cargo === 'Courier' && (e.perfil_id ? html`<h2>Cobros y gastos</h2><form class="f" id="fil" style="margin-bottom:16px"><label>Desde<input type="date" name="desde" value="${haceDias(29)}"></label><label>Hasta<input type="date" name="hasta" value="${diaEC()}"></label></form><div id="c"></div>` : html`<p>Edita la ficha y elige su usuario en la app para ver aquí sus cobros y gastos.</p>`)}</main>`, { ed: editar, xls: () => cuentaExcel(e, c, datosDe(f)), vc: b => verVoucher(api, c.cobros[b.dataset.i]), vd: b => verVoucher(api, c.depositos[b.dataset.i]) });
  const f = el.querySelector('#fil'); let c; if (!f) return;
  const ver = async () => { const x = datosDe(f); if (!x.desde || !x.hasta) return; c = await api.cuentaCourier(e.perfil_id, x.desde, x.hasta); const g = c.gastos.filter(g => g.estado !== 'rechazado');
    el.querySelector('#c').innerHTML = String(html`<div class="cifra"><span>Cobros menos gastos</span><b>${dinero(suma(c.cobros) - suma(g))}</b><div class="kp"><div><span>Cobrado</span><strong>${dinero(suma(c.cobros))}</strong></div><div><span>Gastos</span><strong>${dinero(suma(g))}</strong></div><div><span>Entregas</span><strong>${c.entregas.total}</strong></div><div><span>Guías verificadas</span><strong>${c.entregas.verificadas}</strong></div></div></div><button class="b s" data-a="xls" style="margin-bottom:20px">Descargar Excel</button>
      <h2>Cobros por guía</h2>${c.cobros.length ? html`<ul class="lista">${c.cobros.map((x, i) => html`<li class="it" style="cursor:default"><span><b>${x.guia}</b><span class="nota">${x.cliente}<br>${fechaHora(x.en)} · ${FORMAS[x.forma]} · ${x.liquidado ? 'liquidado' : 'por liquidar'}</span></span><span><b>${dinero(x.monto)}</b>${x.voucher_ruta && html`<br><button class="b s" style="min-height:40px;padding:4px 12px" data-a="vc" data-i="${i}">Voucher</button>`}</span></li>`)}</ul>` : html`<p>Sin cobros en estas fechas.</p>`}
      ${c.depositos.length > 0 && html`<h2 style="margin-top:24px">Transferencias a la empresa</h2><ul class="lista">${c.depositos.map((x, i) => html`<li class="it" style="cursor:default"><span><b>${DESTINO[x.destino]}</b><span class="nota">N.º ${x.referencia}<br>${fechaHora(x.en)} · ${{ pendiente: 'por verificar', aprobado: 'verificada', rechazado: 'no llegó' }[x.estado]}</span></span><span><b>${dinero(x.monto)}</b><br><button class="b s" style="min-height:40px;padding:4px 12px" data-a="vd" data-i="${i}">Voucher</button></span></li>`)}</ul>`}
      <h2 style="margin-top:24px">Gastos</h2>${c.gastos.length ? html`<ul class="lista">${c.gastos.map(x => html`<li class="it" style="cursor:default"><span><b>${x.categoria}</b><span class="nota">${x.detalle}<br>${fechaHora(x.en)} · ${x.estado}</span></span><b>${dinero(x.monto)}</b></li>`)}</ul>` : html`<p>Sin gastos en estas fechas.</p>`}`); };
  f.onchange = () => ver().catch(x => aviso(x.message, true)); f.onsubmit = x => x.preventDefault(); await ver();
}

// ───────── Matriz verifica las guías firmadas ─────────
export async function verificar(el, api) {
  let l = await api.porVerificar(), lec; const hechas = [];
  const pinta = () => { const c = [...new Set(l.map(e => e.courier))]; el.querySelector('#l').innerHTML = String(l.length ? html`<h2>Faltan por entregar: ${l.length}</h2>${c.map(n => html`<h3 style="margin-top:14px">${n}</h3><ul class="lista">${l.filter(e => e.courier === n).map(e => html`<li class="it" style="cursor:default"><span><b class="num">${e.guia}</b><span class="nota">${e.ciudad} · recibió ${e.recibio}</span></span><span class="nota">${fechaHora(e.en)}</span></li>`)}</ul>`)}` : html`<p><b>Todas las guías entregadas están verificadas.</b></p>`); };
  montar(el, html`<main style="max-width:680px"><h1>Verificar entregas</h1><p class="nota">Escanea cada guía firmada que trae el courier. Al verificarla, el cliente podrá ver quién recibió y las fotos.</p><div style="height:12px"></div>${lector}<div id="u" aria-live="polite"></div><div id="l"></div></main>`, { camara: b => lec.camara(b) });
  lec = activarLector(el, async c => {
    const e = await api.verificar(c); l = l.filter(x => x.guia !== e.guia); if (!e.repetida) hechas.push(e.guia); pinta();
    el.querySelector('#u').innerHTML = String(html`<section class="panel"><div class="eleg"><span class="num">${e.guia}</span><b style="color:var(--ok)">✓ ${e.repetida ? 'Ya estaba verificada' : 'Verificada'}</b></div><p style="margin:8px 0">Compara con la guía en papel: recibió <b>${e.recibio}</b> el ${fechaHora(e.en)}.<br><span class="nota">Para ${e.destinatario}, ${e.direccion}, ${e.ciudad} · Courier ${e.courier}${e.observaciones && html`<br>${e.observaciones}`}</span></p>${fotosEntrega(e.fotos)}${hechas.length > 0 && html`<p class="nota">Verificadas ahora: ${hechas.length}</p>`}</section>`);
    aviso(`${e.guia} ${e.repetida ? 'ya estaba verificada' : 'verificada'}`);
  });
  pinta(); return () => lec.parar();
}
