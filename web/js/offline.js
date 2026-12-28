// Cola de sincronización. Cada operación lleva un id propio: reenviarla nunca duplica entregas ni cobros.
import { uuid } from './ui.js';
const mem = new Map(); let bd;
const abrir = () => bd ??= new Promise((ok, no) => { const r = indexedDB.open('encomiendas', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (modo, f) => { const d = await abrir(); return new Promise((ok, no) => { const t = d.transaction('kv', modo), q = f(t.objectStore('kv')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); };
export let persistente = true;
export const kv = {
  async get(k) { try { return await tx('readonly', s => s.get(k)); } catch { return mem.get(k); } },
  async set(k, v) { try { await tx('readwrite', s => s.put(v, k)); } catch { persistente = false; mem.set(k, v); } },
  async del(k) { try { await tx('readwrite', s => s.delete(k)); } catch { mem.delete(k); } },
  async claves(p) { try { return (await tx('readonly', s => s.getAllKeys())).filter(k => k.startsWith(p)); } catch { return [...mem.keys()].filter(k => k.startsWith(p)); } },
};
export const red = { simulada: false, get ok() { return navigator.onLine && !this.simulada; } };
export const esRed = e => e?.red || e instanceof TypeError || /fetch|network|timeout/i.test(e?.message || '');
const oyentes = new Set(); export const alCambiar = f => (oyentes.add(f), () => oyentes.delete(f));
const notificar = async () => { const c = await cola(); oyentes.forEach(f => f(c)); };
let api, usuario = () => '';
export function iniciarCola(a, u) { api = a; usuario = u; addEventListener('online', sincronizar); addEventListener('offline', notificar); document.addEventListener('visibilitychange', () => document.hidden || sincronizar()); setInterval(sincronizar, 45000); sincronizar(); }

export async function cola() {
  const l = await Promise.all((await kv.claves('cola:' + usuario() + ':')).map(k => kv.get(k)));
  return l.filter(Boolean).sort((a, b) => a.en - b.en);
}
const guardar = async op => { await kv.set(`cola:${op.usuario}:${op.id}`, op); };
/** Primero guarda en el dispositivo y luego envía: si la app se cierra a mitad, no se pierde. */
export async function ejecutar(tipo, datos, titulo) {
  const op = { id: uuid(), tipo, datos, titulo, en: Date.now(), usuario: usuario() };
  await guardar(op);
  if (!red.ok) { notificar(); return { pendiente: true }; }
  try { const r = await api[tipo](datos); await kv.del(`cola:${op.usuario}:${op.id}`); notificar(); return r; }
  catch (e) { if (esRed(e)) { notificar(); return { pendiente: true }; } await kv.del(`cola:${op.usuario}:${op.id}`); throw e; }   // rechazo de negocio: el formulario sigue abierto
}
let ocupado = false;
export async function sincronizar() {
  if (ocupado || !api || !usuario()) return; ocupado = true;
  try {
    for (const op of await cola()) {
      if (!red.ok) break;
      if (Date.now() - op.en < 4000 && !op.reintentar) continue;                    // puede estar enviándose ahora mismo
      try { await api[op.tipo](op.datos); await kv.del(`cola:${op.usuario}:${op.id}`); }
      catch (e) { if (esRed(e)) break; op.error = e.message; await guardar(op); }  // se conserva y se muestra: nunca se borra sola
    }
  } finally { ocupado = false; notificar(); }
}
export async function forzarSync() { for (const op of await cola()) { op.reintentar = true; await guardar(op); } return sincronizar(); }
