-- 0001 · Esquema relacional. Dinero en numeric(12,2), fechas en timestamptz.
create extension if not exists pg_trgm with schema extensions;

create type rol_usuario     as enum ('admin','oficina','bodega','courier');
create type estado_guia     as enum ('recolectada','generada','en_bodega','en_ruta','novedad','entregada','anulada');
create type condicion_pago  as enum ('pagada','al_cobro','credito');
create type forma_pago      as enum ('efectivo','transferencia','tarjeta');
create type estado_sri      as enum ('borrador','pendiente','firmada','recibida','autorizada','devuelta','no_autorizada','anulada');
create type estado_recoleccion as enum ('programada','recolectada','fallida','cancelada','con_guia');
create type tipo_foto       as enum ('paquete','receptor','guia_firmada');

-- ───────── Empresa y sucursales ─────────
create table empresa (                       -- una sola fila
  id                      smallint primary key default 1 check (id = 1),
  ruc                     char(13) not null check (ruc ~ '^\d{10}001$'),
  razon_social            text not null,
  nombre_comercial        text not null,
  direccion_matriz        text not null,
  obligado_contabilidad   boolean not null default false,
  contribuyente_especial  text,              -- n.º de resolución, si aplica
  agente_retencion        text,              -- n.º de resolución, si aplica
  regimen_rimpe           text,              -- leyenda RIMPE, si aplica
  ambiente                smallint not null default 1 check (ambiente in (1,2)),  -- 1 pruebas · 2 producción
  emision_activa          boolean not null default false,
  tope_consumidor_final   numeric(12,2) not null default 50,
  firma_ruta              text,              -- ruta del .p12 en el bucket privado "firmas"
  firma_secreto_id        uuid,              -- contraseña en Supabase Vault, nunca en esta tabla
  firma_vence             date
);

create table provincias (codigo char(2) primary key, nombre text not null unique);

create table oficinas (
  id               uuid primary key default gen_random_uuid(),
  codigo           char(3) not null unique check (codigo ~ '^[A-Z]{3}$'),
  nombre           text not null,
  provincia        char(2) not null references provincias,
  ciudad           text not null,
  direccion        text not null,
  telefono         text,
  establecimiento  char(3) not null unique check (establecimiento ~ '^\d{3}$'),
  sec_guia         bigint not null default 0,
  activa           boolean not null default true
);

create table puntos_emision (
  id          uuid primary key default gen_random_uuid(),
  oficina_id  uuid not null references oficinas,
  codigo      char(3) not null check (codigo ~ '^\d{3}$'),
  activo      boolean not null default true,
  unique (oficina_id, codigo)
);

create table secuenciales (                  -- pruebas y producción numeran por separado
  punto_id  uuid not null references puntos_emision,
  tipo      char(2) not null,                -- 01 factura · 04 nota de crédito · 06 guía de remisión
  ambiente  smallint not null check (ambiente in (1,2)),
  ultimo    bigint not null default 0,
  primary key (punto_id, tipo, ambiente)
);

create table perfiles (                      -- 1:1 con auth.users
  id          uuid primary key references auth.users on delete cascade,
  nombre      text not null,
  rol         rol_usuario not null,
  oficina_id  uuid references oficinas,
  telefono    text,
  activo      boolean not null default true,
  check (rol = 'admin' or oficina_id is not null)
);

create table servicios (                     -- el IVA depende del servicio, no va fijo en el código
  codigo      text primary key,
  nombre      text not null,
  iva_codigo  text not null,                 -- codigoPorcentaje SRI: 0=0%, 4=15%, 6=no objeto, 7=exento
  iva_tarifa  numeric(5,2) not null,
  activo      boolean not null default true
);

-- ───────── CRM ─────────
create table clientes (
  id                   uuid primary key default gen_random_uuid(),
  tipo_identificacion  char(2) not null check (tipo_identificacion in ('04','05','06','07','08')),
  identificacion       text not null unique,
  razon_social         text not null,
  correo               text,
  telefono             text,
  direccion            text,
  credito_aprobado     boolean not null default false,
  cupo_credito         numeric(12,2) not null default 0 check (cupo_credito >= 0),
  dias_credito         smallint not null default 30,
  notas                text,
  creado_por           uuid references perfiles default auth.uid(),
  creado_en            timestamptz not null default now(),
  check (tipo_identificacion <> '04' or identificacion ~ '^\d{10}001$'),
  check (tipo_identificacion <> '05' or identificacion ~ '^\d{10}$'),
  check (tipo_identificacion <> '07' or identificacion = '9999999999999')
);
create index clientes_nombre_trgm on clientes using gin (razon_social extensions.gin_trgm_ops);

create table cliente_direcciones (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references clientes on delete cascade,
  etiqueta    text not null default 'Principal',
  provincia   char(2) not null references provincias,
  ciudad      text not null,
  direccion   text not null,
  referencia  text,
  lat         double precision check (lat between -90 and 90),
  lng         double precision check (lng between -180 and 180)
);
create index on cliente_direcciones (cliente_id);

-- ───────── Facturas (estructura SRI) ─────────
create table facturas (
  id                       uuid primary key default gen_random_uuid(),
  oficina_id               uuid not null references oficinas,
  punto_id                 uuid not null references puntos_emision,
  ambiente                 smallint not null,
  tipo_emision             smallint not null default 1,
  establecimiento          char(3) not null,
  punto_emision            char(3) not null,
  secuencial               char(9) not null,
  numero                   text generated always as (establecimiento || '-' || punto_emision || '-' || secuencial) stored,
  clave_acceso             char(49) not null unique check (clave_acceso ~ '^\d{49}$'),
  fecha_emision            date not null,
  cliente_id               uuid not null references clientes,
  -- copia del comprador al momento de emitir: la factura no cambia si luego se edita el cliente
  comprador_tipo           char(2) not null,
  comprador_identificacion text not null,
  comprador_razon_social   text not null,
  comprador_direccion      text,
  comprador_correo         text,
  total_sin_impuestos      numeric(12,2) not null,
  total_descuento          numeric(12,2) not null,
  total_iva                numeric(12,2) not null,
  importe_total            numeric(12,2) not null,
  forma_pago_sri           char(2) not null default '01',   -- 01 efectivo · 19 tarjeta · 20 sistema financiero
  plazo_dias               smallint not null default 0,
  estado_sri               estado_sri not null default 'borrador',
  autorizado_en            timestamptz,
  xml_ruta                 text,
  mensajes_sri             jsonb not null default '[]',
  creado_por               uuid references perfiles,
  creado_en                timestamptz not null default now(),
  unique (ambiente, establecimiento, punto_emision, secuencial)
);
create index on facturas (oficina_id, fecha_emision);
create index facturas_por_enviar on facturas (creado_en) where estado_sri in ('pendiente','firmada','recibida');

create table factura_detalles (
  factura_id       uuid not null references facturas on delete cascade,
  linea            smallint not null,
  servicio         text not null references servicios,
  descripcion      text not null,
  cantidad         numeric(12,2) not null check (cantidad > 0),
  precio_unitario  numeric(12,2) not null check (precio_unitario >= 0),
  descuento        numeric(12,2) not null default 0 check (descuento >= 0),
  iva_codigo       text not null,
  iva_tarifa       numeric(5,2) not null,
  base             numeric(12,2) not null check (base >= 0),
  iva              numeric(12,2) not null,
  primary key (factura_id, linea)
);

-- ───────── Guías ─────────
create table guias (
  id                    uuid primary key,             -- lo genera el dispositivo: reintentar no duplica
  numero                text not null unique,         -- contenido del código de barras
  factura_id            uuid references facturas,
  oficina_origen_id     uuid not null references oficinas,
  provincia_destino     char(2) not null references provincias,
  ciudad_destino        text not null,
  direccion_destino     text not null,
  referencia_destino    text,
  destino_lat           double precision,
  destino_lng           double precision,
  remitente_id          uuid not null references clientes,
  destinatario_id       uuid not null references clientes,
  pagador_id            uuid not null references clientes,
  destinatario_nombre   text not null,
  destinatario_telefono text,
  descripcion           text not null,
  bultos                smallint not null check (bultos between 1 and 999),
  peso_kg               numeric(8,2) check (peso_kg > 0),
  valor_declarado       numeric(12,2) check (valor_declarado >= 0),
  fragil                boolean not null default false,
  condicion             condicion_pago not null,
  total                 numeric(12,2) not null check (total >= 0),
  pagado                numeric(12,2) not null default 0 check (pagado >= 0 and pagado <= total),
  estado                estado_guia not null default 'generada' check (estado <> 'recolectada'),  -- 'recolectada' solo existe como evento previo
  bodega_actual_id      uuid references oficinas,
  creado_por            uuid references perfiles,
  creado_en             timestamptz not null default now(),
  actualizado_en        timestamptz not null default now()
);
create index on guias (oficina_origen_id, creado_en desc);
create index on guias (provincia_destino, creado_en desc);
create index on guias (bodega_actual_id) where estado = 'en_bodega';
create index on guias (pagador_id) where pagado < total;
create index on guias (factura_id);

create table guia_eventos (                  -- bitácora inmutable: alimenta la línea de tiempo
  id           bigint generated always as identity primary key,
  guia_id      uuid not null references guias on delete cascade,
  estado       estado_guia not null,
  detalle      text,                         -- texto apto para el público
  nota_interna text,
  oficina_id   uuid references oficinas,
  usuario_id   uuid references perfiles,
  lat double precision, lng double precision,
  ocurrio_en   timestamptz not null default now(),   -- hora del dispositivo si fue sin conexión
  registrado_en timestamptz not null default now()
);
create index on guia_eventos (guia_id, ocurrio_en);

-- ───────── Recolecciones: el envío existe y se rastrea desde antes de tener guía ─────────
create sequence sec_recoleccion;
create table recolecciones (
  id             uuid primary key,
  codigo         text not null unique,              -- R + secuencia + 3 al azar; sirve en el portal
  oficina_id     uuid not null references oficinas,
  cliente_id     uuid not null references clientes, -- quien envía
  provincia      char(2) not null references provincias,
  ciudad         text not null,
  direccion      text not null,
  referencia     text,
  telefono       text,
  descripcion    text not null,
  bultos         smallint not null check (bultos between 1 and 999),
  fecha          date not null,
  franja         text not null default 'Todo el día',
  courier_id     uuid references perfiles,
  estado         estado_recoleccion not null default 'programada',
  motivo         text,
  entrega_nombre text,                              -- quien entregó la carga al courier
  bultos_recogidos smallint check (bultos_recogidos between 1 and 999),
  foto_ruta      text unique,
  lat double precision, lng double precision, precision_m real,
  gps_omitido_motivo text,
  recogido_en    timestamptz,
  guia_id        uuid unique references guias,
  creado_por     uuid references perfiles,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  check (estado not in ('recolectada','con_guia') or (recogido_en is not null and foto_ruta is not null
         and (lat is not null and lng is not null or length(trim(gps_omitido_motivo)) > 0)))
);
create index on recolecciones (oficina_id, creado_en desc);
create index on recolecciones (courier_id) where estado = 'programada';

-- ───────── Despachos ─────────
create table despachos (
  id                 uuid primary key,
  oficina_id         uuid not null references oficinas,
  provincia_destino  char(2) not null references provincias,
  placa              text not null check (placa ~ '^[A-Z]{2,3}-?\d{3,4}[A-Z]?$'),
  chofer             text not null,
  courier_id         uuid references perfiles,       -- quien verá la ruta en su app
  ayudante           text not null,                  -- nombre del courier o ayudante
  costo_viaje        numeric(12,2) check (costo_viaje >= 0),  -- opcional: sin costo no hay margen
  creado_por         uuid references perfiles,
  salida_en          timestamptz not null default now()
);
create table despacho_guias (
  despacho_id  uuid not null references despachos on delete cascade,
  guia_id      uuid not null references guias,
  activa       boolean not null default true,        -- false al volver a bodega o entregarse
  primary key (despacho_id, guia_id)
);
create unique index una_ruta_activa_por_guia on despacho_guias (guia_id) where activa;

-- ───────── Entregas (POD) ─────────
create table entregas (
  id                      uuid primary key,
  guia_id                 uuid not null unique references guias,
  courier_id              uuid not null references perfiles,
  recibe_nombre           text not null check (length(trim(recibe_nombre)) >= 5),
  recibe_identificacion   text,
  recibe_parentesco       text,
  lat double precision, lng double precision, precision_m real,
  gps_omitido_motivo      text,
  observaciones           text,
  entregado_en            timestamptz not null,
  sincronizado_en         timestamptz not null default now(),
  check ((lat is not null and lng is not null) or length(trim(gps_omitido_motivo)) > 0)
);
create table entrega_fotos (
  entrega_id  uuid not null references entregas on delete cascade,
  tipo        tipo_foto not null,
  ruta        text not null unique,
  primary key (entrega_id, tipo)
);

-- ───────── Caja ─────────
create table pagos (
  id             uuid primary key default gen_random_uuid(),
  guia_id        uuid not null references guias,
  oficina_id     uuid not null references oficinas,  -- caja que recibe el dinero
  condicion      condicion_pago not null,            -- de dónde vino: contado, al cobro o crédito
  forma          forma_pago not null,
  monto          numeric(12,2) not null check (monto <> 0),  -- negativo = devolución
  referencia     text,
  recibido_por   uuid references perfiles,
  recibido_en    timestamptz not null default now()
);
create index on pagos (oficina_id, recibido_en);
create index on pagos (guia_id);

create table cierres_caja (
  oficina_id        uuid not null references oficinas,
  fecha             date not null,
  efectivo_sistema  numeric(12,2) not null,
  efectivo_contado  numeric(12,2) not null,
  diferencia        numeric(12,2) generated always as (efectivo_contado - efectivo_sistema) stored,
  resumen           jsonb not null,
  observacion       text,
  cerrado_por       uuid references perfiles,
  cerrado_en        timestamptz not null default now(),
  primary key (oficina_id, fecha)
);

insert into provincias values
('01','Azuay'),('02','Bolívar'),('03','Cañar'),('04','Carchi'),('05','Cotopaxi'),('06','Chimborazo'),
('07','El Oro'),('08','Esmeraldas'),('09','Guayas'),('10','Imbabura'),('11','Loja'),('12','Los Ríos'),
('13','Manabí'),('14','Morona Santiago'),('15','Napo'),('16','Pastaza'),('17','Pichincha'),('18','Tungurahua'),
('19','Zamora Chinchipe'),('20','Galápagos'),('21','Sucumbíos'),('22','Orellana'),
('23','Santo Domingo de los Tsáchilas'),('24','Santa Elena');

-- Tarifas por confirmar con el contador antes de facturar en producción
insert into servicios values
('CARGA','Transporte terrestre de carga / encomienda','0',0,true),
('MENSAJERIA','Mensajería y correspondencia','4',15,true),
('EMBALAJE','Embalaje y otros servicios','4',15,true);
