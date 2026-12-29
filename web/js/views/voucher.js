// Voucher de transferencia: foto con la cámara o imagen de la galería, y su número.
import { html, aviso, comprimir, dialogo } from '../ui.js';
const boton = (t, cam) => html`<label class="b s" style="position:relative;overflow:hidden">${t}<input type="file" accept="image/*" ${cam ? 'capture' : ''} style="position:absolute;inset:0;opacity:0" aria-label="${t}"></label>`;
export const campoVoucher = nombre => html`<label class="a">Número del voucher<input name="${nombre}" autocomplete="off" autocapitalize="characters" placeholder="Número de comprobante o documento"></label>
  <div class="a"><b>Imagen del voucher</b><img class="vimg" alt="Voucher elegido" hidden><div class="bs" style="margin-top:8px">${boton('Tomar foto', true)}${boton('Elegir imagen')}</div></div>`;
export function activarVoucher(el) {
  const v = { foto: null }, im = el.querySelector('.vimg');
  im.parentElement.querySelectorAll('[type=file]').forEach(i => i.onchange = async () => { const a = i.files[0]; i.value = ''; if (!a) return; try { v.foto = await comprimir(a, 1600); im.src = URL.createObjectURL(v.foto); im.hidden = false; } catch (e) { aviso(e.message, true); } });
  return v;
}
export const numeroVoucher = s => (s || '').replace(/[^0-9A-Za-z]/g, '').length >= 3;
export async function verVoucher(api, x) {
  const u = await api.fotoVoucher(x.voucher_ruta); if (!u) throw new Error('No se pudo abrir el voucher');
  dialogo(html`<h2>Voucher ${x.referencia}</h2><a target="_blank" rel="noopener" href="${u}"><img class="vimg" src="${u}" alt="Voucher ${x.referencia}"></a><div class="bs" style="margin-top:14px"><button class="b" data-cerrar>Cerrar</button></div>`);
}
