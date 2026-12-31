// Documentos en hoja A4: factura/RIDE, manifiesto y reportes PDF, Excel y CSV. La guía se imprime desde termica.js.
import { cargar, guardarArchivo, imprimirPDF, dinero, fecha, fechaHora, CONDICION, FORMAS, TIPO_ID } from './ui.js';
import { barras } from './barcode.js';
import { impuestos } from './sri.js';
import { CONFIG } from './config.js';
const pdf = async o => { await cargar('jspdf'); await cargar('autotable'); return new window.jspdf.jsPDF({ unit: 'mm', ...o }); };
const linear = (d, txt, x, y, w, h) => { const { b, ancho } = barras(txt), k = w / ancho; d.setFillColor(0); b.forEach(([p, n]) => d.rect(x + p * k, y, n * k, h, 'F')); };
export async function ride(g, e) {
  const f = g.factura, d = await pdf({ format: 'a4' });
  const T = (t, x, y, s = 9, b, o) => { d.setFontSize(s); d.setFont('helvetica', b ? 'bold' : 'normal'); d.text(t, x, y, o); };
  try { const b = await (await fetch('icon-512.png')).blob(), u = await new Promise(o => { const r = new FileReader(); r.onload = () => o(r.result); r.readAsDataURL(b); }); d.addImage(u, 'PNG', 82, 10, 22, 22); } catch { /* sin logo si no carga */ }
  T(e.nombre_comercial, 15, 22, 18, 1); T([e.razon_social, 'Matriz: ' + e.direccion_matriz, 'Sucursal: ' + g.oficina.direccion, 'Obligado a llevar contabilidad: ' + (e.obligado_contabilidad ? 'SÍ' : 'NO')], 15, 30);
  T('FACTURA', 110, 20, 14, 1); T(['RUC: ' + e.ruc, 'No. ' + f.numero, 'Emisión: ' + fecha(f.fecha_emision), 'Ambiente: ' + (+f.ambiente === 2 ? 'PRODUCCIÓN' : 'PRUEBAS'), 'Clave de acceso:'], 110, 27);
  linear(d, f.clave_acceso, 110, 49, 85, 11); T(f.clave_acceso, 152.5, 64, 7.5, 0, { align: 'center' });
  const ok = f.estado_sri === 'autorizada' && +f.ambiente === 2;
  if (!ok) { d.setDrawColor(180, 0, 0); d.setTextColor(180, 0, 0); d.rect(15, 50, 85, 13); T(['DOCUMENTO SIN VALIDEZ TRIBUTARIA', 'Borrador: no autorizado por el SRI'], 57.5, 55.5, 10, 1, { align: 'center' }); d.setTextColor(0); d.setDrawColor(0); }
  T([`Cliente: ${f.comprador_razon_social}`, `${TIPO_ID[f.comprador_tipo]}: ${f.comprador_identificacion}`, `Dirección: ${f.comprador_direccion || '-'}`, `Guía: ${g.numero}`], 15, 73);
  d.autoTable({ startY: 92, head: [['Código', 'Descripción', 'Cant.', 'P. unitario', 'Descuento', 'Total']], body: f.detalles.map(l => [l.servicio, l.descripcion, l.cantidad, (+l.precio_unitario).toFixed(2), (+l.descuento).toFixed(2), (+l.base).toFixed(2)]), headStyles: { fillColor: [0, 107, 44] }, styles: { fontSize: 9 }, columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } } });
  d.autoTable({ startY: d.lastAutoTable.finalY + 4, margin: { left: 120 }, theme: 'plain', styles: { fontSize: 9, cellPadding: 1.2 }, columnStyles: { 1: { halign: 'right' } }, body: [...impuestos(f.detalles).flatMap(i => [[`Subtotal IVA ${i.tarifa}%`, i.base.toFixed(2)], ...(i.tarifa ? [[`IVA ${i.tarifa}%`, i.valor.toFixed(2)]] : [])]), ['Descuento', (+f.total_descuento).toFixed(2)], [{ content: 'VALOR TOTAL', styles: { fontStyle: 'bold' } }, { content: (+f.importe_total).toFixed(2), styles: { fontStyle: 'bold' } }]] });
  await guardarArchivo(`Factura ${f.numero}${ok ? '' : ' borrador'}.pdf`, d.output('blob'));
}
const logo = async () => { try { const b = await (await fetch('icon-512.png')).blob(); return await new Promise(o => { const r = new FileReader(); r.onload = () => o(r.result); r.readAsDataURL(b); }); } catch { return null; } };
export const nViaje = n => 'M' + String(n).padStart(6, '0');
/** Manifiesto de carga: una línea por guía, con código de barras y casilla para verificar contra cada producto. */
export async function manifiesto(v) {
  const d = await pdf({ format: 'a4', orientation: 'landscape' }), L = await logo(), W = 297, gs = v.guias, tot = k => gs.reduce((a, g) => a + (+g[k] || 0), 0), bul = tot('bultos'), kg = tot('peso_kg'), cob = tot('por_cobrar');
  const T = (t, x, y, s = 10, b, o) => { d.setFontSize(s); d.setFont('helvetica', b ? 'bold' : 'normal'); d.text(String(t), x, y, o); };
  if (L) d.addImage(L, 'PNG', 11, 5, 23, 23);
  T('MANIFIESTO DE CARGA', 38, 14, 17, 1); T(CONFIG.giro + ' ' + CONFIG.marca, 38, 20, 10); if (v.version > 1) T(`Versión ${v.version}: reemplaza a los manifiestos anteriores de este viaje`, 38, 26, 10, 1);
  T('No. ' + nViaje(v.numero), W - 12, 14, 17, 1, { align: 'right' }); T('Salida: ' + fechaHora(v.salida_en), W - 12, 21, 12, 1, { align: 'right' });
  d.autoTable({ startY: 31, theme: 'grid', styles: { fontSize: 10, cellPadding: 1.8, textColor: 0, lineColor: 120 }, headStyles: { fillColor: [0, 107, 44], textColor: 255 }, margin: { left: 12, right: 12 }, head: [['Placa', 'Chofer', 'Courier', 'Ayudante', 'Destino']], body: [[{ content: v.placa, styles: { fontStyle: 'bold', fontSize: 13 } }, v.chofer, v.courier || 'Sin courier', v.ayudante || '', v.destino]] });
  d.autoTable({ startY: d.lastAutoTable.finalY + 3, theme: 'grid', rowPageBreak: 'avoid', margin: { left: 12, right: 12, bottom: 14 }, styles: { fontSize: 9, cellPadding: 1.6, textColor: 0, lineColor: 150, minCellHeight: 15, valign: 'middle' }, headStyles: { fillColor: [0, 107, 44], textColor: 255, minCellHeight: 7 },
    head: [['OK', 'N.º', 'Guía', 'Destinatario y dirección', 'Contenido', 'Bultos', 'Kg', 'Por cobrar']],
    body: gs.map((g, i) => ['', i + 1, g.numero, `${g.destinatario}\n${g.direccion}, ${g.ciudad}${g.telefono ? '\nTel. ' + g.telefono : ''}`, `${g.descripcion}${g.fragil ? '\nFRÁGIL' : ''}`, g.bultos, g.peso_kg || '', g.por_cobrar > 0 ? dinero(g.por_cobrar) : '']),
    columnStyles: { 0: { cellWidth: 11 }, 1: { cellWidth: 10, halign: 'center' }, 2: { cellWidth: 58, valign: 'bottom', halign: 'center', fontStyle: 'bold' }, 4: { cellWidth: 58 }, 5: { cellWidth: 16, halign: 'center', fontStyle: 'bold', fontSize: 12 }, 6: { cellWidth: 14, halign: 'right' }, 7: { cellWidth: 24, halign: 'right' } },
    didDrawCell: c => { if (c.section !== 'body') return; if (c.column.index === 0) { d.setLineWidth(.4); d.rect(c.cell.x + 3, c.cell.y + c.cell.height / 2 - 2.5, 5, 5); } if (c.column.index === 2) linear(d, gs[c.row.index].numero, c.cell.x + 5, c.cell.y + 1.5, c.cell.width - 10, 8); } });
  let y = d.lastAutoTable.finalY + 8; if (y > 165) { d.addPage(); y = 20; }
  T(`${gs.length} ${gs.length === 1 ? 'guía' : 'guías'}   ·   ${bul} ${bul === 1 ? 'bulto' : 'bultos'}${kg ? `   ·   ${kg.toFixed(1)} kg` : ''}${cob ? `   ·   Por cobrar ${dinero(cob)}` : ''}`, 12, y, 14, 1);
  T('Marca cada guía al verificarla contra el producto. Firma solo si la carga está completa.', 12, y + 6, 9); y += 28; d.setLineWidth(.3);
  [['Entrega: bodega', v.despacho], ['Recibe: chofer', v.chofer], ['Recibe: courier', v.courier]].forEach(([t, n], i) => { const x = 12 + i * 92; d.line(x, y, x + 80, y); T(t, x, y + 5, 10, 1); T(n || 'Nombre:', x, y + 10, 9); T('Cédula:', x, y + 15, 9); });
  const n = d.getNumberOfPages(); for (let i = 1; i <= n; i++) { d.setPage(i); T(`${nViaje(v.numero)} · versión ${v.version} · impreso ${fechaHora(new Date())} · página ${i} de ${n}`, W - 12, 204, 8, 0, { align: 'right' }); }
  await imprimirPDF(`Manifiesto ${nViaje(v.numero)} v${v.version}.pdf`, d);
}
/** Manifiesto en CSV para Excel en español: punto y coma, coma decimal y una fila por guía. */
export async function manifiestoCSV(v) {
  const t = x => { const s = String(x ?? '').replace(/\s+/g, ' ').trim(); return `"${(/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
  const tel = x => /^\d+$/.test(x || '') ? `"=""${x}"""` : t(x); // conserva el cero inicial en Excel
  const n = x => x == null || x === '' ? '' : String(+x).replace('.', ','), hora = fechaHora(v.salida_en).split(', ').pop();
  const filas = v.guias.map((g, i) => [t(nViaje(v.numero)), v.version, t(fecha(v.salida_en)), t(hora), t(v.placa), t(v.chofer), t(v.courier || 'Sin courier'), t(v.ayudante), t(v.destino), i + 1, t(g.numero), t(g.destinatario), tel(g.telefono), t(g.ciudad), t(g.direccion), t(g.descripcion), t(g.fragil ? 'Sí' : 'No'), g.bultos, n(g.peso_kg), n(g.por_cobrar || 0)]);
  const cab = ['Manifiesto', 'Versión', 'Fecha de salida', 'Hora de salida', 'Placa', 'Chofer', 'Courier', 'Ayudante', 'Destino', 'N.º', 'Guía', 'Destinatario', 'Teléfono', 'Ciudad', 'Dirección', 'Contenido', 'Frágil', 'Bultos', 'Peso kg', 'Por cobrar'].map(t);
  await guardarArchivo(`Manifiesto ${nViaje(v.numero)} v${v.version}.csv`, new Blob(['\ufeff' + [cab, ...filas].map(f => f.join(';')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' }));
}
const COL = ['Fecha', 'Guía', 'Factura', 'Cliente', 'Condición', 'Forma', 'Referencia', 'Oficina', 'Registró', 'Monto'];
const fila = p => [fechaHora(p.en), p.guia, p.factura || '', p.cliente, CONDICION[p.condicion], FORMAS[p.forma], p.referencia || '', p.oficina, p.usuario || '', +p.monto];
export async function cajaPDF(r, titulo, resumen) {
  const d = await pdf({ format: 'a4', orientation: 'landscape' });
  d.setFontSize(16); d.text(`${CONFIG.marca}: reporte de caja`, 14, 16); d.setFontSize(10); d.text(titulo, 14, 23); const op = { headStyles: { fillColor: [0, 107, 44] }, styles: { fontSize: 8 } };
  d.autoTable({ ...op, startY: 28, tableWidth: 110, head: [['Resumen', 'Valor']], body: resumen.map(([a, b]) => [a, dinero(b)]), columnStyles: { 1: { halign: 'right' } } });
  d.autoTable({ ...op, startY: d.lastAutoTable.finalY + 6, head: [COL], body: r.pagos.map(fila).map(f => [...f.slice(0, 9), dinero(f[9])]), columnStyles: { 9: { halign: 'right' } } });
  if (r.gastos.length) d.autoTable({ ...op, startY: d.lastAutoTable.finalY + 6, head: [['Gastos de couriers', 'Courier', 'Tipo', 'Detalle', 'Valor']], body: r.gastos.map(g => [fechaHora(g.en), g.courier, g.categoria, g.detalle || '', dinero(g.monto)]) });
  if (r.pendientes.length) d.autoTable({ ...op, startY: d.lastAutoTable.finalY + 6, head: [['Por cobrar', 'Guía', 'Cliente', 'Condición', 'Saldo']], body: r.pendientes.map(p => [fechaHora(p.en), p.guia, p.cliente, CONDICION[p.condicion], dinero(p.saldo)]) });
  await guardarArchivo(`Caja ${titulo.replace(/[^\p{L}\d -]/gu, ' ')}.pdf`, d.output('blob'));
}
export async function cajaExcel(r, titulo, resumen) {
  await cargar('xlsx'); const X = window.XLSX, w = X.utils.book_new(), hoja = (n, a, an) => { const h = X.utils.aoa_to_sheet(a); h['!cols'] = an.map(wch => ({ wch })); X.utils.book_append_sheet(w, h, n); };
  hoja('Resumen', [[titulo], [], ['Concepto', 'Valor USD'], ...resumen], [38, 14]); hoja('Ingresos', [COL, ...r.pagos.map(fila)], [16, 15, 19, 26, 11, 14, 16, 12, 22, 10]);
  hoja('Gastos', [['Fecha', 'Courier', 'Tipo', 'Detalle', 'Monto'], ...r.gastos.map(g => [fechaHora(g.en), g.courier, g.categoria, g.detalle || '', +g.monto])], [16, 24, 16, 30, 10]);
  hoja('Transferido', [['Fecha', 'Courier', 'Cuenta', 'Voucher', 'Monto'], ...r.depositos.map(d => [fechaHora(d.en), d.courier, d.destino === 'dueno' ? 'Dueño' : 'Oficina', d.voucher, +d.monto])], [16, 24, 12, 20, 10]);
  hoja('Por cobrar', [['Fecha', 'Guía', 'Cliente', 'Condición', 'Saldo'], ...r.pendientes.map(p => [fechaHora(p.en), p.guia, p.cliente, CONDICION[p.condicion], +p.saldo])], [16, 15, 26, 11, 10]);
  await guardarArchivo(`Caja ${titulo.replace(/[^\p{L}\d -]/gu, ' ')}.xlsx`, new Blob([X.write(w, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}
const COLC = ['Fecha', 'Oficina', 'Total ingresado', 'Efectivo', 'Transferencias', 'Tarjetas', 'Gastos couriers', 'Transf. couriers', 'Debe haber', 'Contado', 'Diferencia', 'Estado', 'Cerró', 'Observación', 'Nota de gerencia'];
const EC = { sin_cerrar: 'Sin cerrar', por_verificar: 'Por verificar', verificado: 'Verificado', observado: 'Observado' }, n2 = x => Math.round(x * 100) / 100;
const filaC = c => [fecha(c.fecha), c.oficina, n2(+c.efectivo + +c.transferencia + +c.tarjeta), +c.efectivo, +c.transferencia, +c.tarjeta, +c.gastos, +c.depositos, +c.debe, c.contado == null ? '' : +c.contado, c.diferencia == null ? '' : +c.diferencia, EC[c.estado], c.cerro || '', c.observacion || '', c.nota || ''];
const consolidado = l => { const g = {}; for (const c of l) { const f = filaC(c), o = g[c.oficina] ??= [c.oficina, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; for (let i = 0; i < 9; i++) o[i + 1] = n2(o[i + 1] + (+f[i + 2] || 0)); if (c.estado === 'sin_cerrar') o[10]++; if (c.estado === 'por_verificar') o[11]++; } const v = Object.values(g).sort((a, b) => a[0].localeCompare(b[0])); return [...v, ['CONSOLIDADO', ...Array.from({ length: 11 }, (_, i) => n2(v.reduce((a, x) => a + x[i + 1], 0)))]]; };
const COLO = ['Oficina', ...COLC.slice(2, 11), 'Días sin cerrar', 'Por verificar'];
export const cierresExcel = (l, tit) => libro(`Cierres ${tit}.xlsx`, [['Consolidado', [[`${CONFIG.marca}: cierres de caja`], [tit], [], COLO, ...consolidado(l)], [24, 14, 12, 14, 12, 14, 14, 12, 12, 12, 13, 13]], ['Cierres', [COLC, ...l.map(filaC)], [12, 24, 14, 12, 14, 12, 14, 14, 12, 12, 12, 14, 22, 30, 30]],
  ['Recaudo couriers', [['Fecha de caja', 'Oficina', 'Courier', 'Recibido', 'Efectivo entregado', 'Transferido a la empresa', 'Clientes por banco', 'Gastos', 'Diferencia', 'Observación'], ...l.flatMap(c => c.recaudos.map(r => [fecha(c.fecha), c.oficina, r.courier, fechaHora(r.en), +r.recibido, +r.depositos, +r.otros, +r.gastos, +r.diferencia, r.observacion || '']))], [13, 24, 24, 16, 16, 20, 17, 10, 11, 30]]]);
export async function cierresPDF(l, tit) {
  const d = await pdf({ format: 'a4', orientation: 'landscape' }), op = { headStyles: { fillColor: [0, 107, 44] }, styles: { fontSize: 7.5, cellPadding: 1.4 }, margin: { left: 10, right: 10 } }, der = (a, b) => Object.fromEntries(Array.from({ length: b - a + 1 }, (_, i) => [a + i, { halign: 'right' }])), V = (f, a, b) => f.map((x, i) => i >= a && i <= b && x !== '' ? dinero(x) : x);
  d.setFontSize(16); d.text(`${CONFIG.marca}: cierres de caja`, 10, 15); d.setFontSize(10); d.text(tit, 10, 22);
  const co = consolidado(l); d.autoTable({ ...op, startY: 27, head: [COLO], body: co.map(f => V(f, 1, 9)), columnStyles: der(1, 11), didParseCell: x => { if (x.section === 'body' && x.row.index === co.length - 1) x.cell.styles.fontStyle = 'bold'; } });
  d.autoTable({ ...op, startY: d.lastAutoTable.finalY + 7, head: [COLC.slice(0, 13)], body: l.map(filaC).map(f => V(f, 2, 10).slice(0, 13)), columnStyles: der(2, 10) });
  await guardarArchivo(`Cierres ${tit}.pdf`, d.output('blob'));
}
const libro = async (nombre, hojas) => { await cargar('xlsx'); const X = window.XLSX, w = X.utils.book_new(); for (const [n, filas, anchos] of hojas) { const h = X.utils.aoa_to_sheet(filas); h['!cols'] = anchos.map(wch => ({ wch })); X.utils.book_append_sheet(w, h, n); } await guardarArchivo(nombre, new Blob([X.write(w, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); };
export const nominaExcel = (l, cat) => libro('Nomina de empleados.xlsx', [['Nómina', [['Nombre', 'Cédula', 'Cargo', 'Teléfono', 'Correo', 'Dirección', 'Oficina', 'Ingreso', 'Sueldo', 'Estado'], ...l.map(e => [e.nombre, e.cedula, e.cargo, e.telefono || '', e.correo || '', e.direccion || '', cat.oficinas.find(o => o.id === e.oficina_id)?.nombre || '', e.fecha_ingreso || '', e.sueldo == null ? '' : +e.sueldo, e.activo ? 'Activo' : 'Inactivo'])], [28, 14, 20, 14, 26, 30, 14, 12, 10, 10]]]);
export const camionesExcel = (l, mes, cuenta, nombre) => libro(`Camiones ${mes}.xlsx`, [['Camiones', [[`Pagos de ${nombre(mes)}`], [], ['Placa', 'Marca', 'Modelo', 'Año', 'Chasis', 'Motor', 'Chofer', 'Teléfono', 'Dueño', 'Valor del mes', 'Pagado', 'Falta', 'Estado'], ...l.map(c => { const k = cuenta(c, mes); return [c.placa, c.marca, c.modelo || '', +c.anio, c.chasis, c.motor || '', c.chofer, c.chofer_telefono || '', c.propietario || '', k.valor, k.pagado, k.falta, k.estado]; })], [11, 14, 12, 7, 22, 18, 26, 14, 24, 13, 11, 11, 14]],
  ['Pagos', [['Fecha', 'Placa', 'Tipo', 'Forma', 'Referencia', 'Nota', 'Monto', 'Estado'], ...l.flatMap(c => c.pagos.filter(p => p.mes.slice(0, 7) === mes).map(p => [p.pagado_el, c.placa, { total: 'Pago total', parcial: 'Pago parcial', adelanto: 'Adelanto' }[p.tipo], FORMAS[p.forma], p.referencia || '', p.nota || '', +p.monto, p.anulado_en ? 'Anulado' : 'Válido']))], [12, 11, 14, 14, 18, 24, 11, 10]]]);
export function cuentaExcel(e, c, x) {
  const s = l => l.reduce((a, y) => a + +y.monto, 0), g = c.gastos.filter(y => y.estado !== 'rechazado');
  return libro(`Cuenta ${e.nombre.replace(/[^\p{L}\d ]/gu, '')} ${x.desde} a ${x.hasta}.xlsx`, [['Resumen', [[e.nombre], [`${x.desde} a ${x.hasta}`], [], ['Cobrado', s(c.cobros)], ['Gastos', s(g)], ['Cobros menos gastos', s(c.cobros) - s(g)], ['Entregas', c.entregas.total], ['Guías verificadas', c.entregas.verificadas]], [26, 14]],
    ['Cobros', [['Fecha', 'Guía', 'Cliente', 'Forma', 'Voucher', 'Estado', 'Monto'], ...c.cobros.map(y => [fechaHora(y.en), y.guia, y.cliente, FORMAS[y.forma], y.referencia || '', y.liquidado ? 'Liquidado' : 'Por liquidar', +y.monto])], [16, 15, 26, 14, 16, 13, 10]], ['Gastos', [['Fecha', 'Tipo', 'Detalle', 'Estado', 'Monto'], ...c.gastos.map(y => [fechaHora(y.en), y.categoria, y.detalle || '', y.estado, +y.monto])], [16, 16, 30, 12, 10]], ['Transferido', [['Fecha', 'Cuenta', 'Voucher', 'Estado', 'Monto'], ...c.depositos.map(y => [fechaHora(y.en), y.destino === 'dueno' ? 'Dueño' : 'Oficina', y.referencia, y.estado, +y.monto])], [16, 12, 20, 12, 10]]]);
}
