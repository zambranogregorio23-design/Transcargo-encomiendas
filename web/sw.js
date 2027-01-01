// Guarda la app completa para abrirla sin señal. scripts/version.mjs sella VERSION en cada despliegue.
const VERSION = 'v12';
const ARCHIVOS = ['./', 'css/app.css', 'marca.svg', 'logo-termica.png', 'camion.svg', 'fonts/saira-latin-wdth-normal.woff2', 'fonts/saira-latin-wdth-italic.woff2', 'icon-192.png', 'manifest.webmanifest', ...['app', 'config', 'ui', 'sri', 'barcode', 'scanner', 'offline', 'actualizar', 'pdf', 'termica', 'data/demo', 'data/supabase', 'views/rastreo', 'views/oficina', 'views/recoleccion', 'views/asignacion', 'views/nomina', 'views/bodega', 'views/siniestros', 'views/voucher', 'views/conteo', 'views/cierres', 'views/creditos', 'views/camiones', 'views/rutas', 'mapa', 'ruteo', 'views/acceso', 'views/portal', 'views/licencia', 'views/courier', 'views/gestion'].map(f => `js/${f}.js`), ...['zxing', 'supabase', 'jspdf', 'autotable', 'xlsx', 'leaflet'].map(f => `vendor/${f}.js`), 'vendor/leaflet.css'];
addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS.map(u => new Request(u, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== VERSION).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // Supabase nunca pasa por caché
  e.respondWith(caches.open(VERSION).then(async c => (await c.match(e.request, { ignoreSearch: true })) || fetch(e.request)));
});
