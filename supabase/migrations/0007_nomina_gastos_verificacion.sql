-- 0007 · Nómina de empleados, gastos del courier, verificación de guías firmadas en la matriz y constancia para el cliente.

-- ═════════ Nómina ═════════ solo gerencia (contiene sueldos)
create table empleados (
  id             uuid primary key default gen_random_uuid(),
  nombre         text not null check (length(trim(nombre)) >= 5),
  cedula         text not null unique check (cedula ~ '^[0-9A-Za-z-]{5,20}$'),
  cargo          text not null check (cargo in ('Courier','Chofer','Ayudante','Bodeguero','Encargado de oficina','Gerencia','Otro')),
  telefono       text,
  correo         text,
  direccion      text,
  oficina_id     uuid references oficinas,
  fecha_ingreso  date,
  sueldo         numeric(12,2) check (sueldo >= 0),
  perfil_id      uuid unique references perfiles on delete set null,   -- su usuario en la app, si tiene
  activo         boolean not null default true,
  notas          text,
  creado_en      timestamptz not null default now()
);
alter table empleados enable row level security;
revoke all on empleados from anon, authenticated;
grant select, insert, update on empleados to authenticated;
create policy gerencia on empleados for all to authenticated using (mi_rol() = 'admin') with check (mi_rol() = 'admin');

-- nombres para completar chofer y ayudante al dar salida, sin exponer el resto de la nómina
create function personal_viaje() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega');
  return coalesce((select jsonb_agg(jsonb_build_object('nombre',nombre,'cargo',cargo) order by nombre) from public.empleados where activo and cargo in ('Chofer','Ayudante')), '[]');
end $$;

-- ═════════ Gastos del courier ═════════
create type estado_gasto as enum ('pendiente','aprobado','rechazado');
create table gastos (
  id              uuid primary key,                -- lo genera el teléfono: reintentar no duplica
  courier_id      uuid not null references perfiles,
  categoria       text not null check (categoria in ('Combustible','Peaje','Alimentación','Parqueo','Reparación','Hospedaje','Otro')),
  monto           numeric(12,2) not null check (monto > 0),
  detalle         text,
  foto_ruta       text unique,
  gastado_en      timestamptz not null,
  estado          estado_gasto not null default 'pendiente',
  liquidacion_id  uuid references liquidaciones,
  caja_en         timestamptz,                     -- día en que salió de la caja de la matriz
  creado_en       timestamptz not null default now(),
  check (categoria <> 'Otro' or length(trim(coalesce(detalle,''))) >= 3)
);
create index on gastos (courier_id) where liquidacion_id is null;
create index on gastos (liquidacion_id);
alter table gastos enable row level security;
revoke all on gastos from anon, authenticated;
grant select on gastos to authenticated;
create policy leer on gastos for select to authenticated using (courier_id = auth.uid() or puede_liquidar());

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values ('gastos','gastos',false,3145728,array['image/jpeg']);
create policy gasto_subir on storage.objects for insert to authenticated with check (bucket_id = 'gastos' and (storage.foldername(name))[1] = auth.uid()::text and public.mi_rol() = 'courier');
create policy gasto_ver on storage.objects for select to authenticated using (bucket_id = 'gastos' and exists (select 1 from public.gastos g where g.foto_ruta = name));

create function registrar_gasto(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_ruta text;
begin
  perform public.exigir_rol('courier');
  if exists (select 1 from public.gastos where id = v_id and courier_id = auth.uid()) then return jsonb_build_object('repetido',true); end if;
  if coalesce((p->>'con_foto')::boolean,false) then
    v_ruta := auth.uid() || '/' || v_id || '.jpg';
    if not exists (select 1 from storage.objects where bucket_id = 'gastos' and name = v_ruta) then raise exception 'Falta la foto del comprobante'; end if;
  end if;
  insert into public.gastos(id, courier_id, categoria, monto, detalle, foto_ruta, gastado_en)
    values (v_id, auth.uid(), p->>'categoria', round((p->>'monto')::numeric,2), nullif(trim(p->>'detalle'),''), v_ruta, least((p->>'gastado_en')::timestamptz, now()));
  return jsonb_build_object('repetido',false);
end $$;

create function quitar_gasto(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.exigir_rol('courier');
  delete from public.gastos where id = p_id and courier_id = auth.uid() and liquidacion_id is null;
  if not found then raise exception 'Ese gasto ya fue liquidado'; end if;
end $$;

-- ═════════ Liquidación: cobros menos gastos aprobados ═════════
alter table liquidaciones drop column diferencia;
alter table liquidaciones drop constraint liquidaciones_check, drop constraint liquidaciones_efectivo_recibido_check;
alter table liquidaciones add column gastos numeric(12,2) not null default 0;
alter table liquidaciones add column diferencia numeric(12,2) generated always as (efectivo_recibido - (efectivo_sistema - gastos)) stored;
alter table liquidaciones add constraint liquidacion_explicada check (efectivo_recibido = efectivo_sistema - gastos or length(trim(coalesce(observacion,''))) >= 5);
-- efectivo_recibido negativo = la matriz devuelve dinero porque gastó más de lo que cobró

create function dia_abierto(p_oficina uuid, p_en timestamptz) returns timestamptz language plpgsql stable set search_path = '' as $$
declare d date := (p_en at time zone 'America/Guayaquil')::date; ini date := d;
begin
  while exists (select 1 from public.cierres_caja where oficina_id = p_oficina and fecha = d) loop d := d + 1; end loop;
  return case when d = ini then p_en else d::timestamp at time zone 'America/Guayaquil' end;
end $$;

create function gastos_de_courier(p_courier uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'categoria',categoria,'monto',monto,'detalle',detalle,'foto_ruta',foto_ruta,'en',gastado_en) order by gastado_en),'[]')
  from public.gastos where courier_id = p_courier and liquidacion_id is null
$$;

create or replace function couriers_por_liquidar() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.puede_liquidar(), false) then raise exception 'Los couriers liquidan en la oficina matriz' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'nombre',c.nombre,'cobros',public.cobros_de_courier(c.id),'gastos',public.gastos_de_courier(c.id),
      'guias_por_entregar',(select count(*) from public.entregas e where e.courier_id = c.id and e.verificada_en is null)) order by c.nombre)
    from public.perfiles c where exists (select 1 from public.pagos p where p.courier_id = c.id and p.oficina_id is null)
      or exists (select 1 from public.gastos g where g.courier_id = c.id and g.liquidacion_id is null)), '[]');
end $$;

-- p: id, courier_id, pagos[], gastos[] (aprobados), rechazados[], efectivo_recibido, observacion
create or replace function liquidar_courier(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_cou uuid := (p->>'courier_id')::uuid; v_ids uuid[]; v_gas uuid[]; v_rech uuid[]; v_of uuid; v_efe numeric; v_otr numeric; v_tg numeric; n int; m int;
  v_rec numeric := (p->>'efectivo_recibido')::numeric; v_dif numeric;
begin
  if not coalesce(public.puede_liquidar(), false) then raise exception 'Los couriers liquidan en la oficina matriz' using errcode = '42501'; end if;
  if exists (select 1 from public.liquidaciones where id = v_id) then return jsonb_build_object('repetida',true); end if;
  select id into v_of from public.oficinas where es_matriz;
  if v_of is null then raise exception 'Define cuál es la oficina matriz'; end if;
  select coalesce(array_agg(distinct x::uuid),'{}') into v_ids  from jsonb_array_elements_text(coalesce(p->'pagos','[]')) x;
  select coalesce(array_agg(distinct x::uuid),'{}') into v_gas  from jsonb_array_elements_text(coalesce(p->'gastos','[]')) x;
  select coalesce(array_agg(distinct x::uuid),'{}') into v_rech from jsonb_array_elements_text(coalesce(p->'rechazados','[]')) x;
  if v_gas && v_rech then raise exception 'Un gasto no puede estar aprobado y rechazado'; end if;
  perform 1 from public.pagos where id = any(v_ids) order by id for update;
  perform 1 from public.gastos where id = any(v_gas || v_rech) order by id for update;
  select count(*), coalesce(sum(monto) filter (where forma = 'efectivo'),0), coalesce(sum(monto) filter (where forma <> 'efectivo'),0) into n, v_efe, v_otr
    from public.pagos where id = any(v_ids) and courier_id = v_cou and oficina_id is null;
  select count(*), coalesce(sum(monto) filter (where id = any(v_gas)),0) into m, v_tg from public.gastos where id = any(v_gas || v_rech) and courier_id = v_cou and liquidacion_id is null;
  if n + m = 0 or n <> cardinality(v_ids) or m <> cardinality(v_gas) + cardinality(v_rech) then raise exception 'Los cobros o gastos cambiaron. Actualiza la pantalla e intenta de nuevo'; end if;
  if v_rec is null then raise exception 'Escribe el efectivo recibido'; end if;
  v_dif := v_rec - (v_efe - v_tg);
  if v_dif <> 0 and length(trim(coalesce(p->>'observacion',''))) < 5 then raise exception 'Hay una diferencia de $%: explica el motivo', v_dif; end if;
  insert into public.liquidaciones(id, courier_id, oficina_id, efectivo_sistema, gastos, efectivo_recibido, otros_medios, observacion, recibido_por)
    values (v_id, v_cou, v_of, v_efe, v_tg, v_rec, v_otr, nullif(trim(p->>'observacion'),''), auth.uid());
  update public.pagos set oficina_id = v_of, liquidacion_id = v_id, recibido_en = now() where id = any(v_ids);
  update public.gastos set liquidacion_id = v_id, estado = case when id = any(v_gas) then 'aprobado' else 'rechazado' end::public.estado_gasto,
    caja_en = case when id = any(v_gas) then public.dia_abierto(v_of, now()) end where id = any(v_gas || v_rech);
  return jsonb_build_object('repetida',false,'diferencia',v_dif);
end $$;

create or replace function reporte_caja(p_desde date, p_hasta date, p_oficina uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_of uuid := case when public.mi_rol() = 'admin' then p_oficina else public.mi_oficina() end;
begin
  perform public.exigir_rol('admin','oficina');
  return jsonb_build_object(
    'pagos', coalesce((select jsonb_agg(jsonb_build_object('en',p.recibido_en,'guia',g.numero,'factura',f.numero,'cliente',c.razon_social,
        'condicion',p.condicion,'forma',p.forma,'monto',p.monto,'referencia',p.referencia,'oficina',o.nombre,'usuario',u.nombre) order by p.recibido_en)
      from public.pagos p join public.guias g on g.id = p.guia_id left join public.facturas f on f.id = g.factura_id
      join public.clientes c on c.id = g.pagador_id join public.oficinas o on o.id = p.oficina_id left join public.perfiles u on u.id = p.recibido_por
      where (v_of is null or p.oficina_id = v_of) and (p.recibido_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta), '[]'),
    'gastos', coalesce((select jsonb_agg(jsonb_build_object('en',x.caja_en,'courier',u.nombre,'categoria',x.categoria,'detalle',x.detalle,'monto',x.monto) order by x.caja_en)
      from public.gastos x join public.liquidaciones l on l.id = x.liquidacion_id join public.perfiles u on u.id = x.courier_id
      where x.estado = 'aprobado' and (v_of is null or l.oficina_id = v_of) and (x.caja_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta), '[]'),
    'pendientes', coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'en',g.creado_en,'guia',g.numero,'cliente',c.razon_social,'condicion',g.condicion,
        'saldo',g.total-g.pagado,'estado',g.estado) order by g.creado_en)
      from public.guias g join public.clientes c on c.id = g.pagador_id
      where g.estado <> 'anulada' and g.pagado < g.total and (v_of is null or g.oficina_origen_id = v_of)
        and (g.creado_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta), '[]'));
end $$;

create or replace function cerrar_caja(p_fecha date, p_contado numeric, p_observacion text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_of uuid := public.mi_oficina(); v_res jsonb; v_gas numeric;
begin
  perform public.exigir_rol('oficina');
  if p_fecha > public.hoy_ec() then raise exception 'No se puede cerrar una fecha futura'; end if;
  select coalesce(jsonb_object_agg(forma, m),'{}') into v_res from (select forma, sum(monto) m from public.pagos
    where oficina_id = v_of and (recibido_en at time zone 'America/Guayaquil')::date = p_fecha group by forma) x;
  select coalesce(sum(x.monto),0) into v_gas from public.gastos x join public.liquidaciones l on l.id = x.liquidacion_id
    where l.oficina_id = v_of and x.estado = 'aprobado' and (x.caja_en at time zone 'America/Guayaquil')::date = p_fecha;
  insert into public.cierres_caja(oficina_id, fecha, efectivo_sistema, efectivo_contado, resumen, observacion, cerrado_por)
    values (v_of, p_fecha, coalesce((v_res->>'efectivo')::numeric,0) - v_gas, p_contado, v_res || jsonb_build_object('gastos_courier',v_gas), p_observacion, auth.uid());
exception when unique_violation then raise exception 'La caja del % ya está cerrada', p_fecha;
end $$;

-- ═════════ Verificación de guías firmadas en la matriz ═════════
-- sin GPS el motivo es obligatorio (antes un motivo vacío pasaba)
alter table entregas drop constraint entregas_check;
alter table entregas add constraint entrega_con_ubicacion check ((lat is not null and lng is not null) or length(trim(coalesce(gps_omitido_motivo,''))) > 0);
alter table recolecciones drop constraint recolecciones_check;
alter table recolecciones add constraint recoleccion_completa check (estado not in ('recolectada','con_guia') or (recogido_en is not null and foto_ruta is not null
  and ((lat is not null and lng is not null) or length(trim(coalesce(gps_omitido_motivo,''))) > 0)));
alter table entregas add column verificada_en timestamptz, add column verificada_por uuid references perfiles;
create index on entregas (courier_id) where verificada_en is null;
create policy matriz on entregas      for select to authenticated using (puede_liquidar());
create policy matriz on entrega_fotos for select to authenticated using (puede_liquidar());

create function entregas_por_verificar() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.puede_liquidar(), false) then raise exception 'Las guías firmadas se verifican en la oficina matriz' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('guia',g.numero,'courier',c.nombre,'ciudad',g.ciudad_destino,'recibio',e.recibe_nombre,'en',e.entregado_en) order by c.nombre, e.entregado_en)
    from public.entregas e join public.guias g on g.id = e.guia_id join public.perfiles c on c.id = e.courier_id where e.verificada_en is null), '[]');
end $$;

create function verificar_entrega(p_codigo text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare g public.guias; e public.entregas; v_rep boolean;
begin
  if not coalesce(public.puede_liquidar(), false) then raise exception 'Las guías firmadas se verifican en la oficina matriz' using errcode = '42501'; end if;
  select * into g from public.guias where id = public.buscar_guia(p_codigo);
  if g.id is null then raise exception 'No existe una guía con el código %', p_codigo; end if;
  select * into e from public.entregas where guia_id = g.id for update;
  if e.id is null then raise exception 'La guía % aún no tiene entrega registrada por el courier', g.numero; end if;
  v_rep := e.verificada_en is not null;
  if not v_rep then
    update public.entregas set verificada_en = now(), verificada_por = auth.uid() where id = e.id;
    perform public.registrar_evento(g.id, 'entregada', 'Constancia de entrega verificada');
  end if;
  return jsonb_build_object('repetida',v_rep,'guia',g.numero,'courier',(select nombre from public.perfiles where id = e.courier_id),'recibio',e.recibe_nombre,'en',e.entregado_en,
    'direccion',g.direccion_destino,'ciudad',g.ciudad_destino,'destinatario',g.destinatario_nombre,'observaciones',e.observaciones,
    'fotos',(select jsonb_agg(jsonb_build_object('tipo',tipo,'ruta',ruta) order by tipo) from public.entrega_fotos where entrega_id = e.id));
end $$;

-- ═════════ Caja y cuenta del courier ═════════
create or replace function mi_caja() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('courier');
  return jsonb_build_object('cobros', public.cobros_de_courier(auth.uid()), 'gastos', public.gastos_de_courier(auth.uid()),
    'liquidaciones', coalesce((select jsonb_agg(x order by x.en desc) from (select recibido_en en, efectivo_recibido, gastos, diferencia, otros_medios from public.liquidaciones
       where courier_id = auth.uid() order by recibido_en desc limit 20) x),'[]'),
    'entregas', coalesce((select jsonb_agg(x order by x.en desc) from (select e.entregado_en en, g.numero guia, g.ciudad_destino ciudad, e.recibe_nombre recibio, e.verificada_en is not null verificada from public.entregas e
       join public.guias g on g.id = e.guia_id where e.courier_id = auth.uid() order by e.entregado_en desc limit 60) x),'[]'));
end $$;

create function cuenta_courier(p_courier uuid, p_desde date, p_hasta date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.puede_liquidar(), false) then raise exception 'No tienes permiso para esta acción' using errcode = '42501'; end if;
  return jsonb_build_object(
    'cobros', coalesce((select jsonb_agg(jsonb_build_object('guia',g.numero,'cliente',g.destinatario_nombre,'forma',p.forma,'monto',p.monto,'en',p.cobrado_en,'liquidado',p.liquidacion_id is not null) order by p.cobrado_en)
      from public.pagos p join public.guias g on g.id = p.guia_id where p.courier_id = p_courier and (p.cobrado_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta),'[]'),
    'gastos', coalesce((select jsonb_agg(jsonb_build_object('categoria',categoria,'detalle',detalle,'monto',monto,'estado',estado,'en',gastado_en) order by gastado_en)
      from public.gastos where courier_id = p_courier and (gastado_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta),'[]'),
    'entregas', (select jsonb_build_object('total',count(*),'verificadas',count(verificada_en)) from public.entregas where courier_id = p_courier and (entregado_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta));
end $$;

-- ═════════ Constancia para el cliente ═════════
create or replace function rastrear_guia(p_codigo text) returns jsonb language sql stable security definer set search_path = '' as $$
  with r as (select * from public.recolecciones where codigo = upper(regexp_replace(coalesce(p_codigo,''),'[^0-9A-Za-z]','','g')))
  select jsonb_build_object(
    'numero', g.numero, 'estado', g.estado, 'bultos', g.bultos, 'fragil', g.fragil,
    'origen', o.ciudad, 'destino', g.ciudad_destino, 'provincia_destino', p.nombre,
    'actualizado_en', g.actualizado_en,
    'recoleccion', exists (select 1 from public.recolecciones x where x.guia_id = g.id),
    'eventos', (select jsonb_agg(jsonb_build_object('estado',e.estado,'detalle',e.detalle,'en',e.ocurrio_en) order by e.ocurrio_en, e.id)
                from public.guia_eventos e where e.guia_id = g.id),
    'entrega', (select jsonb_build_object('en', d.entregado_en, 'verificada', d.verificada_en is not null,
                 'recibio', (select string_agg(upper(left(w,1)) || '.', ' ') from regexp_split_to_table(trim(d.recibe_nombre),'\s+') w),
                 'fotos', (select count(*) from public.entrega_fotos f where f.entrega_id = d.id))
                from public.entregas d where d.guia_id = g.id))
  from public.guias g join public.oficinas o on o.id = g.oficina_origen_id join public.provincias p on p.codigo = g.provincia_destino
  where g.id = coalesce((select guia_id from r), public.buscar_guia(p_codigo))
  union all
  select jsonb_build_object('numero', r.codigo, 'estado', case r.estado when 'recolectada' then 'recolectada' when 'cancelada' then 'anulada' else 'por_recolectar' end,
    'bultos', coalesce(r.bultos_recogidos, r.bultos), 'fragil', false, 'origen', r.ciudad, 'destino', null, 'provincia_destino', null, 'actualizado_en', r.actualizado_en,
    'recoleccion', true, 'fecha', r.fecha, 'franja', r.franja, 'fallida', r.estado = 'fallida',
    'eventos', (select jsonb_agg(e order by e->>'en') from (
        select jsonb_build_object('estado','por_recolectar','detalle','Recolección solicitada','en',r.creado_en) e
        union all select jsonb_build_object('estado','recolectada','detalle','Recolectado en ' || r.ciudad,'en',r.recogido_en) where r.recogido_en is not null
        union all select jsonb_build_object('estado','por_recolectar','detalle','No se pudo recoger. Coordinaremos otra visita','en',r.actualizado_en) where r.estado = 'fallida'
        union all select jsonb_build_object('estado','anulada','detalle','Recolección cancelada','en',r.actualizado_en) where r.estado = 'cancelada') x))
  from r where r.guia_id is null
  limit 1
$$;

create table constancia_intentos (guia_id uuid not null references guias on delete cascade, en timestamptz not null default now());
create index on constancia_intentos (guia_id, en);
alter table constancia_intentos enable row level security;
revoke all on constancia_intentos from anon, authenticated;

-- El nombre completo y las fotos solo se muestran a quien envía o recibe: confirma con su cédula, RUC o teléfono.
-- La llama únicamente la función "constancia" del servidor, que además firma los enlaces de las fotos.
create function constancia_entrega(p_codigo text, p_dato text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_dato text := upper(regexp_replace(coalesce(p_dato,''),'[^0-9A-Za-z]','','g')); v_guia uuid; e public.entregas; v_ok boolean;
begin
  v_guia := coalesce((select guia_id from public.recolecciones where codigo = upper(regexp_replace(coalesce(p_codigo,''),'[^0-9A-Za-z]','','g'))), public.buscar_guia(p_codigo));
  select * into e from public.entregas where guia_id = v_guia;
  if e.id is null then return jsonb_build_object('error','Este envío aún no está entregado'); end if;
  if e.verificada_en is null then return jsonb_build_object('error','La oficina aún está verificando la constancia'); end if;
  if (select count(*) from public.constancia_intentos where guia_id = v_guia and en > now() - interval '1 hour') >= 6 then
    return jsonb_build_object('error','Demasiados intentos. Prueba de nuevo en una hora o llama a la oficina');
  end if;
  if v_dato like '593_________' then v_dato := '0' || substr(v_dato,4); end if;
  select exists (select 1 from public.guias g join public.clientes c on c.id in (g.remitente_id, g.destinatario_id, g.pagador_id)
    where g.id = v_guia and length(v_dato) >= 7 and v_dato <> '9999999999999'
      and (upper(regexp_replace(c.identificacion,'[^0-9A-Za-z]','','g')) = v_dato or regexp_replace(coalesce(c.telefono,''),'\D','','g') = v_dato)) into v_ok;
  if not v_ok then
    insert into public.constancia_intentos(guia_id) values (v_guia);
    return jsonb_build_object('error','El dato no coincide con quien envía ni con quien recibe');
  end if;
  return jsonb_build_object('recibio',e.recibe_nombre,'relacion',e.recibe_parentesco,'en',e.entregado_en,
    'fotos',(select jsonb_agg(jsonb_build_object('tipo',tipo,'ruta',ruta) order by tipo) from public.entrega_fotos where entrega_id = e.id));
end $$;

revoke execute on function personal_viaje(), registrar_gasto(jsonb), quitar_gasto(uuid), dia_abierto(uuid,timestamptz), gastos_de_courier(uuid), entregas_por_verificar(),
  verificar_entrega(text), cuenta_courier(uuid,date,date), constancia_entrega(text,text) from public, anon, authenticated;
grant execute on function personal_viaje(), registrar_gasto(jsonb), quitar_gasto(uuid), entregas_por_verificar(), verificar_entrega(text), cuenta_courier(uuid,date,date) to authenticated;
grant execute on function constancia_entrega(text,text) to service_role;
