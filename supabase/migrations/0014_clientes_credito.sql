-- 0014 · Clientes a crédito: precios acordados por gerencia y usuario propio para generar sus guías.
-- El usuario del cliente NO tiene perfil de personal: mi_rol() es nulo y todas las políticas internas lo rechazan.
create table tarifas_cliente (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references clientes,
  nombre      text not null check (length(trim(nombre)) >= 2),     -- tipo de bulto: "Caja mediana"
  precio      numeric(12,2) not null check (precio > 0),           -- por bulto, sin IVA
  provincia   char(2) references provincias,                       -- nulo = todo el país
  activa      boolean not null default true,
  creado_en   timestamptz not null default now()
);
create unique index tarifa_unica on tarifas_cliente (cliente_id, lower(trim(nombre)), coalesce(provincia,'')) where activa;
create table accesos_cliente (
  user_id     uuid primary key references auth.users on delete cascade,
  cliente_id  uuid not null references clientes,
  oficina_id  uuid not null references oficinas,                   -- donde el cliente deja su mercadería
  nombre      text not null,
  activo      boolean not null default true,
  creado_en   timestamptz not null default now()
);
create index on accesos_cliente (cliente_id);
create table guia_bultos (                                         -- precio aplicado: cambiar la tarifa no altera guías anteriores
  guia_id uuid not null references guias on delete cascade, linea smallint not null, nombre text not null,
  cantidad smallint not null check (cantidad > 0), precio numeric(12,2) not null, primary key (guia_id, linea)
);
alter table guias add column creada_por_cliente uuid references accesos_cliente (user_id) on delete set null;

alter table tarifas_cliente enable row level security; alter table accesos_cliente enable row level security; alter table guia_bultos enable row level security;
revoke all on tarifas_cliente, accesos_cliente, guia_bultos from anon, authenticated;
grant select, insert, update on tarifas_cliente to authenticated; grant select on accesos_cliente, guia_bultos to authenticated; grant update (activo, oficina_id) on accesos_cliente to authenticated;
create policy admin_tarifas on tarifas_cliente for all to authenticated using (mi_rol() = 'admin') with check (mi_rol() = 'admin');
create policy admin_accesos on accesos_cliente for all to authenticated using (mi_rol() = 'admin') with check (mi_rol() = 'admin');
create policy leer on guia_bultos for select to authenticated using (mi_rol() in ('admin','oficina') and exists (select 1 from guias g where g.id = guia_id));

create function mi_acceso_cliente() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('nombre',a.nombre,'cliente',c.razon_social) from public.accesos_cliente a join public.clientes c on c.id = a.cliente_id where a.user_id = auth.uid() and a.activo
$$;

create function mi_cliente() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  select cliente_id into v from public.accesos_cliente where user_id = auth.uid() and activo;
  if v is null then raise exception 'No tienes permiso para esta acción' using errcode = '42501'; end if;
  return v;
end $$;

create function portal_cliente() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_cli uuid := public.mi_cliente();
begin
  return (select jsonb_build_object('cliente',c.razon_social,'credito',c.credito_aprobado,'cupo',c.cupo_credito,'saldo',public.saldo_cliente(c.id),'dias_credito',c.dias_credito,
    'oficina',(select jsonb_build_object('nombre',o.nombre,'direccion',o.direccion,'ciudad',o.ciudad) from public.accesos_cliente a join public.oficinas o on o.id = a.oficina_id where a.user_id = auth.uid()),
    'iva',(select iva_tarifa from public.servicios where codigo = 'CARGA'),
    'provincias',(select jsonb_agg(jsonb_build_object('codigo',codigo,'nombre',nombre) order by nombre) from public.provincias),
    'tarifas',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'nombre',t.nombre,'precio',t.precio,'provincia',t.provincia) order by t.precio) from public.tarifas_cliente t where t.cliente_id = c.id and t.activa),'[]'))
    from public.clientes c where c.id = v_cli);
end $$;

-- p: id, destinatario{tipo_identificacion,identificacion,nombre,telefono}, provincia_destino, ciudad_destino, direccion_destino, referencia_destino, descripcion, peso_kg, valor_declarado, fragil,
--    lineas[{tarifa_id,cantidad}]. Cualquier precio que envíe el navegador se ignora
create function crear_guia_cliente(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_cli public.clientes; v_a public.accesos_cliente; v_des uuid; d jsonb := p->'destinatario'; v_nom text := trim(d->>'nombre'); v_ide text := trim(d->>'identificacion');
  v_bul int; v_base numeric; v_iva numeric; v_total numeric; v_num text; n int; v_prov text := p->>'provincia_destino'; g public.guias;
begin
  perform public.mi_cliente();
  select * into v_a from public.accesos_cliente where user_id = auth.uid();
  select * into v_cli from public.clientes where id = v_a.cliente_id for update;      -- bloquea el cupo
  select * into g from public.guias where id = v_id;
  if g.id is not null then
    if g.pagador_id <> v_cli.id then raise exception 'No tienes permiso para esta acción' using errcode = '42501'; end if;
    return jsonb_build_object('numero',g.numero,'repetida',true);
  end if;
  if not v_cli.credito_aprobado then raise exception 'Tu crédito no está activo. Comunícate con la oficina'; end if;
  if length(coalesce(v_nom,'')) < 3 or coalesce(v_ide,'') = '' then raise exception 'Completa el nombre y la identificación de quien recibe'; end if;
  if length(trim(coalesce(p->>'ciudad_destino',''))) < 2 or length(trim(coalesce(p->>'direccion_destino',''))) < 5 then raise exception 'Completa la ciudad y la dirección de entrega'; end if;
  if length(trim(coalesce(p->>'descripcion',''))) < 3 then raise exception 'Describe el contenido'; end if;

  select count(*) into n from jsonb_array_elements(coalesce(p->'lineas','[]'));
  if n = 0 then raise exception 'Indica cuántos bultos envías'; end if;
  if exists (select 1 from jsonb_array_elements(p->'lineas') l where coalesce(l->>'cantidad','') !~ '^[1-9]\d{0,2}$') then raise exception 'Revisa la cantidad de bultos'; end if;
  select count(*), sum((l->>'cantidad')::int), sum((l->>'cantidad')::int * t.precio) into strict v_bul, n, v_base
    from jsonb_array_elements(p->'lineas') l join public.tarifas_cliente t on t.id = (l->>'tarifa_id')::uuid and t.cliente_id = v_cli.id and t.activa and (t.provincia is null or t.provincia = v_prov);
  if v_bul <> jsonb_array_length(p->'lineas') then raise exception 'Una tarifa cambió o no aplica a ese destino. Actualiza la pantalla'; end if;
  v_bul := n;
  if v_bul > 999 then raise exception 'Máximo 999 bultos por guía'; end if;
  select round(v_base * iva_tarifa / 100, 2) into v_iva from public.servicios where codigo = 'CARGA';
  v_total := v_base + coalesce(v_iva,0);
  if public.saldo_cliente(v_cli.id) + v_total > v_cli.cupo_credito then
    raise exception 'Supera tu cupo: disponible $%', greatest(v_cli.cupo_credito - public.saldo_cliente(v_cli.id), 0);
  end if;

  select id into v_des from public.clientes where identificacion = v_ide;             -- si ya existe no se modifica su ficha
  if v_des is null then
    insert into public.clientes(tipo_identificacion, identificacion, razon_social, telefono, direccion, creado_por)
      values (d->>'tipo_identificacion', v_ide, v_nom, nullif(trim(d->>'telefono'),''), trim(p->>'direccion_destino') || ', ' || trim(p->>'ciudad_destino'), null) returning id into v_des;
    insert into public.cliente_direcciones(cliente_id, provincia, ciudad, direccion, referencia) values (v_des, v_prov, trim(p->>'ciudad_destino'), trim(p->>'direccion_destino'), nullif(trim(p->>'referencia_destino'),''));
  end if;
  v_num := public.siguiente_numero_guia(v_a.oficina_id);
  insert into public.guias(id, numero, oficina_origen_id, provincia_destino, ciudad_destino, direccion_destino, referencia_destino, remitente_id, destinatario_id, pagador_id, destinatario_nombre, destinatario_telefono,
    descripcion, bultos, peso_kg, valor_declarado, fragil, condicion, total, creado_por, creada_por_cliente)
  values (v_id, v_num, v_a.oficina_id, v_prov, trim(p->>'ciudad_destino'), trim(p->>'direccion_destino'), nullif(trim(p->>'referencia_destino'),''), v_cli.id, v_des, v_cli.id, v_nom, nullif(trim(d->>'telefono'),''),
    trim(p->>'descripcion'), v_bul, (p->>'peso_kg')::numeric, (p->>'valor_declarado')::numeric, coalesce((p->>'fragil')::boolean,false), 'credito', v_total, null, auth.uid());
  insert into public.guia_bultos select v_id, l.ord, t.nombre, (l.j->>'cantidad')::int, t.precio from jsonb_array_elements(p->'lineas') with ordinality l(j,ord) join public.tarifas_cliente t on t.id = (l.j->>'tarifa_id')::uuid;
  insert into public.guia_eventos(guia_id, estado, detalle, nota_interna, oficina_id) values (v_id, 'generada', 'Guía creada por el remitente', 'La creó ' || v_a.nombre || ' desde el portal de clientes', v_a.oficina_id);
  return jsonb_build_object('numero',v_num,'total',v_total,'repetida',false);
end $$;

-- guías del cliente, con lo necesario para imprimirlas; sin datos internos
create function guias_cliente(p_numero text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_cli uuid := public.mi_cliente();
begin
  return coalesce((select jsonb_agg(x.j order by x.creado_en desc) from (
    select g.creado_en, jsonb_build_object('numero',g.numero,'estado',g.estado,'creado_en',g.creado_en,'en_camino',g.enviada_bodega_en is not null,'destinatario_nombre',g.destinatario_nombre,'destinatario_telefono',g.destinatario_telefono,
      'provincia_destino',g.provincia_destino,'ciudad_destino',g.ciudad_destino,'direccion_destino',g.direccion_destino,'referencia_destino',g.referencia_destino,'descripcion',g.descripcion,'bultos',g.bultos,'peso_kg',g.peso_kg,
      'valor_declarado',g.valor_declarado,'fragil',g.fragil,'condicion',g.condicion,'total',g.total,'pagado',g.pagado,'destinatario',jsonb_build_object('identificacion',d.identificacion),
      'remitente',jsonb_build_object('razon_social',c.razon_social,'telefono',c.telefono),'oficina',jsonb_build_object('ciudad',o.ciudad),
      'lineas',coalesce((select jsonb_agg(jsonb_build_object('nombre',b.nombre,'cantidad',b.cantidad,'precio',b.precio) order by b.linea) from public.guia_bultos b where b.guia_id = g.id),'[]')) j
    from public.guias g join public.clientes c on c.id = g.remitente_id join public.clientes d on d.id = g.destinatario_id join public.oficinas o on o.id = g.oficina_origen_id
    where g.pagador_id = v_cli and g.condicion = 'credito' and (p_numero is null or g.numero = p_numero) order by g.creado_en desc limit 200) x), '[]');
end $$;

create function creditos_lista() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin');
  return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'razon_social',c.razon_social,'identificacion',c.identificacion,'credito',c.credito_aprobado,'cupo',c.cupo_credito,'dias',c.dias_credito,'saldo',public.saldo_cliente(c.id),
      'tarifas',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'nombre',t.nombre,'precio',t.precio,'provincia',t.provincia) order by t.nombre, t.provincia nulls first) from public.tarifas_cliente t where t.cliente_id = c.id and t.activa),'[]'),
      'accesos',coalesce((select jsonb_agg(jsonb_build_object('id',a.user_id,'nombre',a.nombre,'activo',a.activo,'correo',u.email,'oficina',o.nombre) order by a.nombre) from public.accesos_cliente a join auth.users u on u.id = a.user_id join public.oficinas o on o.id = a.oficina_id where a.cliente_id = c.id),'[]')) order by c.razon_social)
    from public.clientes c where c.credito_aprobado or exists (select 1 from public.accesos_cliente a where a.cliente_id = c.id) or exists (select 1 from public.tarifas_cliente t where t.cliente_id = c.id and t.activa)), '[]');
end $$;

revoke execute on function mi_acceso_cliente(), mi_cliente(), portal_cliente(), crear_guia_cliente(jsonb), guias_cliente(text), creditos_lista() from public, anon, authenticated;
grant execute on function mi_acceso_cliente(), portal_cliente(), crear_guia_cliente(jsonb), guias_cliente(text), creditos_lista() to authenticated;
