-- 0006 · Viajes: manifiesto numerado y corrección de carro, courier y carga después de asignar.
alter table despachos add column numero bigint generated always as identity unique,
  add column version smallint not null default 1, add column anulado boolean not null default false;
create index on despachos (oficina_id, salida_en desc);

create table despacho_cambios (                 -- cómo estaba el viaje antes de cada corrección
  id           bigint generated always as identity primary key,
  despacho_id  uuid not null references despachos on delete cascade,
  version      smallint not null,
  anterior     jsonb not null,
  motivo       text,
  usuario_id   uuid references perfiles,
  cambiado_en  timestamptz not null default now()
);
create index on despacho_cambios (despacho_id);

create function hora_salida(p text) returns timestamptz language plpgsql stable set search_path = '' as $$
declare t timestamptz := coalesce(nullif(p,'')::timestamptz, now());
begin
  if t < now() - interval '24 hours' or t > now() + interval '24 hours' then raise exception 'Revisa la hora de salida'; end if;
  return t;
end $$;

create or replace function despachar(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_ids uuid[]; v_malas text; v_prov text; v_of uuid := public.mi_oficina(); v_cou uuid := (p->>'courier_id')::uuid; v_num bigint;
begin
  perform public.exigir_rol('admin','bodega');
  select numero into v_num from public.despachos where id = v_id;
  if found then return jsonb_build_object('despacho_id',v_id,'numero',v_num,'repetido',true); end if;
  select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(p->'guias') x;
  if v_ids is null then raise exception 'Escanea al menos una guía'; end if;
  perform 1 from public.guias where id = any(v_ids) order by id for update;
  select string_agg(numero, ', ') into v_malas from public.guias
   where id = any(v_ids) and (estado <> 'en_bodega' or bodega_actual_id is distinct from v_of);
  if v_malas is not null then raise exception 'No están en tu bodega: %', v_malas; end if;
  if (select count(*) from public.guias where id = any(v_ids)) <> cardinality(v_ids) then raise exception 'Hay guías que no existen'; end if;
  if v_cou is not null and not exists (select 1 from public.perfiles where id = v_cou and rol = 'courier' and activo) then
    raise exception 'El courier no es válido';
  end if;
  select nombre into v_prov from public.provincias where codigo = p->>'provincia_destino';
  insert into public.despachos(id, oficina_id, provincia_destino, placa, chofer, courier_id, ayudante, costo_viaje, creado_por, salida_en)
    values (v_id, v_of, p->>'provincia_destino', upper(trim(p->>'placa')), trim(p->>'chofer'), v_cou, trim(p->>'ayudante'),
            (p->>'costo_viaje')::numeric, auth.uid(), public.hora_salida(p->>'salida_en')) returning numero into v_num;
  insert into public.despacho_guias(despacho_id, guia_id) select v_id, unnest(v_ids);
  update public.guias set estado = 'en_ruta', bodega_actual_id = null, actualizado_en = now(), courier_id = coalesce(v_cou, courier_id),
    asignada_en = case when v_cou is null then asignada_en else now() end, asignada_por = case when v_cou is null then asignada_por else auth.uid() end where id = any(v_ids);
  perform public.registrar_evento(x, 'en_ruta', 'En ruta hacia ' || v_prov, 'Placa ' || upper(p->>'placa') || ' · ' || (p->>'chofer')) from unnest(v_ids) x;
  return jsonb_build_object('despacho_id',v_id,'numero',v_num,'guias',cardinality(v_ids),'repetido',false);
end $$;

create function viajes() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega');
  return coalesce((select jsonb_agg(v order by v->>'salida_en' desc) from (
    select jsonb_build_object('id',d.id,'numero',d.numero,'version',d.version,'anulado',d.anulado,'salida_en',d.salida_en,'placa',d.placa,'chofer',d.chofer,
      'courier_id',d.courier_id,'courier',c.nombre,'ayudante',d.ayudante,'costo_viaje',d.costo_viaje,'oficina_id',d.oficina_id,'bodega',o.nombre,
      'provincia_destino',d.provincia_destino,'destino',p.nombre,'despacho',u.nombre,
      'guias', coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'numero',g.numero,'estado',g.estado,'activa',dg.activa,'destinatario',g.destinatario_nombre,
          'telefono',g.destinatario_telefono,'ciudad',g.ciudad_destino,'direccion',g.direccion_destino,'descripcion',g.descripcion,'bultos',g.bultos,'peso_kg',g.peso_kg,
          'fragil',g.fragil,'por_cobrar',case when g.condicion = 'al_cobro' then g.total - g.pagado else 0 end) order by g.ciudad_destino, g.numero)
        from public.despacho_guias dg join public.guias g on g.id = dg.guia_id where dg.despacho_id = d.id),'[]')) v
    from public.despachos d join public.oficinas o on o.id = d.oficina_id join public.provincias p on p.codigo = d.provincia_destino
      left join public.perfiles c on c.id = d.courier_id left join public.perfiles u on u.id = d.creado_por
    where public.mi_rol() = 'admin' or d.oficina_id = public.mi_oficina()
    order by d.salida_en desc limit 60) x), '[]');
end $$;

-- p: id, version (la que se vio en pantalla), placa, chofer, courier_id, ayudante, provincia_destino, costo_viaje, salida_en, guias (carga final), motivo
create function corregir_viaje(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.despachos; v_cou uuid := (p->>'courier_id')::uuid; v_fin uuid[]; v_act uuid[]; v_sale uuid[]; v_entra uuid[]; v_malas text; v_prov text; v_bod text;
begin
  perform public.exigir_rol('admin','bodega');
  select * into d from public.despachos where id = (p->>'id')::uuid for update;
  if d.id is null or (public.mi_rol() <> 'admin' and d.oficina_id <> public.mi_oficina()) then raise exception 'Este viaje no es de tu bodega'; end if;
  if d.anulado then raise exception 'Este viaje está anulado'; end if;
  if d.version <> (p->>'version')::int then raise exception 'Otra persona ya corrigió este viaje. Vuelve a abrirlo'; end if;
  if v_cou is not null and not exists (select 1 from public.perfiles where id = v_cou and rol = 'courier' and activo) then raise exception 'El courier no es válido'; end if;
  select coalesce(array_agg(distinct x::uuid),'{}') into v_fin from jsonb_array_elements_text(coalesce(p->'guias','[]')) x;
  perform 1 from public.guias where id = any(v_fin) or id in (select guia_id from public.despacho_guias where despacho_id = d.id) order by id for update;
  select coalesce(array_agg(guia_id),'{}') into v_act from public.despacho_guias where despacho_id = d.id and activa;
  if cardinality(v_act) = 0 then raise exception 'El viaje ya terminó: no queda carga por corregir'; end if;
  v_sale := array(select unnest(v_act) except select unnest(v_fin));
  v_entra := array(select unnest(v_fin) except select guia_id from public.despacho_guias where despacho_id = d.id);
  select string_agg(numero, ', ') into v_malas from public.guias where id = any(v_entra) and (estado <> 'en_bodega' or bodega_actual_id is distinct from d.oficina_id);
  if v_malas is not null then raise exception 'No están en la bodega: %', v_malas; end if;
  if (select count(*) from public.guias where id = any(v_entra)) <> cardinality(v_entra) then raise exception 'Hay guías que no existen'; end if;

  insert into public.despacho_cambios(despacho_id, version, anterior, motivo, usuario_id) values (d.id, d.version,
    jsonb_build_object('placa',d.placa,'chofer',d.chofer,'courier_id',d.courier_id,'ayudante',d.ayudante,'provincia_destino',d.provincia_destino,'salida_en',d.salida_en,
      'costo_viaje',d.costo_viaje,'guias',(select jsonb_agg(g.numero order by g.numero) from public.despacho_guias dg join public.guias g on g.id = dg.guia_id where dg.despacho_id = d.id)),
    nullif(trim(p->>'motivo'),''), auth.uid());

  select nombre into v_bod from public.oficinas where id = d.oficina_id;
  delete from public.despacho_guias where despacho_id = d.id and guia_id = any(v_sale);
  update public.guias set estado = 'en_bodega', bodega_actual_id = d.oficina_id, courier_id = null, actualizado_en = now() where id = any(v_sale);
  perform public.registrar_evento(x, 'en_bodega', 'En bodega ' || v_bod, 'Retirada del viaje ' || d.numero) from unnest(v_sale) x;

  if cardinality(v_fin) = 0 or (cardinality(v_sale) = cardinality(v_act) and cardinality(v_entra) = 0) then
    update public.despachos set version = version + 1, anulado = not exists (select 1 from public.despacho_guias where despacho_id = d.id) where id = d.id returning * into d;
    return jsonb_build_object('numero',d.numero,'version',d.version,'anulado',d.anulado);
  end if;

  select nombre into v_prov from public.provincias where codigo = p->>'provincia_destino';
  insert into public.despacho_guias(despacho_id, guia_id) select d.id, unnest(v_entra);
  update public.despachos set version = version + 1, placa = upper(trim(p->>'placa')), chofer = trim(p->>'chofer'), courier_id = v_cou, ayudante = trim(p->>'ayudante'),
    provincia_destino = p->>'provincia_destino', costo_viaje = case when p ? 'costo_viaje' then (p->>'costo_viaje')::numeric else costo_viaje end,
    salida_en = case when nullif(p->>'salida_en','') is null then salida_en else public.hora_salida(p->>'salida_en') end where id = d.id;
  update public.guias set estado = 'en_ruta', bodega_actual_id = null, actualizado_en = now() where id = any(v_entra);
  update public.guias set courier_id = v_cou, asignada_en = now(), asignada_por = auth.uid()
    where id in (select guia_id from public.despacho_guias where despacho_id = d.id and activa);
  perform public.registrar_evento(x, 'en_ruta', 'En ruta hacia ' || v_prov, 'Placa ' || upper(p->>'placa') || ' · ' || (p->>'chofer')) from unnest(v_entra) x;
  return jsonb_build_object('numero',d.numero,'version',d.version + 1,'anulado',false);
end $$;

alter table despacho_cambios enable row level security;
revoke all on despacho_cambios from anon, authenticated;
grant select on despacho_cambios to authenticated;
create policy leer on despacho_cambios for select to authenticated using (exists (select 1 from despachos d where d.id = despacho_id));
revoke execute on function hora_salida(text), viajes(), corregir_viaje(jsonb) from public, anon, authenticated;
grant execute on function viajes(), corregir_viaje(jsonb) to authenticated;
