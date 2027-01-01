// Mapa compartido. Las calles vienen de OpenStreetMap; si no cargan, los puntos y las rutas se ven igual.
import { html, aviso, alEnviar, cargar, dialogo } from './ui.js';
import { leerPunto } from './views/nomina.js';
const EC = [[-5.1, -81.2], [1.5, -75.2]];
export async function crearMapa(caja) {
  if (!document.querySelector('link[href="vendor/leaflet.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'vendor/leaflet.css'; document.head.append(l); await new Promise(ok => { l.onload = l.onerror = ok; }); }
  await cargar('leaflet'); const L = window.L, m = L.map(caja, { zoomControl: true, attributionControl: true }).fitBounds(EC); m.attributionControl.setPrefix('');
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(m);
  new ResizeObserver(() => caja.isConnected && m.invalidateSize()).observe(caja); return { L, m };
}
/** Marcador con texto: color de fondo, y `hueco` cuando no está elegido. */
export const pin = (L, p, { texto = '', color = '#0d1f15', hueco, titulo }) => L.marker([p.lat, p.lng], { title: titulo, alt: titulo, keyboard: true, icon: L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 15], html: `<span class="pin${hueco ? ' h' : ''}" style="--c:${color}">${texto}</span>` }) });
export const encuadrar = (m, ps) => { if (ps.length) m.fitBounds(ps.map(p => [p.lat, p.lng]), { padding: [34, 34], maxZoom: 15 }); };
/** Busca una dirección en OpenStreetMap. Solo se envían la dirección y la ciudad. Devuelve siempre un punto aproximado. */
export async function buscarDireccion(direccion, ciudad) {
  for (const q of [`${direccion}, ${ciudad}, Ecuador`, `${ciudad}, Ecuador`]) {
    let r; try { r = await fetch('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ format: 'jsonv2', limit: 1, countrycodes: 'ec', q })); } catch { throw new Error('No se pudo buscar. Revisa la conexión o marca el punto en el mapa'); }
    if (!r.ok) throw new Error('El buscador de direcciones no respondió. Intenta más tarde o marca el punto en el mapa');
    const [x] = await r.json(); if (x) return { lat: +x.lat, lng: +x.lon, soloCiudad: q.startsWith(ciudad) }; await new Promise(ok => setTimeout(ok, 1100));
  }
  return null;
}
/** Diálogo para marcar un punto: tocando el mapa, pegando un enlace o buscando la dirección. */
export function elegirPunto({ titulo, detalle, direccion, ciudad, punto, cerca, guardar }) {
  const d = dialogo(html`<form class="f"><h2 class="a">${titulo}</h2><p class="a" style="margin:0">${detalle}</p><div class="a mapa" style="height:min(46vh,340px)"></div><p class="a nota" id="ep" style="margin:0" aria-live="polite"></p><label class="a">O pega las coordenadas o el enlace de Google Maps<input name="punto" autocomplete="off" placeholder="-0.25305, -79.17536"></label><div class="bs a"><button class="b" type="submit">Guardar ubicación</button><button type="button" class="b s" data-b>Buscar la dirección</button><button type="button" class="b s" data-cerrar>Cancelar</button></div></form>`), f = d.querySelector('form'), nota = d.querySelector('#ep'); let p = punto && { lat: punto.lat, lng: punto.lng }, M, marca;
  const ver = (t, lejos) => { nota.textContent = t; if (!M || !p) return; marca?.remove(); marca = pin(M.L, p, { texto: '●', color: '#c8102e', titulo: 'Punto elegido' }).addTo(M.m); if (lejos) M.m.setView([p.lat, p.lng], 16); };
  crearMapa(d.querySelector('.mapa')).then(x => { M = x; M.m.on('click', e => { p = { lat: e.latlng.lat, lng: e.latlng.lng }; f.punto.value = ''; ver('Punto marcado. Guarda para confirmarlo.'); }); if (p) ver(punto.aprox ? 'Ubicación aproximada. Toca el mapa en el lugar exacto para corregirla.' : 'Toca el mapa para moverla.', true); else { if (cerca) M.m.setView([cerca.lat, cerca.lng], 12); nota.textContent = 'Toca el mapa en el lugar de la entrega.'; } }).catch(e => { nota.textContent = e.message; });
  f.punto.oninput = () => { const x = leerPunto(f.punto.value); if (x) { p = x; ver('Punto leído. Guarda para confirmarlo.', true); } };
  d.querySelector('[data-b]').onclick = async e => { const b = e.currentTarget; b.disabled = true; try { const x = await buscarDireccion(direccion, ciudad); if (!x) throw new Error('No se encontró. Marca el punto en el mapa'); p = x; ver(x.soloCiudad ? 'No se encontró la calle: se muestra la ciudad. Toca el lugar exacto.' : 'Resultado aproximado. Revisa y toca el lugar exacto.', true); if (x.soloCiudad) { M?.m.setZoom(13); p = null; marca?.remove(); } } catch (x) { aviso(x.message, true); } finally { b.disabled = false; } };
  alEnviar(f, async x => { if (x.punto && !leerPunto(x.punto)) throw new Error('No se reconoce la ubicación. En Google Maps mantén presionado el lugar y copia las coordenadas'); if (!p) throw new Error('Marca el punto en el mapa'); await guardar(p); d.close(); });
}
