// Entrar con cédula o correo, ver lo que se escribe y poner una contraseña nueva.
import { html, crudo, aviso, alEnviar, dialogo } from '../ui.js';
import { CONFIG } from '../config.js';
export const campoClave = (nombre, texto, x = '') => html`<label class="a">${texto}<span class="ver"><input name="${nombre}" type="password" ${crudo(x)}><button type="button" data-ver aria-pressed="false">Ver</button></span></label>`;
document.addEventListener('click', e => { const b = e.target.closest?.('[data-ver]'); if (!b) return; e.preventDefault(); const i = b.previousElementSibling, v = i.type === 'password'; i.type = v ? 'text' : 'password'; b.textContent = v ? 'Ocultar' : 'Ver'; b.setAttribute('aria-pressed', v); });
/** Cédula de 10 dígitos o correo. */
export const usuarioValido = u => /^\d{10}$/.test(u) || /^\S+@\S+\.\S+$/.test(u);
export function olvide(usuario) {
  const t = u => `https://wa.me/${CONFIG.whatsapp[0][1]}?text=${encodeURIComponent(`Hola, olvidé mi contraseña de la app Transcargo.${u ? ` Mi usuario es ${u}.` : ''} ¿Me ayudan con una nueva?`)}`;
  dialogo(html`<div class="f"><h2 class="a">Recuperar contraseña</h2><p class="a" style="margin:0">Pide a gerencia que te ponga una contraseña nueva. Después de entrar puedes cambiarla por una que solo tú conozcas.</p><div class="bs a"><a class="b" target="_blank" rel="noopener" href="${t(usuario)}">Pedirla por WhatsApp</a><button type="button" class="b s" data-cerrar>Cerrar</button></div></div>`);
}
/** Gerencia pone una contraseña nueva a otra persona. */
export function ponerClave(api, u) {
  const d = dialogo(html`<form class="f" autocomplete="off"><h2 class="a">Contraseña nueva</h2><p class="a" style="margin:0"><b>${u.nombre}</b><br>Entra con ${u.usuario}</p>${campoClave('clave', 'Contraseña nueva', 'minlength="8" required autocomplete="new-password"')}<p class="a nota" style="margin:0">Mínimo 8 caracteres. Entrégasela en persona o por teléfono; la anterior deja de funcionar.</p><div class="bs a"><button class="b" type="submit">Guardar contraseña</button><button type="button" class="b s" data-cerrar>Cancelar</button></div></form>`);
  alEnviar(d.querySelector('form'), async x => { await api.ponerClave(u.id, x.clave); d.close(); aviso('Contraseña cambiada'); });
}
export function miClave(api) {
  const d = dialogo(html`<form class="f"><h2 class="a">Cambiar mi contraseña</h2>${campoClave('clave', 'Contraseña nueva', 'minlength="8" required autocomplete="new-password"')}<div class="bs a"><button class="b" type="submit">Guardar</button><button type="button" class="b s" data-cerrar>Cancelar</button></div></form>`);
  alEnviar(d.querySelector('form'), async x => { await api.cambiarMiClave(x.clave); d.close(); aviso('Contraseña cambiada'); });
}
