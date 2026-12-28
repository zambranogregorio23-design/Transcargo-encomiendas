import test from 'node:test'; import assert from 'node:assert/strict';
import { modulo11, claveAcceso, cedulaValida, errorIdentificacion, totales, xmlFactura } from '../web/js/sri.js';
import { code128 } from '../web/js/barcode.js';
test('módulo 11', () => { assert.equal(modulo11('41261533'), 6); });
test('clave de 49 dígitos con verificador correcto', () => {
  const c = claveAcceso({ fecha: '2026-12-28', ruc: '1790000001001', ambiente: 1, serie: '001001', secuencial: '000000001', codigo: '12345678' });
  assert.match(c, /^\d{49}$/); assert.equal(c.slice(0, 48), '281220260117900000010011001001000000001123456781'); assert.equal(+c[48], modulo11(c.slice(0, 48)));
  assert.throws(() => claveAcceso({ fecha: '2026-12-28', ruc: '179', ambiente: 1, serie: '001001', secuencial: '1', codigo: '1' }));
});
test('identificaciones', () => { assert.ok(cedulaValida('1710034065')); assert.ok(!cedulaValida('1710034066')); assert.equal(errorIdentificacion('04', '1790000001001'), ''); assert.ok(errorIdentificacion('04', '1790000001')); });
const S = [{ codigo: 'CARGA', nombre: 'Carga', iva_codigo: '0', iva_tarifa: 0 }, { codigo: 'EMBALAJE', nombre: 'Embalaje', iva_codigo: '4', iva_tarifa: 15 }];
test('totales iguales a los de la base', () => { const t = totales([{ servicio: 'CARGA', cantidad: 1, precio: 10 }, { servicio: 'EMBALAJE', cantidad: 1, precio: 2.33 }], S); assert.equal(t.total, 12.68); assert.equal(t.iva, .35); });
test('XML escapa y separa impuestos', () => {
  const t = totales([{ servicio: 'CARGA', cantidad: 1, precio: 10 }, { servicio: 'EMBALAJE', cantidad: 1, precio: 2 }], S);
  const x = xmlFactura({ factura: { fecha_emision: '2026-12-28', ambiente: 1, clave_acceso: '1', comprador_razon_social: 'A & B <x>', detalles: t.detalles, total_sin_impuestos: t.sin, total_descuento: 0, importe_total: t.total, forma_pago_sri: '01' }, empresa: { ruc: '1' }, oficina: {}, guia: { numero: 'UIO000001123' } });
  assert.ok(x.includes('A &amp; B &lt;x&gt;')); assert.equal(x.match(/<totalImpuesto>/g).length, 2); assert.ok(x.includes('<fechaEmision>28/12/2026<'));
});
test('Code 128 tiene ancho múltiplo de 11 + 13', () => { for (const s of ['UIO000118402', '2'.repeat(49), 'ABC', '123']) { const w = [...code128(s)].reduce((a, c) => a + +c, 0); assert.equal((w - 13) % 11, 0, s); } });
