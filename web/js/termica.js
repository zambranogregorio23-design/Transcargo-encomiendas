// Impresión en rollo de 80 mm (Epson TM-T88VII y similares): 72 mm útiles, 180 ppp, solo negro, corte por página.
import { cargar, imprimirPDF, dinero, fecha, fechaHora } from './ui.js';
import { barras } from './barcode.js';
import { CONFIG } from './config.js';
import { nViaje } from './pdf.js';
const W = 80, X = 4, A = 72, PUNTO = 25.4 / 180;
const leerLogo = async () => { try { const b = await (await fetch('logo-termica.png')).blob(); return await new Promise(o => { const r = new FileReader(); r.onload = () => o(r.result); r.readAsDataURL(b); }); } catch { return null; } };
const hora = d => `${fecha(d)} ${fechaHora(d).split(', ').pop()}`;

/** Lienzo que avanza hacia abajo; cada bloque mueve el cursor. */
function rollo(d, logo) {
  const t = { y: 4,
    texto(s, tam = 9, b, o = {}) { d.setFontSize(tam); d.setFont('helvetica', b ? 'bold' : 'normal'); const x = o.al === 'c' ? W / 2 : o.al === 'd' ? X + A : X + (o.x || 0), l = d.splitTextToSize(String(s ?? ''), o.w || A - (o.x || 0)).slice(0, o.n || 9), alto = tam * .3528 * 1.16; l.forEach((r, i) => d.text(r, x, t.y + tam * .3528 * .82 + i * alto, { align: o.al === 'c' ? 'center' : o.al === 'd' ? 'right' : 'left' })); if (!o.fijo) t.y += l.length * alto + (o.m ?? .8); return l.length * alto; },
    grande(s, max, min, o = {}) { let k = max; d.setFont('helvetica', 'bold'); for (d.setFontSize(k); k > min && d.getTextWidth(s) > A; d.setFontSize(k)) k -= 1; t.texto(s, k, 1, { n: 2, ...o }); },
    dato(k, v, tam = 9.5, n = 4) { if (!v) return; const y0 = t.y; d.setFontSize(tam); t.texto(k, 7.5, 0, { fijo: 1 }); t.y = y0; t.texto(v, tam, 1, { x: 15, n }); },
    linea(g = .4) { t.y += .8; d.setLineWidth(g); d.line(X, t.y, X + A, t.y); t.y += 1.4; },
    franja(s, tam = 13) { const h = tam * .3528 + 3; d.setFillColor(0); d.rect(X, t.y, A, h, 'F'); d.setTextColor(255); d.setFontSize(tam); d.setFont('helvetica', 'bold'); d.text(s, W / 2, t.y + h / 2 + tam * .3528 * .35, { align: 'center' }); d.setTextColor(0); t.y += h + 1.6; },
    casilla(x, y, si) { d.setLineWidth(.4); d.rect(X + x, y + .2, 3.8, 3.8); if (si) { d.setLineWidth(.8); d.line(X + x + .8, y + 1, X + x + 3, y + 3.2); d.line(X + x + 3, y + 1, X + x + .8, y + 3.2); } },
    // barras alineadas a puntos enteros del cabezal: bordes nítidos
    codigo(s, alto = 17) { const { b, ancho } = barras(s), m = Math.max(2, Math.floor(A * .94 / ancho / PUNTO)) * PUNTO, x = Math.round((W - ancho * m) / 2 / PUNTO) * PUNTO; d.setFillColor(0); b.forEach(([p, n]) => d.rect(x + p * m, t.y, n * m, alto, 'F')); t.y += alto + .8; t.texto(s, 15, 1, { al: 'c' }); },
    cabecera(dir) { if (logo) d.addImage(logo, 'PNG', X, t.y, 25, 15); const y0 = t.y; t.y += 1.5; t.texto('TRANSCARGO S.A', 14, 1, { x: 27 }); t.texto(CONFIG.giro, 7.5, 0, { x: 27, m: 0 }); t.texto(dir, 7.5, 0, { x: 27, n: 2, m: 0 }); t.y = Math.max(t.y, y0 + 15) + 1.5; } };
  return t;
}
/** Mide cada hoja y crea una página de su alto exacto, para no gastar papel. */
async function imprimir(nombre, hojas) {
  await cargar('jspdf'); const { jsPDF } = window.jspdf, logo = await leerLogo();
  const altos = hojas.map(h => { const t = rollo(new jsPDF({ unit: 'mm', format: [W, 5000] }), logo); h(t); return Math.max(W + 1, Math.ceil(t.y + 5)); });
  const d = new jsPDF({ unit: 'mm', format: [W, altos[0]] }); hojas.forEach((h, i) => { if (i) d.addPage([W, altos[i]]); h(rollo(d, logo), d); });
  await imprimirPDF(nombre, d);
}

/** Las tres formas de pago con la elegida marcada. */
const casillero = (t, c) => { t.linea(); const y = t.y; Object.entries({ pagada: 'CANCELADA', al_cobro: 'POR COBRAR', credito: 'CRÉDITO' }).forEach(([k, n], i) => { const x = [0, 26, 53][i]; t.casilla(x, y, k === c); t.y = y; t.texto(n, 8, k === c, { x: x + 5 }); }); t.y = y + 5.6; };

/** Una hoja para la firma, que vuelve a la matriz, y una por cada bulto. */
export async function guiaTermica(g, cat) {
  const cobra = g.condicion === 'al_cobro' && g.total > g.pagado, prov = cat.provincias.find(p => p.codigo === g.provincia_destino)?.nombre || '', rep = prov.toLowerCase().startsWith(g.ciudad_destino.toLowerCase().split(' ').slice(0, 2).join(' '));
  const hoja = pieza => t => {
    t.cabecera([cat.empresa?.ruc && 'RUC ' + cat.empresa.ruc, 'WhatsApp ' + CONFIG.whatsapp[0][0]].filter(Boolean).join('\n'));
    t.franja(pieza ? `PIEZA ${pieza} DE ${g.bultos}` : 'PARA FIRMA', pieza ? 15 : 13); t.codigo(g.numero);
    t.linea(); t.texto('Destino', 7.5, 0, { m: 0 }); t.grande(g.ciudad_destino.toUpperCase(), 25, 15, { m: .3 }); if (prov && !rep) t.texto(prov.toUpperCase(), 11, 1);
    t.linea(); t.texto('Destinatario', 7.5, 0, { m: .2 }); t.texto(g.destinatario_nombre, 13, 1, { n: 3 }); t.texto(g.direccion_destino, 10, 1, { n: 4 }); if (g.referencia_destino) t.texto('Ref. ' + g.referencia_destino, 9, 0, { n: 3 });
    t.dato('Teléfono', g.destinatario_telefono, 12); t.dato('C.I. / RUC', g.destinatario?.identificacion, 10.5);
    casillero(t, g.condicion);
    if (cobra) { t.y += .6; t.franja('VALOR A COBRAR', 11); t.y -= .8; t.grande(dinero(g.total - g.pagado), 34, 20, { al: 'c' }); } else t.franja(g.condicion === 'credito' ? 'A CRÉDITO: NO COBRAR' : 'CANCELADA: NO COBRAR', 12);
    t.dato('Factura', g.factura?.numero || 'Sin factura');
    t.linea(); t.dato('Contenido', g.descripcion, 9.5, 4); t.dato('Bultos', `${g.bultos}${g.peso_kg ? `   ·   Peso ${g.peso_kg} kg` : ''}`, 11); if (g.valor_declarado) t.dato('Declarado', dinero(g.valor_declarado)); if (g.fragil) t.franja('FRÁGIL', 18);
    t.linea(); t.dato('Remitente', g.remitente.razon_social, 9.5, 2); t.dato('Origen', g.oficina.ciudad); t.dato('Teléfono', g.remitente.telefono); t.dato('Emisión', hora(g.creado_en), 9);
    if (!pieza) { t.linea(); t.texto('Recibí conforme', 9.5, 1, { m: 2.5 }); t.texto('Fecha: ____ /____ /______   Hora: ____ :____', 9, 0, { m: 4 }); t.texto('Nombre: _________________________________', 9, 0, { m: 4 }); t.texto('Cédula: __________________________________', 9, 0, { m: 17 }); t.linea(.3); t.texto('Firma', 8.5, 0, { al: 'c' }); t.texto('Esta hoja regresa a la oficina matriz.', 8.5, 1, { al: 'c' }); }
    else t.texto('Rastrea tu envío con el número de guía.', 8, 0, { al: 'c' });
  };
  await imprimir(`Guia ${g.numero} 80mm.pdf`, [hoja(0), ...Array.from({ length: g.bultos }, (_, i) => hoja(i + 1))]);
}

export async function manifiestoTermico(v) {
  const tot = k => v.guias.reduce((a, g) => a + (+g[k] || 0), 0);
  await imprimir(`Manifiesto ${nViaje(v.numero)} v${v.version} 80mm.pdf`, [(t, d) => {
    t.cabecera('Manifiesto de carga'); t.franja(`MANIFIESTO ${nViaje(v.numero)}`, 14); if (v.version > 1) t.texto(`Versión ${v.version}: reemplaza a los anteriores`, 10, 1, { al: 'c' });
    t.dato('Placa', v.placa, 17); t.dato('Salida', hora(v.salida_en), 12); t.dato('Destino', v.destino, 12); t.dato('Chofer', v.chofer, 10); t.dato('Courier', v.courier || 'Sin courier', 10); t.dato('Ayudante', v.ayudante, 10);
    v.guias.forEach((g, i) => { t.linea(.2); const y = t.y; if (d) { d.setLineWidth(.4); d.rect(X, y + .5, 5, 5); } t.texto(`${g.bultos} b.`, 12, 1, { al: 'd', fijo: 1 }); t.texto(`${i + 1}.  ${g.numero}`, 12, 1, { x: 7 }); t.texto(`${g.destinatario}, ${g.ciudad}`, 9, 0, { x: 7, n: 2, m: .2 }); t.texto(`${g.descripcion}${g.fragil ? ' · FRÁGIL' : ''}`, 8.5, 0, { x: 7, n: 2, m: .2 }); if (g.por_cobrar > 0) t.texto('Cobrar ' + dinero(g.por_cobrar), 10.5, 1, { x: 7 }); });
    t.linea(.6); t.texto(`${v.guias.length} ${v.guias.length === 1 ? 'guía' : 'guías'} · ${tot('bultos')} bultos${tot('peso_kg') ? ` · ${tot('peso_kg').toFixed(1)} kg` : ''}`, 13, 1); if (tot('por_cobrar')) t.texto('Por cobrar ' + dinero(tot('por_cobrar')), 13, 1); t.texto('Marca cada guía al verificarla contra el producto.', 8.5);
    for (const [k, n] of [['Entrega bodega', v.despacho], ['Recibe chofer', v.chofer], ['Recibe courier', v.courier]]) { t.y += 14; t.linea(.3); t.texto(`${k}: ${n || '____________________'}`, 9, 0, { al: 'c' }); }
    t.texto('Impreso ' + hora(new Date()), 8, 0, { al: 'c' });
  }]);
}
