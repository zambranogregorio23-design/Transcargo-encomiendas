// Adaptador real. La seguridad vive en la base (RLS + funciones); aquí solo se llama.
import { CONFIG } from '../config.js';
import { cargar } from '../ui.js';
import { red } from '../offline.js';
const INTERNO = '@transcargo-encomiendas.netlify.app';   // quien entra con cédula tiene un correo interno que no recibe mensajes
let sb; const FOTOS = ['paquete', 'receptor', 'guia_firmada'];
const cliente = async () => { if (!sb) { await cargar('supabase'); sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY); } return sb; };
const listo = ({ data, error, status }) => { if (error) { const e = new Error(error.message); e.red = status === 0 || status >= 500 || /fetch/i.test(error.message); throw e; } return data; };
const rpc = async (f, a) => listo(await (await cliente()).rpc(f, a));
const tabla = async t => (await cliente()).from(t);
async function subir(ruta, foto, bucket = 'entregas') {
  const { error } = await (await cliente()).storage.from(bucket).upload(ruta, foto, { contentType: 'image/jpeg' });
  if (!error || +error.statusCode === 409 || /exists/i.test(error.message)) return true;      // ya subió en un intento anterior
  if (/row-level|unauthorized/i.test(error.message)) return false;                              // ya registrada o no asignada: la función da el motivo exacto
  const e = new Error('No se pudo subir la foto'); e.red = true; throw e;
}
const REL = '*, factura:facturas(*, detalles:factura_detalles(*)), remitente:clientes!guias_remitente_id_fkey(*), destinatario:clientes!guias_destinatario_id_fkey(*), pagador:clientes!guias_pagador_id_fkey(*), oficina:oficinas!guias_oficina_origen_id_fkey(*)';

export const api = {
  async sesion() {
    const s = await cliente();
    if (!red.ok) return JSON.parse(localStorage.getItem('perfil') || 'null');   // la app abre sin señal con el último usuario
    const { data: { session } } = await s.auth.getSession(); if (!session) return null;
    const p = listo(await s.from('perfiles').select('*, oficina:oficinas(*)').eq('id', session.user.id).eq('activo', true).maybeSingle());
    const { proveedor } = await rpc('estado_licencia').catch(() => ({})); if (proveedor) { const q = p || { id: session.user.id, nombre: 'Proveedor', rol: 'proveedor' }; q.proveedor = true; localStorage.setItem('perfil', JSON.stringify(q)); return q; }
    if (!p) { const a = await rpc('mi_acceso_cliente'); if (a) { const q = { id: session.user.id, nombre: a.nombre, cliente: a.cliente, rol: 'cliente' }; localStorage.setItem('perfil', JSON.stringify(q)); return q; } }
    if (!p) { await s.auth.signOut(); throw new Error('Tu usuario aún no tiene un rol asignado'); }
    localStorage.setItem('perfil', JSON.stringify(p)); return p;
  },
  async entrar({ usuario, clave }) { const u = usuario.trim(), { error } = await (await cliente()).auth.signInWithPassword({ email: u.includes('@') ? u : u.replace(/[^0-9A-Za-z]/g, '').toLowerCase() + INTERNO, password: clave }); if (error) throw new Error(/fetch|network/i.test(error.message) ? 'Sin conexión. Revisa tu internet' : /banned/i.test(error.message) ? 'Tu usuario está desactivado' : 'Usuario o contraseña incorrectos'); return this.sesion(); },
  async salir() { localStorage.removeItem('perfil'); await (await cliente()).auth.signOut(); },
  rastrear: c => rpc('rastrear_guia', { p_codigo: c }),
  async catalogos() {
    const l = await Promise.all(['provincias', 'oficinas', 'servicios', 'empresa', 'puntos_emision'].map(async t => listo(await (await tabla(t)).select('*'))));
    return { provincias: l[0].sort((a, b) => a.nombre.localeCompare(b.nombre)), oficinas: l[1], servicios: l[2].filter(s => s.activo), empresa: l[3][0], puntos: l[4] };
  },
  async clientes(q = '') {
    let c = (await tabla('clientes')).select('*, direcciones:cliente_direcciones(*)').order('razon_social').limit(20);
    const s = q.replace(/[^\p{L}\p{N} .-]/gu, ''); if (s) c = c.or(`razon_social.ilike.%${s}%,identificacion.ilike.${s}%`);
    return listo(await c);
  },
  async guardarCliente({ direcciones, ...c }) {
    const g = listo(await (await tabla('clientes')).upsert(c).select().single());
    if (direcciones?.length) listo(await (await tabla('cliente_direcciones')).upsert(direcciones.map(d => ({ ...d, cliente_id: g.id }))));
    return { ...g, direcciones };
  },
  async historial(id) { return listo(await (await tabla('guias')).select('*').or(`remitente_id.eq.${id},destinatario_id.eq.${id}`).order('creado_en', { ascending: false }).limit(30)); },
  crearGuia: p => rpc('crear_guia', { p }),
  async guias({ q = '', estado = '' } = {}) {
    let c = (await tabla('guias')).select('*, remitente:clientes!guias_remitente_id_fkey(razon_social), factura:facturas(numero,estado_sri)').order('creado_en', { ascending: false }).limit(60);
    const s = q.replace(/[^\p{L}\p{N} -]/gu, ''); if (s) c = c.or(`numero.ilike.%${s}%,destinatario_nombre.ilike.%${s}%`); if (estado) c = c.eq('estado', estado);
    return listo(await c);
  },
  async guia(numero) {
    const g = listo(await (await tabla('guias')).select(REL + ', lineas:guia_bultos(*), eventos:guia_eventos(*), entrega:entregas(*, fotos:entrega_fotos(*))').eq('numero', numero).maybeSingle()); if (!g) return null;
    g.eventos.sort((a, b) => a.ocurrio_en.localeCompare(b.ocurrio_en)); g.entrega = Array.isArray(g.entrega) ? g.entrega[0] : g.entrega;
    if (g.entrega) for (const f of g.entrega.fotos) f.url = (await sb.storage.from('entregas').createSignedUrl(f.ruta, 600)).data?.signedUrl;
    return g;
  },
  anular: (id, m) => rpc('anular_guia', { p_guia: id, p_motivo: m }),
  cobrar: p => rpc('registrar_cobro', { p_guia: p.guia_id, p_monto: p.monto, p_forma: p.forma, p_referencia: p.referencia }),
  recibir: ({ codigo, ocurrio }) => rpc('recibir_en_bodega', { p_codigo: codigo, p_ocurrio: ocurrio }),
  inventario: () => rpc('inventario_bodega'), couriers: () => rpc('couriers_de_mi_oficina'), porRecibir: () => rpc('por_recibir'),
  async porEnviar() { return listo(await (await tabla('guias')).select('id,numero,destinatario_nombre,ciudad_destino,bultos,fragil,condicion,total,pagado,enviada_bodega_en').eq('estado', 'generada').order('creado_en').limit(500)); },
  enviarABodega: guias => rpc('enviar_a_bodega', { p_guias: guias }),
  async vehiculos() { const v = listo(await (await tabla('despachos')).select('placa,chofer').order('salida_en', { ascending: false }).limit(200)); const reg = await rpc('camiones_viaje').catch(() => []), k = p => p.replace('-', ''); return [...new Map([...v.reverse(), ...reg].map(x => [k(x.placa), x])).values()]; },
  async constancia(x) { const { data, error } = await (await cliente()).functions.invoke('constancia', { body: x }); if (error) throw new Error('No se pudo consultar'); return data; },
  async empleados() { return listo(await (await tabla('empleados')).select('*').order('nombre')); },
  async guardarEmpleado({ foto, ...e }, antes) { if (foto) { const ruta = `${e.id}/${crypto.randomUUID()}.jpg`; if (!await subir(ruta, foto, 'domicilios')) throw new Error('No se pudo subir la foto de la casa'); e.casa_foto = ruta; } const { error } = await (await tabla('empleados')).upsert(e); if (error) throw new Error(/duplicate/i.test(error.message) ? (/perfil/.test(error.message) ? 'Ese usuario ya está unido a otro empleado' : 'Ya existe un empleado con esa cédula') : error.message); if (foto && antes) await (await cliente()).storage.from('domicilios').remove([antes]); },
  personalViaje: () => rpc('personal_viaje'), cuentaCourier: (c, d, h) => rpc('cuenta_courier', { p_courier: c, p_desde: d, p_hasta: h }),
  async gasto({ foto, courier_id, ...p }) { if (foto) await subir(`${courier_id}/${p.id}.jpg`, foto, 'gastos'); return rpc('registrar_gasto', { p: { ...p, con_foto: !!foto } }); },
  async deposito({ foto, courier_id, ...p }) { await subir(`${courier_id}/${p.id}.jpg`, foto, 'vouchers'); return rpc('registrar_deposito', { p }); },
  quitarDeposito: id => rpc('quitar_deposito', { p_id: id }),
  async fotoVoucher(r) { return (await (await cliente()).storage.from('vouchers').createSignedUrl(r, 600)).data?.signedUrl; },
  quitarGasto: id => rpc('quitar_gasto', { p_id: id }),
  async fotoGasto(g) { return (await (await cliente()).storage.from('gastos').createSignedUrl(g.foto_ruta, 600)).data?.signedUrl; },
  porVerificar: () => rpc('entregas_por_verificar'),
  async verificar(c) { const e = await rpc('verificar_entrega', { p_codigo: c }); for (const f of e.fotos || []) f.url = (await sb.storage.from('entregas').createSignedUrl(f.ruta, 600)).data?.signedUrl; return e; },
  siniestros: guia => rpc('siniestros_visibles', { p_guia: guia || null }),
  async siniestrosPendientes() { const { count, error } = await (await tabla('siniestros')).select('id', { count: 'exact', head: true }).eq('estado', 'reportado'); return error ? 0 : count; },
  async reportarSiniestro({ fotos, ...p }) { const { data: { session } } = await (await cliente()).auth.getSession(); for (const [k, b] of Object.entries(fotos)) if (!await subir(`${session.user.id}/${p.id}/${k}.jpg`, b, 'siniestros')) break; return rpc('reportar_siniestro', { p: { ...p, fotos: Object.keys(fotos) } }); },
  verificarSiniestro: x => rpc('verificar_siniestro', { p_id: x.id, p_estado: x.estado, p_resolucion: x.resolucion }),
  async fotosSiniestro(s) { const b = (await cliente()).storage.from('siniestros'); return Promise.all(s.fotos.map(async r => ({ tipo: r.split('/').pop().replace('.jpg', ''), url: (await b.createSignedUrl(r, 600)).data?.signedUrl }))); },
  cierresGerencia: x => rpc('cierres_gerencia', { p_desde: x.desde, p_hasta: x.hasta, p_oficina: x.oficina || null }), revisarCierre: x => rpc('revisar_cierre', { p_oficina: x.oficina, p_fecha: x.fecha, p_revision: x.revision, p_nota: x.nota || null }),
  creditos: async () => (await rpc('creditos_lista')).map(c => ({ ...c, accesos: c.accesos.map(a => ({ ...a, correo: a.correo.replace(INTERNO, '') })) })), portal: () => rpc('portal_cliente'), crearGuiaCliente: p => rpc('crear_guia_cliente', { p }), guiasCliente: n => rpc('guias_cliente', { p_numero: n }),
  async guardarCredito({ id, ...c }) { listo(await (await tabla('clientes')).update(c).eq('id', id)); },
  async guardarTarifa({ id, ...t }) { const q = await tabla('tarifas_cliente'), { error } = await (id ? q.update(t).eq('id', id) : q.insert(t)); if (error) throw new Error(/tarifa_unica/.test(error.message) ? 'Ese tipo de bulto ya tiene precio para ese destino' : error.message); },
  async activarAcceso(id, activo) { listo(await (await tabla('accesos_cliente')).update({ activo }).eq('user_id', id)); },
  licencia: () => rpc('estado_licencia'), administrarLicencia: p => rpc('administrar_licencia', { p }),
  rutasEntregas: () => rpc('rutas_entregas'), rutasAvance: () => rpc('rutas_avance'), despacharRuta: p => rpc('despachar_ruta', { p }), ubicarPunto: (t, id, p, aprox = false) => rpc('ubicar_punto', { p_tipo: t, p_id: id, p_lat: p.lat, p_lng: p.lng, p_aprox: aprox }),
  viajes: () => rpc('viajes'), corregirViaje: p => rpc('corregir_viaje', { p }),
  despachar: p => rpc('despachar', { p }), misEntregas: () => rpc('mis_entregas'),
  async entregar({ fotos, voucher, courier_id, ...p }) {
    if (voucher) await subir(`${courier_id}/${p.id}.jpg`, voucher, 'vouchers');
    for (const t of FOTOS) if (!await subir(`${p.guia_id}/${p.id}/${t}.jpg`, fotos[t])) break;
    return rpc('registrar_entrega', { p });
  },
  novedad: ({ guia_id, motivo, ocurrio }) => rpc('reportar_novedad', { p_guia: guia_id, p_motivo: motivo, p_ocurrio: ocurrio }),
  caja: ({ desde, hasta, oficina }) => rpc('reporte_caja', { p_desde: desde, p_hasta: hasta, p_oficina: oficina || null }),
  async cierre(fecha, oficina) { return listo(await (await tabla('cierres_caja')).select('*').eq('fecha', fecha).eq('oficina_id', oficina).maybeSingle()); },
  cerrarCaja: ({ fecha, contado, observacion }) => rpc('cerrar_caja', { p_fecha: fecha, p_contado: contado, p_observacion: observacion }),
  tablero: f => rpc('tablero_gerencial', { p_desde: f.desde, p_hasta: f.hasta, p_oficina: f.oficina || null, p_provincia: f.provincia || null, p_estado: f.estado || null }),
  async guardarEmpresa(e) { const t = () => tabla('empresa'); if (!listo(await (await t()).update(e).eq('id', 1).select('id')).length) listo(await (await t()).insert(e)); },
  programarRecoleccion: p => rpc('programar_recoleccion', { p }),
  async recolecciones() { return listo(await (await tabla('recolecciones')).select('*, cliente:clientes(*, direcciones:cliente_direcciones(*)), courier:perfiles!recolecciones_courier_id_fkey(nombre), guia:guias(numero)').order('creado_en', { ascending: false }).limit(60)); },
  async recoleccion(c) { const r = listo(await (await tabla('recolecciones')).select('*, cliente:clientes(*, direcciones:cliente_direcciones(*))').eq('codigo', c).maybeSingle()); if (r?.foto_ruta) r.foto = (await sb.storage.from('entregas').createSignedUrl(r.foto_ruta, 600)).data?.signedUrl; return r; },
  cambiarRecoleccion: x => rpc('cambiar_recoleccion', { p_id: x.id, p_accion: x.accion, p_fecha: x.fecha || null, p_franja: x.franja || null, p_courier: x.courier_id || null, p_motivo: x.motivo || null }),
  misRecolecciones: () => rpc('mis_recolecciones'),
  async recolectar({ foto, ...p }) { await subir(`${p.id}/recoleccion/paquete.jpg`, foto); return rpc('registrar_recoleccion', { p }); },
  recoleccionFallida: ({ id, motivo }) => rpc('recoleccion_fallida', { p_id: id, p_motivo: motivo }),
  async porAsignar() { return listo(await (await tabla('guias')).select('id,numero,estado,destinatario_nombre,ciudad_destino,direccion_destino,provincia_destino,bultos,fragil,condicion,total,pagado,courier_id,courier:perfiles!guias_courier_id_fkey(nombre)').in('estado', ['generada', 'en_bodega', 'en_ruta', 'novedad']).order('creado_en').limit(500)); },
  asignar: (guias, courier) => rpc('asignar_courier', { p_guias: guias, p_courier: courier || null }),
  enviarCierre: p => rpc('enviar_cierre', { p }), miCaja: () => rpc('mi_caja'), porLiquidar: () => rpc('couriers_por_liquidar'), liquidar: p => rpc('liquidar_courier', { p }),
  async liquidaciones() { return listo(await (await tabla('liquidaciones')).select('*, courier:perfiles!liquidaciones_courier_id_fkey(nombre)').order('recibido_en', { ascending: false }).limit(15)); },
  async guardarOficina({ id, ...o }) { if (id) listo(await (await tabla('oficinas')).update(o).eq('id', id)); else { const n = listo(await (await tabla('oficinas')).insert(o).select('id').single()); listo(await (await tabla('puntos_emision')).insert({ oficina_id: n.id, codigo: '001' })); } },
  usuarios: () => rpc('usuarios_lista'),
  async crearUsuario(u) { const { data, error } = await (await cliente()).functions.invoke('usuarios', { body: u }); if (error || data?.error) throw new Error(data?.error || 'No se pudo crear el usuario. Intenta de nuevo.'); return data.id; },
  async ponerClave(id, clave) { const { data, error } = await (await cliente()).functions.invoke('usuarios', { body: { accion: 'clave', id, clave } }); if (error || data?.error) throw new Error(data?.error || 'No se pudo cambiar la contraseña. Intenta de nuevo.'); },
  editarUsuario: u => rpc('editar_usuario', { p_id: u.id, p_nombre: u.nombre, p_rol: u.rol || null, p_oficina: u.oficina_id || null }),
  async cambiarAcceso(id, usuario) { const { data, error } = await (await cliente()).functions.invoke('usuarios', { body: { accion: 'acceso', id, correo: usuario } }); if (error || data?.error) throw new Error(data?.error || 'No se pudo cambiar la cédula o correo. Intenta de nuevo.'); },
  async cambiarMiClave(clave) { const { error } = await (await cliente()).auth.updateUser({ password: clave }); if (error) throw new Error(/different/i.test(error.message) ? 'Escribe una contraseña distinta a la actual' : /reauth|recent/i.test(error.message) ? 'Por seguridad, sal, vuelve a entrar e inténtalo de nuevo' : 'No se pudo cambiar. Usa al menos 8 caracteres'); },
  async fotoCasa(ruta) { return (await (await cliente()).storage.from('domicilios').createSignedUrl(ruta, 600)).data?.signedUrl; },
  async camiones() { return listo(await (await tabla('camiones')).select('*, meses:camion_meses(mes,valor,pagos:camion_pagos(*))').order('placa')).map(c => ({ ...c, pagos: c.meses.flatMap(m => m.pagos).sort((a, b) => a.creado_en < b.creado_en ? 1 : -1) })); },
  async guardarCamion(c) { const { error } = await (await tabla('camiones')).upsert(c); if (error) throw new Error(/duplicate/i.test(error.message) ? (/chasis/.test(error.message) ? 'Ese número de chasis ya está registrado' : 'Esa placa ya está registrada') : error.message); },
  pagarCamion: p => rpc('pagar_camion', { p }), anularPagoCamion: (id, m) => rpc('anular_pago_camion', { p_id: id, p_motivo: m }),
  async activarUsuario(id, activo) { listo(await (await tabla('perfiles')).update({ activo }).eq('id', id)); },
  async guardarFirma({ archivo, clave, vence }) {
    const ruta = `firma-${Date.now()}.p12`; listo(await (await cliente()).storage.from('firmas').upload(ruta, archivo)); await rpc('guardar_firma', { p_ruta: ruta, p_clave: clave, p_vence: vence || null });
  },
};
