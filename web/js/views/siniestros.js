// Siniestros: bodega reporta la mercadería dañada; oficinas y gerencia verifican.
import { html, crudo, montar, aviso, alEnviar, opciones, dinero, fechaHora, uuid, comprimir, fotosEntrega } from '../ui.js';
import { ejecutar, cola, red } from '../offline.js';
import { leerFoto } from '../scanner.js';
export const AFECTACION = ['Rota', 'Golpeada o abollada', 'Mojada', 'Derramada', 'Empaque abierto o roto', 'Contenido incompleto', 'Otro'];
const EST = { reportado: ['Por verificar', 'novedad'], confirmado: ['Daño confirmado', 'anulada'], descartado: ['No procede', 'generada'] };
export const marcaS = e => html`<span class="estado e-${EST[e][1]}">${EST[e][0]}</span>`;
const nS = n => 'S-' + String(n).padStart(5, '0'), bul = s => `${s.bultos_afectados} de ${s.bultos} ${s.bultos === 1 ? 'bulto' : 'bultos'}`;
export const filasSiniestros = l => html`<ul class="lista">${l.map(s => html`<li><a class="it" href="#siniestros-${s.numero}"><span><b class="num">${s.guia}</b><span class="nota">${s.tipo} · ${bul(s)}<br>Bodega ${s.bodega} · ${fechaHora(s.en)}</span></span>${marcaS(s.estado)}</a></li>`)}</ul>`;

export async function siniestros(el, api, arg, yo) {
  if (arg?.startsWith('nuevo') && yo.rol === 'bodega') return nuevo(el, api, arg.slice(6));
  const l = await api.siniestros().catch(e => { if (yo.rol === 'bodega' && !red.ok) return []; throw e; });      // bodega puede reportar sin señal
  if (arg) { const s = l.find(s => String(s.numero) === arg); if (s) return ver(el, api, s, yo); location.replace('#siniestros'); return; }
  const pend = l.filter(s => s.estado === 'reportado'), otros = l.filter(s => s.estado !== 'reportado'), espera = (await cola()).filter(o => o.tipo === 'reportarSiniestro' && !o.error);
  montar(el, html`<main style="max-width:760px"><div class="eleg"><h1>Siniestros</h1>${yo.rol === 'bodega' && html`<a class="b r" href="#siniestros-nuevo">Reportar daño</a>`}</div>
    ${espera.length > 0 && html`<p><b>${espera.length} por enviar</b> cuando vuelva la señal.</p>`}
    <h2 style="margin-top:18px">Por verificar: ${pend.length}</h2>${pend.length ? filasSiniestros(pend) : html`<p>${yo.rol === 'bodega' ? 'No tienes reportes pendientes.' : 'No hay mercadería dañada por revisar.'}</p>`}
    ${otros.length > 0 && html`<h2 style="margin-top:26px">Verificados</h2>${filasSiniestros(otros)}`}</main>`);
}
function nuevo(el, api, codigo = '') {
  const id = uuid(), fotos = {}; let turno = 0;
  montar(el, html`<main style="max-width:640px"><a href="#siniestros">Todos los siniestros</a><h1 style="margin-top:10px">Reportar mercadería dañada</h1>
    <form class="f" style="margin-top:14px"><div class="a"><div class="fotos">${[['guia', 'Foto de la guía'], ['dano1', 'Foto del daño'], ['dano2', 'Otra foto del daño']].map(([k, t]) => html`<label class="foto"><input type="file" accept="image/*" capture="environment" data-f="${k}" aria-label="${t}"><span>${t}${k !== 'guia' && html`<br><small>(opcional)</small>`}</span></label>`)}</div></div>
      <label class="a">Número de guía<input name="codigo" value="${codigo}" required autocomplete="off" autocapitalize="characters" placeholder="Se llena con la foto, o escríbelo"></label><p class="a nota" id="g" aria-live="polite" style="margin:0"></p>
      <label>Tipo de afectación<select name="tipo" required>${opciones({ '': 'Elige…', ...Object.fromEntries(AFECTACION.map(x => [x, x])) })}</select></label><label>Bultos afectados<input name="bultos" type="number" inputmode="numeric" min="1" value="1" required></label>
      <label class="a">Detalle<textarea name="detalle" rows="3" placeholder="Por ejemplo: caja aplastada en una esquina, se ve el producto roto"></textarea></label>
      <button class="b g r a" type="submit">Enviar reporte</button></form></main>`);
  const f = el.querySelector('form'), c = f.codigo, info = el.querySelector('#g');
  const revisar = async () => { const n = ++turno, v = c.value.trim(); info.className = 'a nota'; info.textContent = ''; if (!v || !red.ok) return; const g = await api.rastrear(v).catch(() => undefined); if (n !== turno || g === undefined) return;
    if (!g?.destino) { info.className = 'a error'; info.textContent = 'No existe una guía con ese número.'; return; } c.value = g.numero; f.bultos.max = g.bultos; info.textContent = `${g.numero} · ${g.bultos} ${g.bultos === 1 ? 'bulto' : 'bultos'} · de ${g.origen} a ${g.destino}`; };
  c.addEventListener('change', revisar); c.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); revisar(); } });    // el lector USB termina con Enter
  f.querySelectorAll('[type=file]').forEach(i => i.onchange = async () => {
    const a = i.files[0], z = i.closest('.foto'), k = i.dataset.f; if (!a) return;
    try { fotos[k] = await comprimir(a); z.style.backgroundImage = `url(${URL.createObjectURL(fotos[k])})`; z.classList.add('ok'); z.querySelector('span').textContent = k === 'guia' ? 'Guía lista' : 'Daño listo'; } catch (x) { aviso(x.message, true); return; }
    if (k === 'guia' && !c.value.trim()) try { c.value = await leerFoto(a); await revisar(); } catch { info.textContent = 'No se leyó el código en la foto: escribe el número.'; c.focus(); }
  });
  if (codigo) revisar();
  alEnviar(f, async x => {
    if (!fotos.guia) throw new Error('Toma la foto de la guía'); if (x.tipo === 'Otro' && x.detalle.length < 3) throw new Error('Describe la afectación en el detalle');
    const r = await ejecutar('reportarSiniestro', { id, codigo: x.codigo, tipo: x.tipo, bultos_afectados: +x.bultos, detalle: x.detalle, ocurrio: new Date().toISOString(), fotos }, `Siniestro ${x.codigo}`);
    aviso(r.pendiente ? 'Reporte guardado en el teléfono' : `Siniestro ${nS(r.numero)} enviado a la oficina y a gerencia`); location.hash = 'siniestros';
  });
}
async function ver(el, api, s, yo) {
  const fotos = await api.fotosSiniestro(s).catch(() => []), D = (k, v) => v && html`<div><dt>${k}</dt><dd>${v}</dd></div>`, puede = yo.rol === 'admin' || (yo.rol === 'oficina' && s.estado === 'reportado'), abre = yo.rol === 'admin' || (yo.rol === 'oficina' && yo.oficina?.nombre === s.origen);
  const form = html`<form class="f"><label class="a">Resultado<select name="estado" required>${opciones({ '': 'Elige…', confirmado: 'Daño confirmado', descartado: 'No procede' }, s.estado)}</select></label><label class="a">Qué se decidió<textarea name="nota" rows="3" required minlength="5" placeholder="Por ejemplo: se avisó al remitente y se repone el producto">${s.resolucion}</textarea></label><button class="b a" type="submit">Guardar resultado</button></form>`;
  montar(el, html`<main style="max-width:760px"><a href="#siniestros">Todos los siniestros</a><div class="eleg" style="margin-top:10px"><h1>${s.tipo}</h1>${marcaS(s.estado)}</div><p class="nota">${nS(s.numero)} · guía ${abre ? html`<a href="#guia-${s.guia}">${s.guia}</a>` : s.guia}</p>
    ${fotosEntrega(fotos)}<p style="margin:14px 0">${s.detalle || 'Sin detalle escrito.'}</p>
    <dl class="datos">${D('Bultos afectados', bul(s))}${D('Reportó', `${s.reporto}, bodega ${s.bodega}`)}${D('Fecha', fechaHora(s.en))}${D('Contenido', s.contenido + (s.fragil ? ' (frágil)' : ''))}${D('Oficina de origen', s.origen)}${D('Remitente', s.remitente && `${s.remitente}${s.remitente_telefono ? ` · ${s.remitente_telefono}` : ''}`)}${D('Destinatario', `${s.destinatario}, ${s.ciudad}`)}${D('Valor declarado', yo.rol !== 'bodega' && (+s.valor_declarado > 0 ? dinero(s.valor_declarado) : 'No declarado'))}</dl>
    ${s.estado !== 'reportado' && html`<section class="panel"><h2>${EST[s.estado][0]}</h2><p>${s.resolucion}</p><p class="nota" style="margin:0">${s.verifico} · ${fechaHora(s.verificado_en)}</p></section>`}
    ${puede ? s.estado === 'reportado' ? html`<section class="panel"><h2>Verificar</h2>${form}</section>` : html`<details><summary>Cambiar el resultado</summary><div style="margin-top:12px">${form}</div></details>` : s.estado === 'reportado' && html`<p>La oficina o gerencia debe verificarlo.</p>`}</main>`);
  const f = el.querySelector('form'); if (f) alEnviar(f, async x => { await api.verificarSiniestro({ id: s.id, estado: x.estado, resolucion: x.nota }); aviso('Resultado guardado'); dispatchEvent(new Event('siniestros')); const n = (await api.siniestros()).find(y => y.id === s.id); await ver(el, api, n, yo); });
}
