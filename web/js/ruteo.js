// Arma rutas: reparte paradas entre camiones y las ordena. Calcula en el teléfono, sin servicios externos.
// Distancia y tiempo son ESTIMADOS: línea recta corregida por el trazado de las vías, no el recorrido exacto por calle.
const rad = g => g * Math.PI / 180, CURVA = 1.35;
export const distanciaKm = (a, b) => { const s = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2; return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(s))) * CURVA; };
/** Ciudad lenta, carretera más rápida; crece siempre con la distancia. */
export const minutosDe = km => (Math.min(km, 8) / 22 + Math.min(Math.max(km - 8, 0), 22) / 38 + Math.max(km - 30, 0) / 58) * 60;

/**
 * paradas: [{id, lat, lng, peso}] · vehiculos: [{inicio:{lat,lng}, fin:{lat,lng}|null, capacidad:kg|null, maxMin}] · espera: minutos por parada
 * objetivo: 'distancia' (menos kilómetros en total) | 'tiempo' (que todos terminen lo antes posible)
 * Devuelve {rutas:[{paradas:[{id, llegadaMin}], km, min, peso}], sin:[{id, motivo}]}; rutas va en el orden de vehiculos.
 */
export function planificar({ paradas, vehiculos, espera = 10, objetivo = 'distancia', ms = 700 }) {
  const n = paradas.length, P = [...paradas, ...vehiculos.map(v => v.inicio), ...vehiculos.map(v => v.fin || v.inicio)], V = vehiculos.length, D = P.map(a => P.map(b => distanciaKm(a, b))), T = D.map(f => f.map(minutosDe)), peso = paradas.map(p => +p.peso || 0);
  const ini = v => n + v, fin = v => vehiculos[v].fin ? n + V + v : -1, d = (a, b) => b < 0 ? 0 : D[a][b], t = (a, b) => b < 0 ? 0 : T[a][b];
  const medir = (r, v) => { let km = 0, min = 0, kg = 0, a = ini(v); for (const x of r) { km += d(a, x); min += t(a, x) + espera; kg += peso[x]; a = x; } if (r.length) { km += d(a, fin(v)); min += t(a, fin(v)); } return { km, min, kg }; };
  const cabe = (m, v) => m.min <= vehiculos[v].maxMin + 1e-6 && (!vehiculos[v].capacidad || m.kg <= vehiculos[v].capacidad + 1e-6);
  const costo = ms => objetivo === 'tiempo' ? Math.max(0, ...ms.map(m => m.min)) + .02 * ms.reduce((a, m) => a + m.min, 0) : ms.reduce((a, m) => a + m.km, 0);
  // mejor lugar para una parada; nulo si no cabe en ninguno
  const lugar = (S, x) => { let mejor = null; const max = objetivo === 'tiempo' ? S.m.map((_, v) => Math.max(0, ...S.m.filter((_, k) => k !== v).map(m => m.min))) : null, total = Math.max(0, ...S.m.map(m => m.min));
    for (let v = 0; v < V; v++) { const r = S.r[v]; if (vehiculos[v].capacidad && S.m[v].kg + peso[x] > vehiculos[v].capacidad + 1e-6) continue;
      for (let i = 0; i <= r.length; i++) { const a = i ? r[i - 1] : ini(v), b = i < r.length ? r[i] : fin(v), quita = r.length && b >= 0, dk = d(a, x) + d(x, b) - (quita ? d(a, b) : 0), dm = t(a, x) + t(x, b) + espera - (quita ? t(a, b) : 0);
        if (S.m[v].min + dm > vehiculos[v].maxMin + 1e-6) continue; const c = objetivo === 'tiempo' ? Math.max(max[v], S.m[v].min + dm) - total + .02 * dm : dk; if (!mejor || c < mejor.c) mejor = { c, v, i, dk, dm }; } } return mejor; };
  const poner = (S, x, l) => { S.r[l.v].splice(l.i, 0, x); const m = S.m[l.v]; S.m[l.v] = { km: m.km + l.dk, min: m.min + l.dm, kg: m.kg + peso[x] }; };
  const llenar = (S, pend, orden) => { const sin = []; if (orden) for (const x of pend) { const l = lugar(S, x); l ? poner(S, x, l) : sin.push(x); } else { pend = [...pend]; while (pend.length) { let b = null, k = -1; pend.forEach((x, i) => { const l = lugar(S, x); if (l && (!b || l.c < b.c)) { b = l; k = i; } }); if (!b) { sin.push(...pend); break; } poner(S, pend.splice(k, 1)[0], b); } } S.sin = sin; return S; };
  const dos = S => { for (let v = 0; v < V; v++) { let r = S.r[v], m = S.m[v], sigue = true; while (sigue) { sigue = false; for (let i = 0; i < r.length - 1; i++) for (let j = i + 1; j < r.length; j++) { const q = [...r.slice(0, i), ...r.slice(i, j + 1).reverse(), ...r.slice(j + 1)], k = medir(q, v); if ((objetivo === 'tiempo' ? k.min < m.min - 1e-6 : k.km < m.km - 1e-6) && cabe(k, v)) { r = q; m = k; sigue = true; } } } S.r[v] = r; S.m[v] = m; } return S; };
  const copia = S => ({ r: S.r.map(r => [...r]), m: [...S.m], sin: [...S.sin] }), vacia = () => ({ r: vehiculos.map(() => []), m: vehiculos.map(() => ({ km: 0, min: 0, kg: 0 })), sin: [] }), mejor = (a, b) => a.sin.length !== b.sin.length ? a.sin.length < b.sin.length : costo(a.m) < costo(b.m) - 1e-6;
  let semilla = 7; const azar = () => (semilla = semilla * 16807 % 2147483647) / 2147483647, todas = paradas.map((_, i) => i);
  let M = dos(llenar(vacia(), todas, n > 60));
  // quitar un grupo de paradas vecinas y volver a colocarlas; se queda con lo mejor. Mismos datos, mismo resultado mientras haya tiempo
  const hasta = Date.now() + ms, vueltas = n < 2 ? 0 : 4000;
  for (let k = 0; k < vueltas && (k < 30 || Date.now() < hasta); k++) {
    const S = copia(M), q = Math.min(n, 1 + Math.floor(azar() * Math.max(2, Math.min(18, n * .4)))), c = Math.floor(azar() * n), cerca = azar() < .7 ? [...todas].sort((a, b) => D[c][a] - D[c][b]).slice(0, q) : todas.filter(() => azar() < q / n), fuera = new Set(cerca);
    S.r = S.r.map(r => r.filter(x => !fuera.has(x))); S.m = S.r.map(medir); const pend = [...new Set([...cerca, ...S.sin])]; for (let i = pend.length - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [pend[i], pend[j]] = [pend[j], pend[i]]; }
    dos(llenar(S, pend, true)); if (mejor(S, M)) M = S;
  }
  const solo = (x, v) => medir([x], v), motivo = x => vehiculos.every(v => v.capacidad && peso[x] > v.capacidad) ? 'Pesa más que la capacidad de los camiones' : vehiculos.every((v, i) => solo(x, i).min > v.maxMin) ? 'Está muy lejos para las horas de ruta' : 'No cabe: faltan horas o capacidad';
  return { rutas: M.r.map((r, v) => { let a = ini(v), min = 0; const ps = r.map(x => { min += t(a, x); const ll = min; min += espera; a = x; return { id: paradas[x].id, llegadaMin: ll }; }), m = medir(r, v); return { paradas: ps, km: m.km, min: m.min, peso: m.kg }; }), sin: M.sin.map(x => ({ id: paradas[x].id, motivo: motivo(x) })) };
}
/** Recorrido completo por calle en Google Maps; admite hasta 9 paradas intermedias. */
export function enlaceMaps(puntos) {
  const c = p => `${p.lat},${p.lng}`, l = puntos.slice(0, 10), q = new URLSearchParams({ api: 1, destination: c(l.at(-1)), travelmode: 'driving' }); if (l.length > 1) q.set('waypoints', l.slice(0, -1).map(c).join('|')); return 'https://www.google.com/maps/dir/?' + q;
}
