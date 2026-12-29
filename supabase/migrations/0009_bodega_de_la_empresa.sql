-- 0009 · La bodega es una sola y pertenece a la empresa: el bodeguero no se asigna a ninguna oficina y ve la carga de todas.
-- guias.bodega_actual_id, guias.bodega_destino_id, despachos.oficina_id y siniestros.bodega_id quedan sin uso (solo historial).
alter table perfiles drop constraint perfiles_oficina_segun_rol;
alter table perfiles add constraint oficina_del_encargado check (rol <> 'oficina' or oficina_id is not null);
update perfiles set oficina_id = null where rol = 'bodega';
alter table despachos alter column oficina_id drop not null;
alter table siniestros alter column bodega_id drop not null;
alter policy leer on despachos using (mi_rol() in ('admin','bodega'));
alter policy leer on siniestros using (puede_liquidar() or mi_rol() = 'bodega' or (mi_rol() = 'oficina' and oficina_origen_id = mi_oficina()));


-- p_bodega se conserva para no romper apps anteriores; ya no se usa
create or replace function enviar_a_bodega(p_guias uuid[], p_bodega uuid default null) returns integer language plpgsql security definer set search_path = '' as $$
declare v_malas text; v_ids uuid[];
begin
  perform public.exigir_rol('admin','oficina');
  if coalesce(cardinality(p_guias),0) = 0 then raise exception 'Marca al menos una guía'; end if;
  perform 1 from public.guias where id = any(p_guias) order by id for update;
  select string_agg(numero, ', ') into v_malas from public.guias where id = any(p_guias)
    and (estado <> 'generada' or (public.mi_rol() <> 'admin' and oficina_origen_id <> public.mi_oficina()));
  if v_malas is not null then raise exception 'Ya salieron o no son de tu oficina: %', v_malas; end if;
  select array_agg(id) into v_ids from public.guias where id = any(p_guias) and enviada_bodega_en is null;
  update public.guias set enviada_bodega_en = now(), actualizado_en = now() where id = any(v_ids);
  perform public.registrar_evento(g.id, 'generada', 'Salió de oficina ' || o.nombre || ' hacia bodega')
    from public.guias g join public.oficinas o on o.id = g.oficina_origen_id where g.id = any(v_ids);
  return coalesce(cardinality(v_ids),0);
end $$;

create or replace function por_recibir() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega');
  return coalesce((select jsonb_agg(jsonb_build_object('numero',g.numero,'oficina',o.nombre,'destino',g.ciudad_destino,'bultos',g.bultos,'fragil',g.fragil,'enviada_en',g.enviada_bodega_en) order by g.enviada_bodega_en)
    from public.guias g join public.oficinas o on o.id = g.oficina_origen_id
    where g.estado = 'generada' and g.enviada_bodega_en is not null), '[]');
end $$;

create or replace function inventario_bodega() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega');
  return coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'numero',g.numero,'destino',g.ciudad_destino,'provincia',g.provincia_destino,
      'bultos',g.bultos,'fragil',g.fragil,'descripcion',g.descripcion,'desde',g.actualizado_en,'courier',c.nombre) order by g.provincia_destino, g.actualizado_en)
    from public.guias g left join public.perfiles c on c.id = g.courier_id where g.estado = 'en_bodega'), '[]');
end $$;

create or replace function recibir_en_bodega(p_codigo text, p_ocurrio timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g public.guias;
begin
  perform public.exigir_rol('admin','bodega');
  select * into g from public.guias where id = public.buscar_guia(p_codigo) for update;
  if g.id is null then raise exception 'No existe una guía con el código %', p_codigo; end if;
  if g.estado = 'en_bodega' then
    return jsonb_build_object('numero',g.numero,'repetida',true);
  end if;
  if p_ocurrio < now() - interval '2 minutes' and exists (select 1 from public.guia_eventos where guia_id = g.id and ocurrio_en > p_ocurrio) then
    return jsonb_build_object('numero',g.numero,'repetida',true,'atrasada',true);
  end if;
  if g.estado in ('entregada','anulada') then raise exception 'La guía % ya está %', g.numero, g.estado; end if;
  -- si vuelve de ruta queda libre: el bodeguero asigna courier otra vez
  update public.guias set estado = 'en_bodega', actualizado_en = now(),
    courier_id = case when estado in ('en_ruta','novedad') then null else courier_id end where id = g.id;
  update public.despacho_guias set activa = false where guia_id = g.id and activa;
  perform public.registrar_evento(g.id, 'en_bodega', 'En bodega', null, p_ocurrio);
  return jsonb_build_object('numero',g.numero,'repetida',false);
end $$;

create or replace function despachar(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_ids uuid[]; v_malas text; v_prov text; v_cou uuid := (p->>'courier_id')::uuid; v_num bigint;
begin
  perform public.exigir_rol('admin','bodega');
  select numero into v_num from public.despachos where id = v_id;
  if found then return jsonb_build_object('despacho_id',v_id,'numero',v_num,'repetido',true); end if;
  select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(p->'guias') x;
  if v_ids is null then raise exception 'Escanea al menos una guía'; end if;
  perform 1 from public.guias where id = any(v_ids) order by id for update;
  select string_agg(numero, ', ') into v_malas from public.guias
   where id = any(v_ids) and estado <> 'en_bodega';
  if v_malas is not null then raise exception 'No están en bodega: %', v_malas; end if;
  if (select count(*) from public.guias where id = any(v_ids)) <> cardinality(v_ids) then raise exception 'Hay guías que no existen'; end if;
  if v_cou is not null and not exists (select 1 from public.perfiles where id = v_cou and rol = 'courier' and activo) then
    raise exception 'El courier no es válido';
  end if;
  select nombre into v_prov from public.provincias where codigo = p->>'provincia_destino';
  insert into public.despachos(id, provincia_destino, placa, chofer, courier_id, ayudante, costo_viaje, creado_por, salida_en)
    values (v_id, p->>'provincia_destino', upper(trim(p->>'placa')), trim(p->>'chofer'), v_cou, trim(p->>'ayudante'),
            (p->>'costo_viaje')::numeric, auth.uid(), public.hora_salida(p->>'salida_en')) returning numero into v_num;
  insert into public.despacho_guias(despacho_id, guia_id) select v_id, unnest(v_ids);
  update public.guias set estado = 'en_ruta', actualizado_en = now(), courier_id = coalesce(v_cou, courier_id),
    asignada_en = case when v_cou is null then asignada_en else now() end, asignada_por = case when v_cou is null then asignada_por else auth.uid() end where id = any(v_ids);
  perform public.registrar_evento(x, 'en_ruta', 'En ruta hacia ' || v_prov, 'Placa ' || upper(p->>'placa') || ' · ' || (p->>'chofer')) from unnest(v_ids) x;
  return jsonb_build_object('despacho_id',v_id,'numero',v_num,'guias',cardinality(v_ids),'repetido',false);
end $$;

create or replace function viajes() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega');
  return coalesce((select jsonb_agg(v order by v->>'salida_en' desc) from (
    select jsonb_build_object('id',d.id,'numero',d.numero,'version',d.version,'anulado',d.anulado,'salida_en',d.salida_en,'placa',d.placa,'chofer',d.chofer,
      'courier_id',d.courier_id,'courier',c.nombre,'ayudante',d.ayudante,'costo_viaje',d.costo_viaje,
      'provincia_destino',d.provincia_destino,'destino',p.nombre,'despacho',u.nombre,
      'guias', coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'numero',g.numero,'estado',g.estado,'activa',dg.activa,'destinatario',g.destinatario_nombre,
          'telefono',g.destinatario_telefono,'ciudad',g.ciudad_destino,'direccion',g.direccion_destino,'descripcion',g.descripcion,'bultos',g.bultos,'peso_kg',g.peso_kg,
          'fragil',g.fragil,'por_cobrar',case when g.condicion = 'al_cobro' then g.total - g.pagado else 0 end) order by g.ciudad_destino, g.numero)
        from public.despacho_guias dg join public.guias g on g.id = dg.guia_id where dg.despacho_id = d.id),'[]')) v
    from public.despachos d join public.provincias p on p.codigo = d.provincia_destino
      left join public.perfiles c on c.id = d.courier_id left join public.perfiles u on u.id = d.creado_por
    order by d.salida_en desc limit 60) x), '[]');
end $$;

create or replace function corregir_viaje(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.despachos; v_cou uuid := (p->>'courier_id')::uuid; v_fin uuid[]; v_act uuid[]; v_sale uuid[]; v_entra uuid[]; v_malas text; v_prov text;
begin
  perform public.exigir_rol('admin','bodega');
  select * into d from public.despachos where id = (p->>'id')::uuid for update;
  if d.id is null then raise exception 'Este viaje no existe'; end if;
  if d.anulado then raise exception 'Este viaje está anulado'; end if;
  if d.version <> (p->>'version')::int then raise exception 'Otra persona ya corrigió este viaje. Vuelve a abrirlo'; end if;
  if v_cou is not null and not exists (select 1 from public.perfiles where id = v_cou and rol = 'courier' and activo) then raise exception 'El courier no es válido'; end if;
  select coalesce(array_agg(distinct x::uuid),'{}') into v_fin from jsonb_array_elements_text(coalesce(p->'guias','[]')) x;
  perform 1 from public.guias where id = any(v_fin) or id in (select guia_id from public.despacho_guias where despacho_id = d.id) order by id for update;
  select coalesce(array_agg(guia_id),'{}') into v_act from public.despacho_guias where despacho_id = d.id and activa;
  if cardinality(v_act) = 0 then raise exception 'El viaje ya terminó: no queda carga por corregir'; end if;
  v_sale := array(select unnest(v_act) except select unnest(v_fin));
  v_entra := array(select unnest(v_fin) except select guia_id from public.despacho_guias where despacho_id = d.id);
  select string_agg(numero, ', ') into v_malas from public.guias where id = any(v_entra) and estado <> 'en_bodega';
  if v_malas is not null then raise exception 'No están en la bodega: %', v_malas; end if;
  if (select count(*) from public.guias where id = any(v_entra)) <> cardinality(v_entra) then raise exception 'Hay guías que no existen'; end if;

  insert into public.despacho_cambios(despacho_id, version, anterior, motivo, usuario_id) values (d.id, d.version,
    jsonb_build_object('placa',d.placa,'chofer',d.chofer,'courier_id',d.courier_id,'ayudante',d.ayudante,'provincia_destino',d.provincia_destino,'salida_en',d.salida_en,
      'costo_viaje',d.costo_viaje,'guias',(select jsonb_agg(g.numero order by g.numero) from public.despacho_guias dg join public.guias g on g.id = dg.guia_id where dg.despacho_id = d.id)),
    nullif(trim(p->>'motivo'),''), auth.uid());

  delete from public.despacho_guias where despacho_id = d.id and guia_id = any(v_sale);
  update public.guias set estado = 'en_bodega', courier_id = null, actualizado_en = now() where id = any(v_sale);
  perform public.registrar_evento(x, 'en_bodega', 'En bodega', 'Retirada del viaje ' || d.numero) from unnest(v_sale) x;

  if cardinality(v_fin) = 0 or (cardinality(v_sale) = cardinality(v_act) and cardinality(v_entra) = 0) then
    update public.despachos set version = version + 1, anulado = not exists (select 1 from public.despacho_guias where despacho_id = d.id) where id = d.id returning * into d;
    return jsonb_build_object('numero',d.numero,'version',d.version,'anulado',d.anulado);
  end if;

  select nombre into v_prov from public.provincias where codigo = p->>'provincia_destino';
  insert into public.despacho_guias(despacho_id, guia_id) select d.id, unnest(v_entra);
  update public.despachos set version = version + 1, placa = upper(trim(p->>'placa')), chofer = trim(p->>'chofer'), courier_id = v_cou, ayudante = trim(p->>'ayudante'),
    provincia_destino = p->>'provincia_destino', costo_viaje = case when p ? 'costo_viaje' then (p->>'costo_viaje')::numeric else costo_viaje end,
    salida_en = case when nullif(p->>'salida_en','') is null then salida_en else public.hora_salida(p->>'salida_en') end where id = d.id;
  update public.guias set estado = 'en_ruta', actualizado_en = now() where id = any(v_entra);
  update public.guias set courier_id = v_cou, asignada_en = now(), asignada_por = auth.uid()
    where id in (select guia_id from public.despacho_guias where despacho_id = d.id and activa);
  perform public.registrar_evento(x, 'en_ruta', 'En ruta hacia ' || v_prov, 'Placa ' || upper(p->>'placa') || ' · ' || (p->>'chofer')) from unnest(v_entra) x;
  return jsonb_build_object('numero',d.numero,'version',d.version + 1,'anulado',false);
end $$;

create or replace function reportar_siniestro(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; g public.guias; v_num bigint; v_fotos text[]; v_b int := coalesce((p->>'bultos_afectados')::int, 1);
begin
  perform public.exigir_rol('bodega');
  select numero into v_num from public.siniestros where id = v_id and reportado_por = auth.uid();
  if found then return jsonb_build_object('numero',v_num,'repetido',true); end if;
  select * into g from public.guias where id = public.buscar_guia(p->>'codigo');
  if g.id is null then raise exception 'No existe una guía con el código %', p->>'codigo'; end if;
  if g.estado = 'anulada' then raise exception 'La guía % está anulada', g.numero; end if;
  if v_b < 1 or v_b > g.bultos then raise exception 'La guía % tiene % bultos', g.numero, g.bultos; end if;
  if not coalesce(p->'fotos' ? 'guia', false) then raise exception 'Falta la foto de la guía'; end if;
  select array_agg(auth.uid() || '/' || v_id || '/' || f || '.jpg' order by f = 'guia' desc, f) into v_fotos
    from (select distinct f from jsonb_array_elements_text(p->'fotos') f where f in ('guia','dano1','dano2','dano3')) x;
  if (select count(*) from storage.objects where bucket_id = 'siniestros' and name = any(v_fotos)) <> cardinality(v_fotos) then raise exception 'Falta una foto del reporte'; end if;
  insert into public.siniestros(id, guia_id, oficina_origen_id, tipo, bultos_afectados, detalle, fotos, reportado_por, ocurrio_en)
    values (v_id, g.id, g.oficina_origen_id, p->>'tipo', v_b, nullif(trim(p->>'detalle'),''), v_fotos, auth.uid(), least(coalesce((p->>'ocurrio')::timestamptz, now()), now()))
    returning numero into v_num;
  return jsonb_build_object('numero',v_num,'guia',g.numero,'repetido',false);
end $$;

create or replace function siniestros_visibles(p_guia text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rol public.rol_usuario := public.mi_rol(); v_of uuid := public.mi_oficina(); v_todo boolean := coalesce(public.puede_liquidar(), false) or v_rol = 'bodega';
begin
  perform public.exigir_rol('admin','oficina','bodega');
  return coalesce((select jsonb_agg(x.s order by x.pend desc, x.creado_en desc) from (
    select s.creado_en, s.estado = 'reportado' pend, jsonb_build_object('id',s.id,'numero',s.numero,'guia',g.numero,'estado',s.estado,'tipo',s.tipo,'bultos_afectados',s.bultos_afectados,'bultos',g.bultos,
      'detalle',s.detalle,'fotos',s.fotos,'en',s.ocurrio_en,'reporto',r.nombre,'origen',o.nombre,'contenido',g.descripcion,'fragil',g.fragil,'estado_guia',g.estado,
      'destinatario',g.destinatario_nombre,'ciudad',g.ciudad_destino,'remitente',case when v_rol <> 'bodega' then c.razon_social end,'remitente_telefono',case when v_rol <> 'bodega' then c.telefono end,
      'valor_declarado',case when v_rol <> 'bodega' then g.valor_declarado end,'resolucion',s.resolucion,'verifico',v.nombre,'verificado_en',s.verificado_en) s
    from public.siniestros s join public.guias g on g.id = s.guia_id join public.oficinas o on o.id = s.oficina_origen_id
      join public.clientes c on c.id = g.remitente_id join public.perfiles r on r.id = s.reportado_por left join public.perfiles v on v.id = s.verificado_por
    where (v_todo or (v_rol = 'oficina' and s.oficina_origen_id = v_of)) and (p_guia is null or g.numero = p_guia)
    order by s.estado = 'reportado' desc, s.creado_en desc limit 200) x), '[]');
end $$;
