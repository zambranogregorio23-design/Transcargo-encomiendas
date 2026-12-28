-- 0005 · La oficina da salida hacia bodega; el bodeguero clasifica y asigna carro y courier. Gerencia puede reasignar.
alter table guias add column bodega_destino_id uuid references oficinas, add column enviada_bodega_en timestamptz;
create index on guias (bodega_destino_id) where estado = 'generada' and enviada_bodega_en is not null;

create function enviar_a_bodega(p_guias uuid[], p_bodega uuid) returns integer language plpgsql security definer set search_path = '' as $$
declare v_bod public.oficinas; v_malas text; v_ids uuid[];
begin
  perform public.exigir_rol('admin','oficina');
  if coalesce(cardinality(p_guias),0) = 0 then raise exception 'Marca al menos una guía'; end if;
  select * into v_bod from public.oficinas where id = p_bodega and activa;
  if v_bod.id is null then raise exception 'Elige la bodega que recibe'; end if;
  perform 1 from public.guias where id = any(p_guias) order by id for update;
  select string_agg(numero, ', ') into v_malas from public.guias where id = any(p_guias)
    and (estado <> 'generada' or (public.mi_rol() <> 'admin' and oficina_origen_id <> public.mi_oficina()));
  if v_malas is not null then raise exception 'Ya salieron o no son de tu oficina: %', v_malas; end if;
  select array_agg(id) into v_ids from public.guias where id = any(p_guias) and (enviada_bodega_en is null or bodega_destino_id is distinct from p_bodega);
  update public.guias set bodega_destino_id = p_bodega, enviada_bodega_en = now(), actualizado_en = now() where id = any(v_ids);
  perform public.registrar_evento(g.id, 'generada', 'Salió de oficina ' || o.nombre || ' hacia bodega ' || v_bod.nombre)
    from public.guias g join public.oficinas o on o.id = g.oficina_origen_id where g.id = any(v_ids);
  return coalesce(cardinality(v_ids),0);
end $$;

create function por_recibir() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega');
  return coalesce((select jsonb_agg(jsonb_build_object('numero',g.numero,'oficina',o.nombre,'destino',g.ciudad_destino,'bultos',g.bultos,'fragil',g.fragil,'enviada_en',g.enviada_bodega_en) order by g.enviada_bodega_en)
    from public.guias g join public.oficinas o on o.id = g.oficina_origen_id
    where g.estado = 'generada' and g.enviada_bodega_en is not null and g.bodega_destino_id = public.mi_oficina()), '[]');
end $$;

create or replace function recibir_en_bodega(p_codigo text, p_ocurrio timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g public.guias; v_of public.oficinas;
begin
  perform public.exigir_rol('admin','bodega');
  select * into v_of from public.oficinas where id = public.mi_oficina();
  if v_of.id is null then raise exception 'Tu usuario no tiene bodega asignada'; end if;
  select * into g from public.guias where id = public.buscar_guia(p_codigo) for update;
  if g.id is null then raise exception 'No existe una guía con el código %', p_codigo; end if;
  if g.estado = 'en_bodega' and g.bodega_actual_id = v_of.id then
    return jsonb_build_object('numero',g.numero,'repetida',true);
  end if;
  if p_ocurrio < now() - interval '2 minutes' and exists (select 1 from public.guia_eventos where guia_id = g.id and ocurrio_en > p_ocurrio) then
    return jsonb_build_object('numero',g.numero,'repetida',true,'atrasada',true);
  end if;
  if g.estado in ('entregada','anulada') then raise exception 'La guía % ya está %', g.numero, g.estado; end if;
  -- si vuelve de ruta queda libre: el bodeguero asigna courier otra vez
  update public.guias set estado = 'en_bodega', bodega_actual_id = v_of.id, actualizado_en = now(),
    courier_id = case when estado in ('en_ruta','novedad') then null else courier_id end where id = g.id;
  update public.despacho_guias set activa = false where guia_id = g.id and activa;
  perform public.registrar_evento(g.id, 'en_bodega', 'En bodega ' || v_of.ciudad, null, p_ocurrio);
  return jsonb_build_object('numero',g.numero,'repetida',false);
end $$;

create or replace function despachar(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_ids uuid[]; v_malas text; v_prov text; v_of uuid := public.mi_oficina(); v_cou uuid := (p->>'courier_id')::uuid;
begin
  perform public.exigir_rol('admin','bodega');
  if exists (select 1 from public.despachos where id = v_id) then return jsonb_build_object('despacho_id',v_id,'repetido',true); end if;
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
  insert into public.despachos(id, oficina_id, provincia_destino, placa, chofer, courier_id, ayudante, costo_viaje, creado_por)
    values (v_id, v_of, p->>'provincia_destino', upper(trim(p->>'placa')), trim(p->>'chofer'), v_cou, trim(p->>'ayudante'),
            (p->>'costo_viaje')::numeric, auth.uid());
  insert into public.despacho_guias(despacho_id, guia_id) select v_id, unnest(v_ids);
  update public.guias set estado = 'en_ruta', bodega_actual_id = null, actualizado_en = now(), courier_id = coalesce(v_cou, courier_id),
    asignada_en = case when v_cou is null then asignada_en else now() end, asignada_por = case when v_cou is null then asignada_por else auth.uid() end where id = any(v_ids);
  perform public.registrar_evento(x, 'en_ruta', 'En ruta hacia ' || v_prov, 'Placa ' || upper(p->>'placa') || ' · ' || (p->>'chofer')) from unnest(v_ids) x;
  return jsonb_build_object('despacho_id',v_id,'guias',cardinality(v_ids),'repetido',false);
end $$;

revoke execute on function enviar_a_bodega(uuid[],uuid), por_recibir() from public, anon, authenticated;
grant execute on function enviar_a_bodega(uuid[],uuid), por_recibir() to authenticated;
