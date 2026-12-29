// La app se actualiza sola cuando hay internet, sin interrumpir un formulario ni tocar los registros por enviar (viven en IndexedDB).
import { CONFIG, DEMO } from './config.js';
const nativa = window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins.CapacitorUpdater;
let aplicar = null, sucio = false, buscando = false;
const ocupada = () => sucio || !!document.querySelector('dialog[open], .visor:not([hidden])');
const intentar = async () => { if (!aplicar) return; if (ocupada()) return ofrecer(); const f = aplicar; aplicar = null; await f(); };
function ofrecer() {
  if (document.getElementById('act')) return; const d = document.createElement('div'); d.id = 'act'; d.className = 'cinta'; d.setAttribute('role', 'status');
  d.innerHTML = '<div><span>Hay una versión nueva. Se instalará al terminar lo que estás haciendo.</span><button type="button">Actualizar ahora</button></div>';
  d.querySelector('button').onclick = () => { const f = aplicar; aplicar = null; f?.(); }; document.body.prepend(d);
}
const lista = f => { aplicar = f; intentar(); };

async function buscarNativa() {
  if (buscando || aplicar || !navigator.onLine) return; buscando = true;
  try {
    const mia = +(await (await fetch('sw.js')).text()).match(/VERSION = 'v(\d+)'/)[1], r = await fetch(CONFIG.ACTUALIZAR + 'version.json?' + Date.now(), { cache: 'no-store' });
    const n = r.ok && await r.json(); if (!n || !(n.version > mia)) return;
    const v = '1.0.' + n.version, { bundles } = await nativa.list(); let b = bundles.find(b => b.version === v && ['success', 'pending'].includes(b.status));
    if (!b && bundles.some(b => b.version === v && b.status === 'error')) return;             // ya falló en este teléfono: sigue la versión que funciona
    b ??= await nativa.download({ url: CONFIG.ACTUALIZAR + n.archivo, version: v, checksum: n.sha256 });
    for (const x of bundles) if (x.id !== b.id && x.id !== 'builtin') nativa.delete({ id: x.id }).catch(() => {});   // la que está en uso no se deja borrar
    lista(() => nativa.set({ id: b.id }));
  } catch (e) { console.warn('actualización', e?.message); } finally { buscando = false; }
}
export function iniciarActualizacion() {
  if (window.claude) return;
  document.addEventListener('input', e => { if (e.target.closest('#vista, dialog')) sucio = true; });
  document.addEventListener('change', e => { if (e.target.closest('#vista, dialog')) sucio = true; });
  addEventListener('hashchange', () => { sucio = false; setTimeout(intentar, 300); });
  let buscar;
  if (nativa) {
    nativa.notifyAppReady();                                                                  // si una versión nueva no abre, el teléfono vuelve sola a la anterior
    if (DEMO) return; buscar = buscarNativa;
  } else if (!window.Capacitor && 'serviceWorker' in navigator && location.protocol === 'https:') {
    const habia = !!navigator.serviceWorker.controller; let reg;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (habia) lista(() => location.reload()); });
    navigator.serviceWorker.register('sw.js').then(r => { reg = r; }).catch(() => {});
    buscar = () => reg?.update().catch(() => {});
  } else return;
  buscar(); addEventListener('online', buscar); document.addEventListener('visibilitychange', () => document.hidden || buscar()); setInterval(buscar, 15 * 60e3);
}
