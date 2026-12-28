// Reglas del SRI que no dependen de la interfaz. Se prueban en tests/sri.test.mjs
export function modulo11(d) {
  let s = 0, w = 2;
  for (let i = d.length - 1; i >= 0; i--) { s += +d[i] * w; w = w === 7 ? 2 : w + 1; }
  const r = 11 - s % 11; return r === 11 ? 0 : r === 10 ? 1 : r;
}
/** fecha: 'AAAA-MM-DD'. Devuelve 49 dígitos. */
export function claveAcceso({ fecha, tipo = '01', ruc, ambiente, serie, secuencial, codigo }) {
  const [a, m, d] = fecha.split('-'), b = `${d}${m}${a}${tipo}${ruc}${ambiente}${serie}${secuencial}${codigo}1`;
  if (!/^\d{48}$/.test(b)) throw new Error('Datos inválidos para la clave de acceso');
  return b + modulo11(b);
}
export function cedulaValida(c) {
  if (!/^\d{10}$/.test(c) || !(+c.slice(0, 2) >= 1 && +c.slice(0, 2) <= 24 || c.startsWith('30')) || +c[2] > 5) return false;
  const s = [...c.slice(0, 9)].reduce((a, x, i) => { let n = +x * (i % 2 ? 1 : 2); return a + (n > 9 ? n - 9 : n); }, 0);
  return (10 - s % 10) % 10 === +c[9];
}
/** Devuelve el mensaje de error, o '' si es válida. El RUC se valida por forma: hay RUC vigentes que no cumplen el dígito verificador. */
export function errorIdentificacion(tipo, id) {
  if (tipo === '05') return cedulaValida(id) ? '' : 'La cédula no es válida';
  if (tipo === '04') return /^\d{10}001$/.test(id) && (+id.slice(0, 2) <= 24 && +id.slice(0, 2) > 0 || id.startsWith('30')) ? '' : 'El RUC debe tener 13 dígitos y terminar en 001';
  if (tipo === '07') return id === '9999999999999' ? '' : 'Consumidor final usa 9999999999999';
  return /^[A-Za-z0-9-]{3,20}$/.test(id) ? '' : 'Entre 3 y 20 letras o números';
}
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
/** Mismo cálculo que crear_guia() en la base: el IVA se redondea por tarifa. */
export function totales(lineas, servicios) {
  const det = lineas.map((l, i) => {
    const s = servicios.find(x => x.codigo === l.servicio); if (!s) throw new Error('Hay un servicio que no existe');
    const base = r2(l.cantidad * l.precio - (l.descuento || 0));
    return { linea: i + 1, servicio: s.codigo, descripcion: l.descripcion || s.nombre, cantidad: l.cantidad, precio_unitario: l.precio, descuento: l.descuento || 0,
      iva_codigo: s.iva_codigo, iva_tarifa: +s.iva_tarifa, base, iva: r2(base * s.iva_tarifa / 100) };
  });
  const g = impuestos(det), sin = r2(det.reduce((a, d) => a + d.base, 0)), iva = r2(g.reduce((a, x) => a + x.valor, 0));
  return { detalles: det, sin, iva, descuento: r2(det.reduce((a, d) => a + d.descuento, 0)), total: r2(sin + iva) };
}
export function impuestos(det) {
  const m = new Map();
  for (const d of det) { const k = d.iva_codigo; const x = m.get(k) || { codigo: k, tarifa: +d.iva_tarifa, base: 0 }; x.base = r2(x.base + +d.base); m.set(k, x); }
  return [...m.values()].map(x => ({ ...x, valor: r2(x.base * x.tarifa / 100) }));
}
const x = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c])).replace(/\s+/g, ' ').trim();
const n = v => (+v).toFixed(2);
const t = (k, v) => v == null || v === '' ? '' : `<${k}>${x(v)}</${k}>`;
/** XML de factura 1.1.0 SIN firmar. Valídalo contra el XSD vigente del SRI antes de activar la emisión. */
export function xmlFactura({ factura: f, empresa: e, oficina: o, guia }) {
  const [a, m, d] = f.fecha_emision.split('-');
  return `<?xml version="1.0" encoding="UTF-8"?>
<factura id="comprobante" version="1.1.0"><infoTributaria>${t('ambiente', f.ambiente)}${t('tipoEmision', 1)}${t('razonSocial', e.razon_social)}${t('nombreComercial', e.nombre_comercial)}${t('ruc', e.ruc)}${t('claveAcceso', f.clave_acceso)}${t('codDoc', '01')}${t('estab', f.establecimiento)}${t('ptoEmi', f.punto_emision)}${t('secuencial', f.secuencial)}${t('dirMatriz', e.direccion_matriz)}${t('agenteRetencion', e.agente_retencion)}${t('contribuyenteRimpe', e.regimen_rimpe)}</infoTributaria><infoFactura>${t('fechaEmision', `${d}/${m}/${a}`)}${t('dirEstablecimiento', o.direccion)}${t('contribuyenteEspecial', e.contribuyente_especial)}${t('obligadoContabilidad', e.obligado_contabilidad ? 'SI' : 'NO')}${t('tipoIdentificacionComprador', f.comprador_tipo)}${t('razonSocialComprador', f.comprador_razon_social)}${t('identificacionComprador', f.comprador_identificacion)}${t('direccionComprador', f.comprador_direccion)}${t('totalSinImpuestos', n(f.total_sin_impuestos))}${t('totalDescuento', n(f.total_descuento))}<totalConImpuestos>${impuestos(f.detalles).map(i => `<totalImpuesto>${t('codigo', 2)}${t('codigoPorcentaje', i.codigo)}${t('baseImponible', n(i.base))}${t('valor', n(i.valor))}</totalImpuesto>`).join('')}</totalConImpuestos>${t('propina', '0.00')}${t('importeTotal', n(f.importe_total))}${t('moneda', 'DOLAR')}<pagos><pago>${t('formaPago', f.forma_pago_sri)}${t('total', n(f.importe_total))}${f.plazo_dias ? t('plazo', f.plazo_dias) + t('unidadTiempo', 'dias') : ''}</pago></pagos></infoFactura><detalles>${f.detalles.map(l => `<detalle>${t('codigoPrincipal', l.servicio)}${t('descripcion', l.descripcion)}${t('cantidad', n(l.cantidad))}${t('precioUnitario', n(l.precio_unitario))}${t('descuento', n(l.descuento))}${t('precioTotalSinImpuesto', n(l.base))}<impuestos><impuesto>${t('codigo', 2)}${t('codigoPorcentaje', l.iva_codigo)}${t('tarifa', +l.iva_tarifa)}${t('baseImponible', n(l.base))}${t('valor', n(l.iva))}</impuesto></impuestos></detalle>`).join('')}</detalles><infoAdicional><campoAdicional nombre="Guia">${x(guia.numero)}</campoAdicional>${f.comprador_correo ? `<campoAdicional nombre="Email">${x(f.comprador_correo)}</campoAdicional>` : ''}</infoAdicional></factura>`;
}
