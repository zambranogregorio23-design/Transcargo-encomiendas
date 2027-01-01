// Entrar con cédula o correo, ver lo que se escribe y poner una contraseña nueva.
import { html, crudo, aviso, alEnviar, dialogo, opciones } from '../ui.js';
import { errorIdentificacion } from '../sri.js';
import { CONFIG } from '../config.js';
export const campoClave = (nombre, texto, x = '') => html`<label class="a">${texto}<span class="ver"><input name="${nombre}" type="password" ${crudo(x)}><button type="button" data-ver aria-pressed="false">Ver</button></span></label>`;
document.addEventListener('click', e => { const b = e.target.closest?.('[data-ver]'); if (!b) return; e.preventDefault(); const i = b.previousElementSibling, v = i.type === 'password'; i.type = v ? 'text' : 'password'; b.textContent = v ? 'Ocultar' : 'Ver'; b.setAttribute('aria-pressed', v); });
/** Cédula de 10 dígitos o correo. */
export const usuarioValido = u => /^\d{10}$/.test(u) || /^\S+@\S+\.\S+$/.test(u);
export function olvide(usuario) {
  const t = u => `https://wa.me/${CONFIG.whatsapp[0][1]}?text=${encodeURIComponent(`Hola, olvidé mi contraseña de la app Transcargo.${u ? ` Mi usuario es ${u}.` : ''} ¿Me ayudan con una nueva?`)}`;
  dialogo(html`<div class="f"><h2 class="a">Recuperar contraseña</h2><p class="a" style="margin:0">Pide a gerencia que te ponga una contraseña nueva. Después de entrar puedes cambiarla por una que solo tú conozcas.</p><div class="bs a"><a class="b" target="_blank" rel="noopener" href="${t(usuario)}">Pedirla por WhatsApp</a><button type="button" class="b s" data-cerrar>Cerrar</button></div></div>`);
}
export function revisarUsuario(u) { if (!usuarioValido(u)) throw new Error('Escribe una cédula de 10 dígitos o un correo'); if (/^\d+$/.test(u) && errorIdentificacion('05', u)) throw new Error('La cédula no es válida'); }
/** Gerencia edita a cualquier usuario. `roles` nulo: es de un cliente o es uno mismo, y el rol no cambia. */
export function editarUsuario(api, u, { roles, oficinas, alGuardar }) {
  const ofs = Object.fromEntries(oficinas.map(o => [o.id, o.nombre])), cliente = !u.rol, d = dialogo(html`<form class="f" autocomplete="off"><h2 class="a">Editar usuario</h2><label class="a">Nombre<input name="nombre" required minlength="3" value="${u.nombre}"></label><label class="a">Número de cédula o correo con que entra<input name="usuario" required autocapitalize="none" spellcheck="false" value="${u.usuario}"></label>
    ${roles ? html`<label>Rol<select name="rol">${opciones(roles, u.rol)}</select></label>` : !cliente && html`<p class="a nota" style="margin:0">Tu propio rol no se puede cambiar.</p>`}<label id="eo">Oficina<select name="oficina_id">${opciones({ '': 'Elige…', ...ofs }, u.oficina_id || '')}</select></label>${campoClave('clave', html`Contraseña nueva <small>(solo si quieres cambiarla)</small>`, 'minlength="8" autocomplete="new-password"')}
    <div class="bs a"><button class="b" type="submit">Guardar cambios</button><button type="button" class="b s" data-cerrar>Cancelar</button></div></form>`), f = d.querySelector('form'), ver = () => { f.querySelector('#eo').hidden = !(cliente || (f.rol?.value || u.rol) === 'oficina'); };
  if (f.rol) f.rol.onchange = ver; ver();
  alEnviar(f, async x => {
    const rol = x.rol || u.rol; if ((cliente || rol === 'oficina') && !x.oficina_id) throw new Error('Elige la oficina'); if (x.usuario !== u.usuario) revisarUsuario(x.usuario);
    await api.editarUsuario({ id: u.id, nombre: x.nombre, rol, oficina_id: cliente || rol === 'oficina' ? x.oficina_id : rol === 'admin' ? u.oficina_id : null });
    if (x.usuario !== u.usuario) await api.cambiarAcceso(u.id, x.usuario); if (x.clave) await api.ponerClave(u.id, x.clave);
    d.close(); aviso('Usuario actualizado'); await alGuardar();
  });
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
