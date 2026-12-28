// Adaptador de DEMOSTRACIÓN: mismas funciones y reglas que Supabase, con datos inventados guardados en este navegador.
import { uuid, r2, diaEC } from '../ui.js';
import { claveAcceso, cedulaValida, totales } from '../sri.js';
import { kv } from '../offline.js';
const LL = 'encomiendas-demo-4';
const PROV = 'Azuay,Bolívar,Cañar,Carchi,Cotopaxi,Chimborazo,El Oro,Esmeraldas,Guayas,Imbabura,Loja,Los Ríos,Manabí,Morona Santiago,Napo,Pastaza,Pichincha,Tungurahua,Zamora Chinchipe,Galápagos,Sucumbíos,Orellana,Santo Domingo de los Tsáchilas,Santa Elena'
  .split(',').map((nombre, i) => ({ codigo: String(i + 1).padStart(2, '0'), nombre }));
const prov = c => PROV.find(p => p.codigo === c)?.nombre;
const falla = m => { throw new Error(m); };
let S, yo = null;

function sembrar() {
  let z = 20261228; const al = () => { z = z + 0x6D2B79F5 | 0; let t = Math.imul(z ^ z >>> 15, 1 | z); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, de = a => a[Math.floor(al() * a.length)], ent = (a, b) => a + Math.floor(al() * (b - a + 1));
  const ced = p => { for (;;) { const c = p + String(ent(10000000, 59999999)); if (cedulaValida(c)) return c; } };
  const of = (id, codigo, nombre, provincia, establecimiento) => ({ id, codigo, nombre, provincia, ciudad: nombre, direccion: 'Dirección de ejemplo ' + establecimiento, establecimiento, sec_guia: 118400 });
  const oficinas = [of('o1', 'UIO', 'Quito', '17', '001'), of('o2', 'GYE', 'Guayaquil', '09', '002'), of('o3', 'CUE', 'Cuenca', '01', '003')];
  S = { oficinas, puntos: oficinas.map(o => ({ id: 'p' + o.id, oficina_id: o.id, codigo: '001', activo: true, sec: 0 })),
    empresa: { ruc: '1790000001001', razon_social: 'TRANSCARGO S.A. (RUC de ejemplo)', nombre_comercial: 'Transcargo S.A.', direccion_matriz: 'Av. de Ejemplo 100, Quito', obligado_contabilidad: true, contribuyente_especial: '', agente_retencion: '', regimen_rimpe: '', ambiente: 1, emision_activa: false, tope_consumidor_final: 50, firma_ruta: '', firma_vence: '' },
    servicios: [{ codigo: 'CARGA', nombre: 'Transporte terrestre de carga / encomienda', iva_codigo: '0', iva_tarifa: 0 }, { codigo: 'MENSAJERIA', nombre: 'Mensajería y correspondencia', iva_codigo: '4', iva_tarifa: 15 }, { codigo: 'EMBALAJE', nombre: 'Embalaje y otros servicios', iva_codigo: '4', iva_tarifa: 15 }],
    perfiles: [{ id: 'u1', nombre: 'Gerencia (demo)', rol: 'admin' }, { id: 'u2', nombre: 'Oficina matriz Quito (demo)', rol: 'oficina', oficina_id: 'o1' }, { id: 'u3', nombre: 'Bodega Quito (demo)', rol: 'bodega', oficina_id: 'o1' }, { id: 'u4', nombre: 'Courier Luis P. (demo)', rol: 'courier' }, { id: 'u5', nombre: 'Courier Ana M. (demo)', rol: 'courier' }],
    clientes: [], guias: [], facturas: [], eventos: [], despachos: [], pagos: [], cierres: [], entregas: [], recolecciones: [], liquidaciones: [], secRec: 40 }; oficinas[0].es_matriz = true;
  const D = [['09', 'Guayaquil', 5], ['17', 'Quito', 4], ['01', 'Cuenca', 3], ['13', 'Manta', 3], ['18', 'Ambato', 2], ['11', 'Loja', 2], ['07', 'Machala', 2], ['08', 'Esmeraldas', 1], ['23', 'Santo Domingo', 2]], bolsa = D.flatMap(d => Array(d[2]).fill(d));
  S.clientes.push({ id: 'cf', tipo_identificacion: '07', identificacion: '9999999999999', razon_social: 'CONSUMIDOR FINAL', direcciones: [], cupo_credito: 0 });
  ['Comercial Ejemplo Andino,04', 'Ferretería Modelo,04', 'Rosa Cevallos,05', 'Jorge Montalvo,05', 'Boutique de Prueba,04', 'Elena Pazmiño,05', 'Repuestos Muestra,04', 'Andrés Loor,05', 'Carmen Quishpe,05', 'Pablo Intriago,05', 'Farmacia Demostración,04', 'Marcela Ordóñez,05'].forEach((x, i) => {
    const [n, t] = x.split(','), d = D[i % D.length], c = ced(d[0]);
    S.clientes.push({ id: 'c' + i, tipo_identificacion: t, identificacion: t === '04' ? c + '001' : c, razon_social: n, correo: `cliente${i + 1}@example.com`, telefono: '09000000' + String(i).padStart(2, '0'), direccion: `Calle de ejemplo ${10 + i}, ${d[1]}`, credito_aprobado: i % 4 === 0, cupo_credito: i % 4 === 0 ? 800 : 0, dias_credito: 30,
      direcciones: [{ id: 'd' + i, provincia: d[0], ciudad: d[1], direccion: `Calle de ejemplo ${10 + i} y Av. Segunda`, referencia: de(['Junto al parque', 'Portón azul', 'Frente a la gasolinera', 'Local 4, planta baja']), lat: null, lng: null }] });
  });
  const cosas = ['Repuestos automotrices', 'Ropa y calzado', 'Documentos', 'Vajilla', 'Equipo electrónico', 'Productos naturales', 'Herramientas', 'Muestras comerciales'], cl = S.clientes.slice(1), ahora = Date.now();
  const nueva = (dias, est, fijo = {}) => {
    const o = fijo.o || de([oficinas[0], oficinas[0], oficinas[1], oficinas[1], oficinas[2]]), d = fijo.d || de(bolsa.filter(x => x[0] !== o.provincia)), rem = de(cl), des = de(cl.filter(c => c !== rem));
    let cond = fijo.cond || de(['pagada', 'pagada', 'pagada', 'al_cobro', 'credito']); if (cond === 'credito' && !rem.credito_aprobado) cond = 'pagada';
    const t0 = ahora - dias * 864e5 - ent(1, 5) * 36e5, pre = ent(8, 46) / 2 + (o.id === 'o1' ? 3 : 0), pag = cond === 'al_cobro' ? des : rem, desc = de(cosas);
    const g = alta({ id: uuid(), condicion: cond, forma_pago: de(['efectivo', 'efectivo', 'transferencia', 'tarjeta']), remitente_id: rem.id, destinatario_id: des.id, pagador_id: pag.id, provincia_destino: d[0], ciudad_destino: d[1], direccion_destino: 'Calle de ejemplo 12 y Av. Segunda', referencia_destino: 'Junto al parque', descripcion: desc, bultos: ent(1, 4), peso_kg: ent(1, 30), fragil: /Vajilla|electr/.test(desc), detalles: [{ servicio: 'CARGA', cantidad: 1, precio: pre }, ...(al() < .3 ? [{ servicio: 'EMBALAJE', cantidad: 1, precio: 2 }] : [])] }, o, t0, String(ent(0, 999)).padStart(3, '0'), 'u2');
    const ev = (e, h, txt) => { g.estado = e; g.actualizado_en = new Date(Math.min(t0 + h * 36e5, ahora - 6e4)).toISOString(); S.eventos.push({ guia_id: g.id, estado: e, detalle: txt, ocurrio_en: g.actualizado_en }); };
    const n = ['generada', 'en_bodega', 'en_ruta', 'entregada'].indexOf(est);
    if (n >= 1) { ev('en_bodega', 1, 'En bodega ' + o.ciudad); g.bodega_actual_id = o.id; }
    if (n >= 2) { ev('en_ruta', 2, 'En ruta hacia ' + prov(d[0])); g.bodega_actual_id = null; S.despachos.push({ id: uuid(), oficina_id: o.id, provincia_destino: d[0], placa: 'AAA-0123', chofer: 'Chofer de ejemplo', ayudante: 'Ayudante de ejemplo', costo_viaje: r2(g.total * (.42 + al() * .4)), salida_en: g.actualizado_en, guias: [g.id], activas: n === 2 ? [g.id] : [] }); g.courier_id = 'u4'; }
    if (n === 3) { ev('entregada', 26, 'Entregado en ' + d[1]); const c = des.razon_social; S.entregas.push({ id: uuid(), guia_id: g.id, recibe_nombre: c, entregado_en: g.actualizado_en, observaciones: '', fotos: [], lat: null, lng: null, gps_omitido_motivo: 'Registro de ejemplo' });
      if (cond === 'al_cobro') { g.pagado = g.total; S.pagos.push({ id: uuid(), guia_id: g.id, oficina_id: dias > 1 ? 'o1' : null, courier_id: 'u4', condicion: cond, forma: 'efectivo', monto: g.total, recibido_en: g.actualizado_en, cobrado_en: g.actualizado_en, usuario: 'Courier Luis P. (demo)' }); } }
    return g;
  };
  for (let i = 0; i < 74; i++) { const d = 13 - Math.floor(i / 6.2); nueva(d, d > 2 ? 'entregada' : de(['entregada', 'en_ruta', 'en_bodega'])); }
  const q = oficinas[0], gy = D[0], mt = D[3];
  for (const [e, f] of [['en_ruta', { o: q, d: gy, cond: 'al_cobro' }], ['en_ruta', { o: q, d: mt, cond: 'pagada' }], ['en_bodega', { o: q, d: gy }], ['en_bodega', { o: q, d: gy }], ['en_bodega', { o: q, d: mt }], ['generada', { o: q, d: gy }], ['generada', { o: q, d: gy }], ['generada', { o: q, d: mt }]]) nueva(.05, e, f);
  const hoy = diaEC(), rc = (c, estado, x = {}) => { const k = cl[c], d = k.direcciones[0], r = { id: uuid(), codigo: 'R' + String(++S.secRec).padStart(6, '0') + String(ent(0, 999)).padStart(3, '0'), oficina_id: 'o1', cliente_id: k.id, provincia: '17', ciudad: 'Quito', direccion: 'Calle de ejemplo ' + (20 + c), referencia: d.referencia, telefono: k.telefono, descripcion: de(cosas), bultos: ent(2, 6), fecha: hoy, franja: 'Mañana', courier_id: 'u4', estado, creado_en: new Date(ahora - 20 * 36e5).toISOString(), actualizado_en: new Date(ahora - 20 * 36e5).toISOString(), ...x }; S.recolecciones.push(r); return r; };
  const hecha = t => ({ entrega_nombre: 'Persona de ejemplo', bultos_recogidos: 3, recogido_en: new Date(ahora - t * 36e5).toISOString(), actualizado_en: new Date(ahora - t * 36e5).toISOString(), gps_omitido_motivo: 'Registro de ejemplo' });
  rc(1, 'programada', { franja: 'Tarde' }); rc(4, 'programada'); rc(6, 'recolectada', hecha(2));
  const gr = S.guias.filter(g => g.estado === 'en_ruta').at(-1), h = hecha(8); rc(2, 'con_guia', { ...h, cliente_id: gr.remitente_id, guia_id: gr.id }); S.eventos.push({ guia_id: gr.id, estado: 'recolectada', detalle: 'Recolectado en Quito', ocurrio_en: h.recogido_en });
  S.guias.filter(g => g.estado === 'generada').slice(0, 2).forEach(g => { g.bodega_destino_id = 'o1'; g.enviada_bodega_en = g.actualizado_en; S.eventos.push({ guia_id: g.id, estado: 'generada', detalle: 'Salió de oficina Quito hacia bodega Quito', ocurrio_en: g.actualizado_en }); });
  // los viajes de ejemplo anteriores al último día ya no pertenecen al courier
  const rec = S.guias.filter(g => g.estado === 'en_ruta').slice(0, -2); rec.forEach(g => g.courier_id = null);
  S.guias.filter(g => g.estado === 'en_bodega' && g.oficina_origen_id === 'o1').slice(-1).forEach(g => g.courier_id = 'u4');
  grabar();
}
const grabar = () => { try { localStorage.setItem(LL, JSON.stringify(S)); } catch { /* sin almacenamiento: dura hasta recargar */ } };
try { S = JSON.parse(localStorage.getItem(LL)); } catch { /* vacío */ }

const cli = id => S.clientes.find(c => c.id === id), ofi = id => S.oficinas.find(o => o.id === id), aleat = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b % 10).join('');
const limpio = c => String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const buscar = c => { c = limpio(c); return S.guias.find(g => g.numero === c) || S.guias.find(g => { const f = S.facturas.find(f => f.id === g.factura_id); return f && (limpio(f.numero) === c || f.clave_acceso === c); }); };
const evento = (g, estado, detalle, nota, en) => { g.estado = estado; g.actualizado_en = new Date().toISOString(); S.eventos.push({ guia_id: g.id, estado, detalle, nota_interna: nota, ocurrio_en: en || g.actualizado_en, usuario: yo?.nombre }); };
const rol = (...r) => r.includes(yo?.rol) || falla('No tienes permiso para esta acción');
const saldoCredito = id => r2(S.guias.filter(g => g.pagador_id === id && g.condicion === 'credito' && g.estado !== 'anulada').reduce((a, g) => a + g.total - g.pagado, 0));
const pagar = (g, oficina_id, forma, monto, referencia, en) => { let d = diaEC(en || new Date()), t = en || new Date().toISOString(); while (S.cierres.some(c => c.oficina_id === oficina_id && c.fecha === d)) { d = diaEC(new Date(d + 'T12:00:00-05:00').getTime() + 864e5); t = d + 'T05:00:00Z'; } S.pagos.push({ id: uuid(), guia_id: g.id, oficina_id, condicion: g.condicion, forma, monto, referencia, recibido_en: t, usuario: yo?.nombre }); };

function alta(p, o, en, azar, por) {
  const t = totales(p.detalles, S.servicios), e = S.empresa, pag = cli(p.pagador_id), f0 = new Date(en).toISOString(); let fac = null;
  if (p.facturar !== false) {
    const pt = S.puntos.find(x => x.oficina_id === o.id); const sec = String(++pt.sec).padStart(9, '0'), dia = diaEC(en);
    fac = { id: uuid(), oficina_id: o.id, ambiente: e.ambiente, establecimiento: o.establecimiento, punto_emision: pt.codigo, secuencial: sec, numero: `${o.establecimiento}-${pt.codigo}-${sec}`, fecha_emision: dia,
      clave_acceso: claveAcceso({ fecha: dia, ruc: e.ruc, ambiente: e.ambiente, serie: o.establecimiento + pt.codigo, secuencial: sec, codigo: aleat(8) }),
      comprador_tipo: pag.tipo_identificacion, comprador_identificacion: pag.identificacion, comprador_razon_social: pag.razon_social, comprador_direccion: pag.direccion, comprador_correo: pag.correo,
      total_sin_impuestos: t.sin, total_descuento: t.descuento, total_iva: t.iva, importe_total: t.total, forma_pago_sri: p.condicion === 'pagada' ? { efectivo: '01', transferencia: '20', tarjeta: '19' }[p.forma_pago] : p.condicion === 'credito' ? '20' : '01',
      plazo_dias: p.condicion === 'credito' ? pag.dias_credito || 30 : 0, estado_sri: e.emision_activa ? 'pendiente' : 'borrador', detalles: t.detalles };
    S.facturas.push(fac);
  }
  const { detalles, facturar, forma_pago, referencia_pago, oficina_id, ...r } = p, des = cli(p.destinatario_id);
  const g = { ...r, numero: o.codigo + String(++o.sec_guia).padStart(6, '0') + azar, factura_id: fac?.id, oficina_origen_id: o.id, destinatario_nombre: des.razon_social, destinatario_telefono: des.telefono, total: t.total, pagado: p.condicion === 'pagada' ? t.total : 0, estado: 'generada', creado_en: f0, actualizado_en: f0 };
  S.guias.push(g); S.eventos.push({ guia_id: g.id, estado: 'generada', detalle: 'Recibido en oficina ' + o.nombre, ocurrio_en: f0 });
  if (g.pagado) S.pagos.push({ id: uuid(), guia_id: g.id, oficina_id: o.id, condicion: 'pagada', forma: forma_pago, monto: t.total, referencia: referencia_pago, recibido_en: f0, usuario: S.perfiles.find(u => u.id === por)?.nombre });
  return g;
}
const enDias = (iso, a, b) => { const d = diaEC(iso); return d >= a && d <= b; };
const cobros = id => S.pagos.filter(p => p.courier_id === id && !p.oficina_id).map(p => { const g = S.guias.find(g => g.id === p.guia_id); return { id: p.id, guia: g.numero, cliente: g.destinatario_nombre, forma: p.forma, monto: p.monto, referencia: p.referencia, en: p.cobrado_en }; });
const lista = g => ({ ...g, remitente: cli(g.remitente_id), factura: S.facturas.find(f => f.id === g.factura_id) });

const crudos = {
  async sesion() { try { yo = S.perfiles.find(p => p.id === sessionStorage.getItem('demo-u')) || yo; } catch { /* */ } return yo && { ...yo, oficina: ofi(yo.oficina_id) }; },
  async entrar({ rol }) { yo = S.perfiles.find(p => p.rol === rol); try { sessionStorage.setItem('demo-u', yo.id); } catch { /* */ } return { ...yo, oficina: ofi(yo.oficina_id) }; },
  async salir() { yo = null; try { sessionStorage.removeItem('demo-u'); } catch { /* */ } },
  async reiniciar() { for (const k of [...await kv.claves('foto:'), ...await kv.claves('cola:'), ...await kv.claves('ruta:')]) await kv.del(k); sembrar(); },
  async ejemplos() { const u = e => S.guias.filter(g => g.estado === e).at(-1); return [...['en_ruta', 'entregada'].map(u).filter(Boolean).map(g => ({ numero: g.numero })), ...S.recolecciones.filter(r => r.estado === 'programada').slice(0, 1).map(r => ({ numero: r.codigo }))]; },
  async rastrear(c) {
    const rq = S.recolecciones.find(r => r.codigo === limpio(c)), g = rq ? S.guias.find(g => g.id === rq.guia_id) : buscar(c);
    if (rq && !g) return { numero: rq.codigo, estado: { recolectada: 'recolectada', cancelada: 'anulada' }[rq.estado] || 'por_recolectar', bultos: rq.bultos_recogidos || rq.bultos, fragil: false, origen: rq.ciudad, destino: null, actualizado_en: rq.actualizado_en, recoleccion: true, fecha: rq.fecha, franja: rq.franja, fallida: rq.estado === 'fallida',
      eventos: [{ detalle: 'Recolección solicitada', en: rq.creado_en }, rq.recogido_en && { detalle: 'Recolectado en ' + rq.ciudad, en: rq.recogido_en }, rq.estado === 'fallida' && { detalle: 'No se pudo recoger. Coordinaremos otra visita', en: rq.actualizado_en }, rq.estado === 'cancelada' && { detalle: 'Recolección cancelada', en: rq.actualizado_en }].filter(Boolean) };
    if (!g) return null; const e = S.entregas.find(e => e.guia_id === g.id);
    return { numero: g.numero, estado: g.estado, bultos: g.bultos, fragil: g.fragil, recoleccion: S.recolecciones.some(r => r.guia_id === g.id), origen: ofi(g.oficina_origen_id).ciudad, destino: g.ciudad_destino, provincia_destino: prov(g.provincia_destino), actualizado_en: g.actualizado_en,
      eventos: S.eventos.filter(x => x.guia_id === g.id).sort((a, b) => a.ocurrio_en < b.ocurrio_en ? -1 : 1).map(x => ({ estado: x.estado, detalle: x.detalle, en: x.ocurrio_en })), entrega: e && { en: e.entregado_en, recibio: e.recibe_nombre.trim().split(/\s+/).map(w => w[0].toUpperCase() + '.').join(' '), fotos: e.fotos.length } };
  },
  async catalogos() { return { provincias: [...PROV].sort((a, b) => a.nombre.localeCompare(b.nombre)), oficinas: S.oficinas, servicios: S.servicios, empresa: S.empresa, puntos: S.puntos }; },
  async clientes(q = '') { const s = q.toLowerCase(); return S.clientes.filter(c => !s || c.razon_social.toLowerCase().includes(s) || c.identificacion.startsWith(s)).sort((a, b) => a.razon_social.localeCompare(b.razon_social)).slice(0, 20).map(c => ({ ...c, saldo: saldoCredito(c.id) })); },
  async guardarCliente(c) { rol('admin', 'oficina'); const { saldo, ...n } = c; if (S.clientes.some(x => x.identificacion === n.identificacion && x.id !== n.id)) falla('Ya existe un cliente con esa identificación');
    const v = cli(n.id); if (yo.rol !== 'admin') Object.assign(n, { credito_aprobado: v?.credito_aprobado || false, cupo_credito: v?.cupo_credito || 0 }); if (v) Object.assign(v, n); else S.clientes.push({ dias_credito: 30, ...n }); return cli(n.id); },
  async historial(id) { return S.guias.filter(g => g.remitente_id === id || g.destinatario_id === id).reverse().slice(0, 30); },
  async crearGuia(p) {
    rol('admin', 'oficina'); const rep = S.guias.find(g => g.id === p.id); if (rep) return { numero: rep.numero, repetida: true };
    const o = ofi(yo.rol === 'admin' ? p.oficina_id : yo.oficina_id) || falla('Selecciona la oficina de origen'), pag = cli(p.pagador_id), t = totales(p.detalles, S.servicios).total;
    if (!(t > 0)) falla('El valor del envío debe ser mayor a cero');
    if (p.condicion === 'credito') { if (!pag.credito_aprobado) falla(`${pag.razon_social} no tiene crédito aprobado`); const d = r2(pag.cupo_credito - saldoCredito(pag.id)); if (t > d) falla(`Supera el cupo: disponible $${d}`); }
    if (p.facturar && pag.tipo_identificacion === '07' && t > S.empresa.tope_consumidor_final) falla(`Sobre $${S.empresa.tope_consumidor_final} se debe identificar al comprador`);
    const { recoleccion_id, ...q } = p, rq = recoleccion_id && S.recolecciones.find(r => r.id === recoleccion_id); if (recoleccion_id && rq?.estado !== 'recolectada') falla('La recolección no está lista para generar guía');
    const g = alta(q, o, Date.now(), aleat(3), yo.id); if (rq) { Object.assign(rq, { estado: 'con_guia', guia_id: g.id }); S.eventos.push({ guia_id: g.id, estado: 'recolectada', detalle: 'Recolectado en ' + rq.ciudad, nota_interna: 'Recolección ' + rq.codigo, ocurrio_en: rq.recogido_en }); }
    return { numero: g.numero };
  },
  async guias({ q = '', estado = '' } = {}) { rol('admin', 'oficina'); const s = q.toLowerCase(); return S.guias.filter(g => (yo.rol === 'admin' || g.oficina_origen_id === yo.oficina_id) && (!estado || g.estado === estado) && (!s || g.numero.toLowerCase().includes(s) || g.destinatario_nombre.toLowerCase().includes(s))).sort((a, b) => a.creado_en < b.creado_en ? 1 : -1).slice(0, 60).map(lista); },
  async guia(n) {
    const g = S.guias.find(g => g.numero === n); if (!g || (yo.rol !== 'admin' && g.oficina_origen_id !== yo.oficina_id)) return null; const e = S.entregas.find(e => e.guia_id === g.id);
    const fotos = e ? await Promise.all(e.fotos.map(async t => { const b = await kv.get(`foto:${e.id}:${t}`); return { tipo: t, url: b && URL.createObjectURL(b) }; })) : [];
    return { ...lista(g), destinatario: cli(g.destinatario_id), pagador: cli(g.pagador_id), oficina: ofi(g.oficina_origen_id), eventos: S.eventos.filter(x => x.guia_id === g.id).sort((a, b) => a.ocurrio_en < b.ocurrio_en ? -1 : 1), entrega: e && { ...e, fotos } };
  },
  async anular(id, m) { rol('admin', 'oficina'); const g = S.guias.find(g => g.id === id); if (!['generada', 'en_bodega'].includes(g.estado)) falla('Solo se anula antes de salir a ruta'); if (g.pagado && yo.rol !== 'admin') falla('Tiene cobros registrados: solo el administrador puede anularla y devolver el dinero'); if ((m || '').length < 5) falla('Escribe el motivo');
    for (const p of S.pagos.filter(p => p.guia_id === id)) pagar(g, p.oficina_id, p.forma, -p.monto, 'Devolución por anulación'); g.pagado = 0; const f = S.facturas.find(f => f.id === g.factura_id); if (f) f.estado_sri = 'anulada'; evento(g, 'anulada', 'Guía anulada', m); },
  async cobrar(p) { rol('admin', 'oficina'); const g = S.guias.find(g => g.id === p.guia_id), s = r2(g.total - g.pagado); if (!(p.monto > 0) || p.monto > s) falla(`Saldo pendiente: $${s}`); pagar(g, yo.oficina_id || g.oficina_origen_id, p.forma, p.monto, p.referencia); g.pagado = r2(g.pagado + p.monto); },
  async programarRecoleccion(p) { rol('admin', 'oficina'); if (p.fecha < diaEC()) falla('La fecha ya pasó'); const n = new Date().toISOString(), codigo = 'R' + String(++S.secRec).padStart(6, '0') + aleat(3); S.recolecciones.push({ ...p, oficina_id: yo.oficina_id || p.oficina_id, codigo, estado: 'programada', creado_en: n, actualizado_en: n }); return { codigo }; },
  async recolecciones() { rol('admin', 'oficina'); return S.recolecciones.filter(r => yo.rol === 'admin' || r.oficina_id === yo.oficina_id).sort((a, b) => a.creado_en < b.creado_en ? 1 : -1).map(r => ({ ...r, cliente: cli(r.cliente_id), courier: S.perfiles.find(u => u.id === r.courier_id), guia: S.guias.find(g => g.id === r.guia_id) })); },
  async recoleccion(c) { const r = S.recolecciones.find(r => r.codigo === c); if (!r) return null; const b = await kv.get('foto:' + r.id); return { ...r, cliente: cli(r.cliente_id), foto: b && URL.createObjectURL(b) }; },
  async cambiarRecoleccion({ id, accion, motivo, ...x }) { rol('admin', 'oficina'); const r = S.recolecciones.find(r => r.id === id); if (!['programada', 'fallida'].includes(r.estado)) falla('Esta recolección ya no se puede cambiar'); if (accion === 'cancelar') { if ((motivo || '').length < 5) falla('Escribe el motivo'); Object.assign(r, { estado: 'cancelada', motivo }); } else { if (x.fecha < diaEC()) falla('La fecha ya pasó'); Object.assign(r, { estado: 'programada', motivo: null, fecha: x.fecha, franja: x.franja, courier_id: x.courier_id || null }); } r.actualizado_en = new Date().toISOString(); },
  async misRecolecciones() { rol('courier'); return S.recolecciones.filter(r => r.courier_id === yo.id && r.estado === 'programada').map(r => ({ ...r, cliente: cli(r.cliente_id).razon_social })); },
  async recolectar({ foto, bultos, ...p }) { rol('courier'); const r = S.recolecciones.find(r => r.id === p.id); if (['recolectada', 'con_guia'].includes(r.estado)) return { repetida: true }; if (r.estado !== 'programada') falla(`La recolección ${r.codigo} ya no está activa`); if (!foto) falla('Falta la foto de la carga'); await kv.set('foto:' + r.id, foto); Object.assign(r, p, { bultos_recogidos: bultos, estado: 'recolectada', actualizado_en: new Date().toISOString() }); return {}; },
  async recoleccionFallida({ id, motivo }) { rol('courier'); Object.assign(S.recolecciones.find(r => r.id === id), { estado: 'fallida', motivo, actualizado_en: new Date().toISOString() }); },
  async guardarOficina({ id, ...o }) { rol('admin'); if (S.oficinas.some(x => x.id !== id && (x.codigo === o.codigo || x.establecimiento === o.establecimiento))) falla('Ya existe una oficina con ese código o establecimiento'); if (o.es_matriz) S.oficinas.forEach(x => x.es_matriz = false); else if (id && ofi(id).es_matriz) o.es_matriz = true; if (id) Object.assign(ofi(id), o); else { const n = uuid(); S.oficinas.push({ id: n, sec_guia: 0, ...o }); S.puntos.push({ id: uuid(), oficina_id: n, codigo: '001', activo: true, sec: 0 }); } },
  async usuarios() { rol('admin'); return S.perfiles.map(u => ({ activo: true, ...u, oficina: ofi(u.oficina_id) })); },
  async crearUsuario() { falla('En la demostración no se crean usuarios.'); }, async activarUsuario(id, a) { rol('admin'); S.perfiles.find(u => u.id === id).activo = a; },
  async recibir({ codigo, ocurrio }) { rol('admin', 'bodega'); const g = buscar(codigo) || falla(`No existe una guía con el código ${codigo}`), o = ofi(yo.oficina_id); if (g.estado === 'en_bodega' && g.bodega_actual_id === o.id) return { numero: g.numero, repetida: true }; if (['entregada', 'anulada'].includes(g.estado)) falla(`La guía ${g.numero} ya está ${g.estado}`);
    g.bodega_actual_id = o.id; if (['en_ruta', 'novedad'].includes(g.estado)) g.courier_id = null; S.despachos.forEach(d => d.activas = d.activas.filter(x => x !== g.id)); evento(g, 'en_bodega', 'En bodega ' + o.ciudad, null, ocurrio); return { numero: g.numero, repetida: false }; },
  async inventario() { return S.guias.filter(g => g.estado === 'en_bodega' && g.bodega_actual_id === yo.oficina_id).map(g => ({ id: g.id, numero: g.numero, destino: g.ciudad_destino, provincia: g.provincia_destino, bultos: g.bultos, fragil: g.fragil, descripcion: g.descripcion, desde: g.actualizado_en, courier: S.perfiles.find(u => u.id === g.courier_id)?.nombre })); },
  async porRecibir() { return S.guias.filter(g => g.estado === 'generada' && g.enviada_bodega_en && g.bodega_destino_id === yo.oficina_id).map(g => ({ numero: g.numero, oficina: ofi(g.oficina_origen_id).nombre, destino: g.ciudad_destino, bultos: g.bultos, fragil: g.fragil, enviada_en: g.enviada_bodega_en })); },
  async porEnviar() { rol('admin', 'oficina'); return S.guias.filter(g => g.estado === 'generada' && (yo.rol === 'admin' || g.oficina_origen_id === yo.oficina_id)); },
  async enviarABodega(ids, b) { rol('admin', 'oficina'); const gs = S.guias.filter(g => ids.includes(g.id) && !g.enviada_bodega_en); for (const g of gs) { g.bodega_destino_id = b; g.enviada_bodega_en = new Date().toISOString(); evento(g, 'generada', `Salió de oficina ${ofi(g.oficina_origen_id).nombre} hacia bodega ${ofi(b).nombre}`); } return gs.length; },
  async vehiculos() { return [...new Map(S.despachos.map(d => [d.placa, { placa: d.placa, chofer: d.chofer }])).values()]; },
  async couriers() { return S.perfiles.filter(p => p.rol === 'courier').map(({ id, nombre }) => ({ id, nombre })); },
  async despachar(p) { rol('admin', 'bodega'); const gs = p.guias.map(id => S.guias.find(g => g.id === id)); if (!gs.length) falla('Escanea al menos una guía'); const m = gs.filter(g => g.estado !== 'en_bodega' || g.bodega_actual_id !== yo.oficina_id); if (m.length) falla('No están en tu bodega: ' + m.map(g => g.numero).join(', '));
    S.despachos.push({ ...p, oficina_id: yo.oficina_id, salida_en: new Date().toISOString(), activas: [...p.guias] }); for (const g of gs) { g.bodega_actual_id = null; if (p.courier_id) g.courier_id = p.courier_id; evento(g, 'en_ruta', 'En ruta hacia ' + prov(p.provincia_destino), `Placa ${p.placa} · ${p.chofer}`); } return { guias: gs.length }; },
  async misEntregas() { rol('courier'); return S.guias.filter(g => g.courier_id === yo.id && ['en_bodega', 'en_ruta', 'novedad'].includes(g.estado)).map(g => ({ id: g.id, numero: g.numero, estado: g.estado, destinatario: g.destinatario_nombre, telefono: g.destinatario_telefono, ciudad: g.ciudad_destino, direccion: g.direccion_destino, referencia: g.referencia_destino, lat: g.destino_lat, lng: g.destino_lng, bultos: g.bultos, fragil: g.fragil, descripcion: g.descripcion, por_cobrar: g.condicion === 'al_cobro' ? r2(g.total - g.pagado) : 0, bodega: ofi(g.bodega_actual_id)?.nombre })); },
  async porAsignar() { rol('admin'); return S.guias.filter(g => ['generada', 'en_bodega', 'en_ruta', 'novedad'].includes(g.estado)).map(g => ({ ...g, courier: S.perfiles.find(u => u.id === g.courier_id) })); },
  async asignar(ids, c) { rol('admin'); if (!ids.length) falla('Marca al menos una guía'); S.guias.filter(g => ids.includes(g.id)).forEach(g => g.courier_id = c || null); return ids.length; },
  async miCaja() { rol('courier'); return { cobros: cobros(yo.id), liquidaciones: S.liquidaciones.filter(l => l.courier_id === yo.id).reverse().map(l => ({ ...l, en: l.recibido_en })), entregas: S.entregas.map(e => ({ e, g: S.guias.find(g => g.id === e.guia_id) })).filter(x => x.g.courier_id === yo.id).sort((a, b) => a.e.entregado_en < b.e.entregado_en ? 1 : -1).slice(0, 40).map(({ e, g }) => ({ en: e.entregado_en, guia: g.numero, ciudad: g.ciudad_destino, recibio: e.recibe_nombre })) }; },
  async porLiquidar() { if (yo.rol !== 'admin' && !ofi(yo.oficina_id)?.es_matriz) falla('Los couriers liquidan en la oficina matriz'); return S.perfiles.filter(u => u.rol === 'courier').map(u => ({ id: u.id, nombre: u.nombre, cobros: cobros(u.id) })).filter(u => u.cobros.length); },
  async liquidar(p) { if (S.liquidaciones.some(l => l.id === p.id)) return { repetida: true }; const ps = S.pagos.filter(x => p.pagos.includes(x.id) && !x.oficina_id), m = S.oficinas.find(o => o.es_matriz); if (ps.length !== p.pagos.length || !ps.length) falla('Los cobros cambiaron. Actualiza la pantalla e intenta de nuevo');
    const efe = r2(ps.filter(x => x.forma === 'efectivo').reduce((a, x) => a + x.monto, 0)), dif = r2(p.efectivo_recibido - efe); if (dif && (p.observacion || '').length < 5) falla(`Hay una diferencia de $${dif}: explica el motivo`);
    let t = new Date().toISOString(), d = diaEC(); while (S.cierres.some(c => c.oficina_id === m.id && c.fecha === d)) { d = diaEC(new Date(d + 'T12:00:00-05:00').getTime() + 864e5); t = d + 'T05:00:00Z'; }
    S.liquidaciones.push({ ...p, oficina_id: m.id, efectivo_sistema: efe, diferencia: dif, otros_medios: r2(ps.reduce((a, x) => a + x.monto, 0) - efe), recibido_en: new Date().toISOString() }); ps.forEach(x => Object.assign(x, { oficina_id: m.id, liquidacion_id: p.id, recibido_en: t })); return { diferencia: dif }; },
  async liquidaciones() { return [...S.liquidaciones].reverse().slice(0, 15).map(l => ({ ...l, courier: S.perfiles.find(u => u.id === l.courier_id) })); },
  async entregar({ fotos, ...p }) { rol('courier'); if (S.entregas.some(e => e.id === p.id)) return { repetida: true }; const g = S.guias.find(g => g.id === p.guia_id), d = S.despachos.find(d => d.activas.includes(p.guia_id)) || { activas: [] }; if (g.courier_id !== yo.id || !['en_ruta', 'novedad'].includes(g.estado)) falla('Esta guía no está asignada a tu ruta'); if (['paquete', 'receptor', 'guia_firmada'].some(t => !fotos[t])) falla('Faltan fotos');
    const debe = r2(g.total - g.pagado); if (g.condicion === 'al_cobro' && debe > 0) { if (p.cobro_monto !== debe || !p.cobro_forma) falla(`Debes cobrar $${debe} antes de entregar`); S.pagos.push({ id: uuid(), guia_id: g.id, oficina_id: null, courier_id: yo.id, condicion: g.condicion, forma: p.cobro_forma, monto: debe, referencia: p.cobro_referencia, recibido_en: p.entregado_en, cobrado_en: p.entregado_en, usuario: yo.nombre }); g.pagado = g.total; }
    for (const t in fotos) await kv.set(`foto:${p.id}:${t}`, fotos[t]); S.entregas.push({ ...p, fotos: Object.keys(fotos) }); d.activas = d.activas.filter(x => x !== g.id); evento(g, 'entregada', 'Entregado en ' + g.ciudad_destino, p.observaciones, p.entregado_en); return {}; },
  async novedad({ guia_id, motivo, ocurrio }) { rol('courier'); evento(S.guias.find(g => g.id === guia_id), 'novedad', 'Intento de entrega sin éxito', motivo, ocurrio); },
  async caja({ desde, hasta, oficina }) { rol('admin', 'oficina'); const o = yo.rol === 'admin' ? oficina : yo.oficina_id, G = id => S.guias.find(g => g.id === id);
    return { pagos: S.pagos.filter(p => p.oficina_id && (!o || p.oficina_id === o) && enDias(p.recibido_en, desde, hasta)).sort((a, b) => a.recibido_en < b.recibido_en ? -1 : 1).map(p => { const g = G(p.guia_id); return { en: p.recibido_en, guia: g.numero, factura: lista(g).factura?.numero, cliente: cli(g.pagador_id).razon_social, condicion: p.condicion, forma: p.forma, monto: p.monto, referencia: p.referencia, oficina: ofi(p.oficina_id).nombre, usuario: p.usuario }; }),
      pendientes: S.guias.filter(g => g.estado !== 'anulada' && g.pagado < g.total && (!o || g.oficina_origen_id === o) && enDias(g.creado_en, desde, hasta)).map(g => ({ id: g.id, en: g.creado_en, guia: g.numero, cliente: cli(g.pagador_id).razon_social, condicion: g.condicion, saldo: r2(g.total - g.pagado), estado: g.estado })) }; },
  async cierre(fecha, o) { return S.cierres.find(c => c.fecha === fecha && c.oficina_id === o); },
  async cerrarCaja({ fecha, contado, observacion }) { rol('oficina'); const s = r2(S.pagos.filter(p => p.oficina_id === yo.oficina_id && p.forma === 'efectivo' && diaEC(p.recibido_en) === fecha).reduce((a, p) => a + p.monto, 0)); S.cierres.push({ oficina_id: yo.oficina_id, fecha, efectivo_sistema: s, efectivo_contado: contado, diferencia: r2(contado - s), observacion }); },
  async tablero(f) { rol('admin'); const costo = g => { const d = S.despachos.filter(d => d.guias.includes(g.id) && d.costo_viaje != null); return d.length ? d.reduce((a, d) => a + d.costo_viaje * g.total / d.guias.reduce((x, id) => x + S.guias.find(g => g.id === id).total, 0), 0) : null; };
    const G = S.guias.filter(g => g.estado !== 'anulada' && enDias(g.creado_en, f.desde, f.hasta) && (!f.oficina || g.oficina_origen_id === f.oficina) && (!f.provincia || g.provincia_destino === f.provincia) && (!f.estado || g.estado === f.estado)), s = (a, k) => r2(a.reduce((x, g) => x + k(g), 0));
    const grupo = (k, n) => Object.values(Object.groupBy ? Object.groupBy(G, k) : G.reduce((m, g) => ((m[k(g)] ??= []).push(g), m), {})).map(a => { const c = a.filter(g => costo(g) != null); return { ...n(a[0]), ingresos: s(a, g => g.total), guias: a.length, bultos: s(a, g => g.bultos), por_cobrar: s(a, g => g.total - g.pagado), margen: c.length ? r2(s(c, g => g.total) - s(c, costo)) : null }; }).sort((a, b) => b.ingresos - a.ingresos);
    const pend = c => s(G.filter(g => g.condicion === c), g => g.total - g.pagado), est = {}; G.forEach(g => est[g.estado] = (est[g.estado] || 0) + 1);
    return { totales: { ingresos: s(G, g => g.total), guias: G.length, bultos: s(G, g => g.bultos), cobrado: s(G, g => g.pagado), credito_pendiente: pend('credito'), al_cobro_pendiente: pend('al_cobro') }, oficinas: grupo(g => g.oficina_origen_id, g => ({ nombre: ofi(g.oficina_origen_id).nombre })), provincias: grupo(g => g.provincia_destino, g => ({ nombre: prov(g.provincia_destino) })), rutas: grupo(g => g.oficina_origen_id + g.provincia_destino, g => ({ oficina: ofi(g.oficina_origen_id).nombre, provincia: prov(g.provincia_destino) })), estados: est, dias: grupo(g => diaEC(g.creado_en), g => ({ dia: diaEC(g.creado_en) })).sort((a, b) => a.dia < b.dia ? -1 : 1) }; },
  async guardarEmpresa(e) { rol('admin'); Object.assign(S.empresa, e); },
  async guardarFirma() { falla('En la demostración no se guardan firmas. Conéctala a Supabase para cargar tu .p12.'); },
};
if (!S?.guias) sembrar();
// guarda tras cada operación y entrega copias, como lo haría un servidor
export const api = Object.fromEntries(Object.entries(crudos).map(([k, f]) => [k, async (...a) => { const r = await f(...a); grabar(); return r && k !== 'guia' && k !== 'recoleccion' ? structuredClone(r) : r; }]));
