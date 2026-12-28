# Transcargo S.A.: plataforma de encomiendas

Portal de rastreo, recolección, oficina, bodega, courier y gerencia en una sola app web instalable (PWA). Sin paso de compilación: HTML, CSS y módulos JS en `web/`.

## Probar en tu computadora
```
npx serve web
```
La app usa el proyecto Supabase de `web/js/config.js`. Con `SUPABASE_URL` vacío abre en modo demostración, con datos inventados guardados en el navegador.

## Poner en marcha
1. En Supabase, Authentication > Sign In / Providers: desactiva "Allow new users to sign up".
2. En Authentication > Users crea tu usuario y asígnale el rol, una sola vez, en el editor SQL:
   ```sql
   insert into perfiles(id, nombre, rol) select id, 'Tu nombre', 'admin' from auth.users where email = 'tu@correo.com';
   ```
3. Entra a la app y en **Ajustes** carga oficinas, usuarios y datos tributarios.
4. Conecta este repositorio en Netlify o Vercel y publica la carpeta `web/`. Cámara, GPS y uso sin señal exigen HTTPS.
5. En cada despliegue sube `VERSION` en `web/sw.js`; si no, los teléfonos siguen con la versión anterior.

## App Android
GitHub genera el APK en cada cambio: pestaña **Actions** > última ejecución > **Transcargo-APK**. Es una versión de pruebas; para Play Store hace falta firmarla.

## Pruebas
```
npm test                      # clave de acceso, cédula, IVA, XML y códigos de barras
# flujo completo y permisos, en una base Postgres local y vacía:
createdb prueba
for f in tests/simular_supabase.sql supabase/migrations/*.sql supabase/seed.sql tests/flujo.sql; do psql -d prueba -v ON_ERROR_STOP=1 -f $f; done
```

## Estructura
| Ruta | Contenido |
|---|---|
| `supabase/migrations/` | Tablas, funciones de negocio, permisos |
| `supabase/functions/usuarios/` | Alta de personal por el administrador |
| `supabase/functions/constancia/` | Nombre y fotos de la entrega para el cliente, previa confirmación de identidad |
| `web/js/sri.js` | Clave de acceso, validaciones, IVA y XML |
| `web/js/offline.js` | Cola de sincronización |
| `web/js/scanner.js`, `barcode.js` | Lectura y generación de Code 128 |
| `web/js/data/` | `demo.js` y `supabase.js`: misma interfaz |
| `web/js/views/` | Pantallas por módulo |

## Pendiente antes de facturar en vivo
- Servicio que firma el XML (XAdES-BES), lo envía al SRI y guarda la autorización. Las facturas esperan en estado `pendiente`; el índice `facturas_por_enviar` ya existe.
- Validar el XML con el XSD vigente y probar en el ambiente de pruebas del SRI.
- Nota de crédito y guía de remisión electrónica.
- Límite de consultas por IP en el rastreo público.
