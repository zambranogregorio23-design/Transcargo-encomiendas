// Conteo de billetes y monedas, y cuadre: lo usan el courier al cerrar y la matriz al recibir.
import { html, dinero, r2 } from '../ui.js';
const VAL = [[2000, 'Billetes de $20'], [1000, 'Billetes de $10'], [500, 'Billetes de $5'], [100, 'Billetes y monedas de $1'], [50, 'Monedas de 50 centavos'], [25, 'Monedas de 25 centavos'], [10, 'Monedas de 10 centavos'], [5, 'Monedas de 5 centavos'], [1, 'Monedas de 1 centavo']], GR = [[10000, 'Billetes de $100'], [5000, 'Billetes de $50']];
const fila = c => ([v, t]) => html`<label class="cta"><span>${t}</span><input type="number" inputmode="numeric" min="0" max="99999" step="1" data-c="${v}" value="${c?.[v] || ''}" placeholder="0"><b data-s="${v}"></b></label>`;
export const campoConteo = c => html`<div class="a conteo">${VAL.map(fila(c))}<details ${c?.[10000] || c?.[5000] ? 'open' : ''}><summary>Billetes de $50 o $100</summary>${GR.map(fila(c))}</details><p class="cta tot"><span>Efectivo contado</span><b data-t></b></p></div>`;
/** Lee el conteo del formulario y actualiza los subtotales. */
export function leerConteo(el) {
  const conteo = {}; let total = 0;
  el.querySelectorAll('[data-c]').forEach(i => { const n = Math.max(0, Math.floor(+i.value || 0)), s = r2(n * i.dataset.c / 100); if (n) conteo[i.dataset.c] = n; total += s; el.querySelector(`[data-s="${i.dataset.c}"]`).textContent = n ? dinero(s) : ''; });
  total = r2(total); el.querySelector('[data-t]').textContent = dinero(total); return { conteo, total };
}
/** contado + transferido + pagos por banco + gastos debe ser igual a lo cobrado. */
export function cuadre({ efectivo, otros, gastos, depositos, contado }) {
  const cobrado = r2(efectivo + otros), suma = r2(contado + depositos + otros + gastos), dif = r2(suma - cobrado), f = (t, v) => html`<div><span>${t}</span><b>${dinero(v)}</b></div>`;
  return html`<div class="cuadre">${f('Efectivo contado', contado)}${f('+ Transferido a la empresa', depositos)}${f('+ Transferencias de clientes y tarjetas', otros)}${f('+ Gastos', gastos)}<div class="s"><span>Suma</span><b>${dinero(suma)}</b></div><div><span>Total cobrado</span><b>${dinero(cobrado)}</b></div><p class="${dif ? 'error' : 'bien'}">${dif ? `${dif < 0 ? 'Faltan' : 'Sobran'} ${dinero(Math.abs(dif))}` : '✓ Cuadra'}</p></div>`;
}
