// Documentos: etiqueta térmica 100×150 mm (una por bulto), factura/RIDE, reportes PDF y Excel.
import { cargar, guardarArchivo, imprimirPDF, dinero, fecha, fechaHora, CONDICION, FORMAS, TIPO_ID } from './ui.js';
import { barras } from './barcode.js';
import { impuestos } from './sri.js';
import { CONFIG } from './config.js';
const pdf = async o => { await cargar('jspdf'); await cargar('autotable'); return new window.jspdf.jsPDF({ unit: 'mm', ...o }); };
const linear = (d, txt, x, y, w, h) => { const { b, ancho } = barras(txt), k = w / ancho; d.setFillColor(0); b.forEach(([p, n]) => d.rect(x + p * k, y, n * k, h, 'F')); };
export async function etiquetas(g) {
  const d = await pdf({ format: [100, 150] });
  for (let i = 1; i <= g.bultos; i++) {
    if (i > 1) d.addPage([100, 150]);
    const T = (t, x, y, s, b, o) => { d.setFontSize(s); d.setFont('helvetica', b ? 'bold' : 'normal'); d.text(t, x, y, o); }, corta = (t, w, n) => d.splitTextToSize(String(t || ''), w).slice(0, n);
    T(CONFIG.marca, 6, 11, 14, 1); T(`Bulto ${i} de ${g.bultos}`, 94, 11, 12, 1, { align: 'right' }); d.setLineWidth(.5); d.line(6, 15, 94, 15);
    T('Destino', 6, 21, 9); T(corta(g.ciudad_destino.toUpperCase(), 88, 1), 6, 31, 26, 1);
    T('Para', 6, 39, 9); T(corta(g.destinatario_nombre, 88, 1), 6, 45, 13, 1); T(corta(`${g.direccion_destino}${g.referencia_destino ? '. ' + g.referencia_destino : ''}`, 88, 2), 6, 51, 10); T(g.destinatario_telefono || '', 6, 61, 11, 1);
    d.line(6, 65, 94, 65); T(`De: ${corta(g.remitente.razon_social, 80, 1)}`, 6, 71, 10); T(corta(g.descripcion, 88, 1), 6, 77, 10); T(fechaHora(g.creado_en), 94, 71, 9, 0, { align: 'right' });
    if (g.fragil) { d.setFillColor(0); d.rect(6, 82, 42, 12, 'F'); d.setTextColor(255); T('FRÁGIL', 27, 90.5, 19, 1, { align: 'center' }); d.setTextColor(0); }
    if (g.condicion === 'al_cobro') { d.rect(52, 82, 42, 12); T(`COBRAR ${dinero(g.total)}`, 73, 89.8, 13, 1, { align: 'center' }); }
    linear(d, g.numero, 14, 99, 72, 28); T(g.numero, 50, 134, 16, 1, { align: 'center' });
    T('Recibí conforme (firma y cédula):', 6, 141, 8); d.setLineWidth(.2); d.line(50, 145, 94, 145);
  }
  await guardarArchivo(`Etiqueta ${g.numero}.pdf`, d.output('blob'));
}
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
  d.autoTable({ startY: 31, theme: 'grid', styles: { fontSize: 10, cellPadding: 1.8, textColor: 0, lineColor: 120 }, headStyles: { fillColor: [0, 107, 44], textColor: 255 }, margin: { left: 12, right: 12 }, head: [['Placa', 'Chofer', 'Courier', 'Ayudante', 'Sale de', 'Destino']], body: [[{ content: v.placa, styles: { fontStyle: 'bold', fontSize: 13 } }, v.chofer, v.courier || 'Sin courier', v.ayudante || '', 'Bodega ' + v.bodega, v.destino]] });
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
  hoja('Por cobrar', [['Fecha', 'Guía', 'Cliente', 'Condición', 'Saldo'], ...r.pendientes.map(p => [fechaHora(p.en), p.guia, p.cliente, CONDICION[p.condicion], +p.saldo])], [16, 15, 26, 11, 10]);
  await guardarArchivo(`Caja ${titulo.replace(/[^\p{L}\d -]/gu, ' ')}.xlsx`, new Blob([X.write(w, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}
const libro = async (nombre, hojas) => { await cargar('xlsx'); const X = window.XLSX, w = X.utils.book_new(); for (const [n, filas, anchos] of hojas) { const h = X.utils.aoa_to_sheet(filas); h['!cols'] = anchos.map(wch => ({ wch })); X.utils.book_append_sheet(w, h, n); } await guardarArchivo(nombre, new Blob([X.write(w, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); };
export const nominaExcel = (l, cat) => libro('Nomina de empleados.xlsx', [['Nómina', [['Nombre', 'Cédula', 'Cargo', 'Teléfono', 'Correo', 'Dirección', 'Oficina', 'Ingreso', 'Sueldo', 'Estado'], ...l.map(e => [e.nombre, e.cedula, e.cargo, e.telefono || '', e.correo || '', e.direccion || '', cat.oficinas.find(o => o.id === e.oficina_id)?.nombre || '', e.fecha_ingreso || '', e.sueldo == null ? '' : +e.sueldo, e.activo ? 'Activo' : 'Inactivo'])], [28, 14, 20, 14, 26, 30, 14, 12, 10, 10]]]);
export function cuentaExcel(e, c, x) {
  const s = l => l.reduce((a, y) => a + +y.monto, 0), g = c.gastos.filter(y => y.estado !== 'rechazado');
  return libro(`Cuenta ${e.nombre.replace(/[^\p{L}\d ]/gu, '')} ${x.desde} a ${x.hasta}.xlsx`, [['Resumen', [[e.nombre], [`${x.desde} a ${x.hasta}`], [], ['Cobrado', s(c.cobros)], ['Gastos', s(g)], ['Cobros menos gastos', s(c.cobros) - s(g)], ['Entregas', c.entregas.total], ['Guías verificadas', c.entregas.verificadas]], [26, 14]],
    ['Cobros', [['Fecha', 'Guía', 'Cliente', 'Forma', 'Estado', 'Monto'], ...c.cobros.map(y => [fechaHora(y.en), y.guia, y.cliente, FORMAS[y.forma], y.liquidado ? 'Liquidado' : 'Por liquidar', +y.monto])], [16, 15, 26, 14, 13, 10]], ['Gastos', [['Fecha', 'Tipo', 'Detalle', 'Estado', 'Monto'], ...c.gastos.map(y => [fechaHora(y.en), y.categoria, y.detalle || '', y.estado, +y.monto])], [16, 16, 30, 12, 10]]]);
}
