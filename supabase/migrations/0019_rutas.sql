-- 0019 · Planificador de rutas: ubicación de entregas y oficinas, orden de paradas y avance de cada camión.
alter table oficinas add column lat double precision check (lat between -90 and 90), add column lng double precision check (lng between -180 and 180);
alter table guias add column destino_aprox boolean not null default false;      -- ubicación buscada por dirección, sin confirmar en el mapa
alter table despacho_guias add column orden smallint, add column llegada timestamptz;
alter table despachos add column distancia_km numeric(8,1) check (distancia_km >= 0), add column fin_estimado timestamptz;

-- carga en bodega con su ubicación. «sugerida»: donde ya se entregó antes a esa persona en esa misma dirección
create function rutas_entregas() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega');
  return jsonb_build_object(
    'oficinas',coalesce((select jsonb_agg(jsonb_build_object('id',id,'nombre',nombre,'ciudad',ciudad,'direccion',direccion,'lat',lat,'lng',lng) order by es_matriz desc, nombre) from public.oficinas where activa),'[]'),
    'entregas',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'numero',g.numero,'destinatario',g.destinatario_nombre,'direccion',g.direccion_destino,'referencia',g.referencia_destino,'ciudad',g.ciudad_destino,
        'provincia',g.provincia_destino,'provincia_nombre',p.nombre,'bultos',g.bultos,'peso_kg',g.peso_kg,'fragil',g.fragil,'descripcion',g.descripcion,'lat',g.destino_lat,'lng',g.destino_lng,'aprox',g.destino_aprox,
        'sugerida',(select jsonb_build_object('lat',e.lat,'lng',e.lng) from public.entregas e join public.guias a on a.id = e.guia_id
           where a.destinatario_id = g.destinatario_id and lower(trim(a.direccion_destino)) = lower(trim(g.direccion_destino)) and lower(trim(a.ciudad_destino)) = lower(trim(g.ciudad_destino)) and e.lat is not null order by e.entregado_en desc limit 1))
        order by g.provincia_destino, g.ciudad_destino, g.numero)
      from public.guias g join public.provincias p on p.codigo = g.provincia_destino where g.estado = 'en_bodega'),'[]'));
end $$;

create function ubicar_punto(p_tipo text, p_id uuid, p_lat double precision, p_lng double precision, p_aprox boolean default false) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega');
  if p_lat is null or p_lng is null or p_lat not between -5.2 and 1.8 or p_lng not between -92.1 and -75 then raise exception 'El punto está fuera de Ecuador'; end if;
  if p_tipo = 'oficina' then update public.oficinas set lat = p_lat, lng = p_lng where id = p_id;
  elsif p_tipo = 'guia' then update public.guias set destino_lat = p_lat, destino_lng = p_lng, destino_aprox = coalesce(p_aprox,false) where id = p_id and estado in ('generada','en_bodega','en_ruta','novedad');
  else raise exception 'Tipo no válido'; end if;
  if not found then raise exception 'No se encontró o ya fue entregada'; end if;
end $$;

-- lo mismo que despachar, más: distancia_km, fin_estimado, paradas[{guia_id, llegada, lat, lng}] en el orden de la ruta
create function despachar_ruta(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_id uuid := (p->>'id')::uuid;
begin
  perform public.exigir_rol('admin','bodega');
  r := public.despachar(p || jsonb_build_object('guias',(select jsonb_agg(x->'guia_id') from jsonb_array_elements(p->'paradas') x)));
  if (r->>'repetido')::boolean then return r; end if;
  update public.despacho_guias dg set orden = x.n, llegada = (x.j->>'llegada')::timestamptz from jsonb_array_elements(p->'paradas') with ordinality x(j,n) where dg.despacho_id = v_id and dg.guia_id = (x.j->>'guia_id')::uuid;
  update public.guias g set destino_lat = (x->>'lat')::double precision, destino_lng = (x->>'lng')::double precision from jsonb_array_elements(p->'paradas') x where g.id = (x->>'guia_id')::uuid and g.destino_lat is null and x->>'lat' is not null and x->>'lng' is not null;
  update public.despachos set distancia_km = (p->>'distancia_km')::numeric, fin_estimado = (p->>'fin_estimado')::timestamptz where id = v_id;
  return r;
end $$;

-- avance: viajes con carga pendiente o que salieron hoy
create function rutas_avance() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega');
  return coalesce((select jsonb_agg(jsonb_build_object('numero',d.numero,'placa',d.placa,'chofer',d.chofer,'courier',c.nombre,'salida_en',d.salida_en,'distancia_km',d.distancia_km,'fin_estimado',d.fin_estimado,
      'paradas',(select jsonb_agg(jsonb_build_object('numero',g.numero,'destinatario',g.destinatario_nombre,'direccion',g.direccion_destino,'ciudad',g.ciudad_destino,'bultos',g.bultos,'estado',g.estado,
          'llegada',dg.llegada,'aprox',g.destino_aprox and e.lat is null,'lat',coalesce(e.lat,g.destino_lat),'lng',coalesce(e.lng,g.destino_lng),'entregada_en',e.entregado_en) order by dg.orden nulls last, g.ciudad_destino, g.numero)
        from public.despacho_guias dg join public.guias g on g.id = dg.guia_id left join public.entregas e on e.guia_id = g.id where dg.despacho_id = d.id)) order by d.salida_en desc)
    from public.despachos d left join public.perfiles c on c.id = d.courier_id
    where not d.anulado and exists (select 1 from public.despacho_guias x where x.despacho_id = d.id)
      and (exists (select 1 from public.despacho_guias x where x.despacho_id = d.id and x.activa) or (d.salida_en at time zone 'America/Guayaquil')::date = public.hoy_ec())), '[]');
end $$;

create or replace function camiones_viaje() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega');
  return coalesce((select jsonb_agg(jsonb_build_object('placa',placa,'chofer',chofer,'capacidad_kg',round(capacidad_tn * 1000)) order by placa) from public.camiones where activo), '[]');
end $$;

-- el courier y el manifiesto siguen el orden de la ruta. Al courier no se le da un punto sin confirmar: lo llevaría a otro lugar
do $$
declare v text; f text;
  procedure_error constant text := 'La función no tiene el texto esperado: ';
begin
  v := pg_get_functiondef('public.mis_entregas()'::regprocedure);
  if position('''lat'',g.destino_lat,''lng'',g.destino_lng,' in v) = 0 or position('order by g.ciudad_destino, g.numero)' in v) = 0 or position('from public.guias g where g.courier_id = auth.uid()' in v) = 0 then raise exception '%mis_entregas', procedure_error; end if;
  v := replace(v, '''lat'',g.destino_lat,''lng'',g.destino_lng,', '''lat'',case when not g.destino_aprox then g.destino_lat end,''lng'',case when not g.destino_aprox then g.destino_lng end,''orden'',r.orden,''llegada'',r.llegada,');
  v := replace(v, 'order by g.ciudad_destino, g.numero)', 'order by r.salida_en nulls last, r.orden nulls last, g.ciudad_destino, g.numero)');
  v := replace(v, 'from public.guias g where g.courier_id = auth.uid()', 'from public.guias g left join lateral (select dg.orden, dg.llegada, d.salida_en from public.despacho_guias dg join public.despachos d on d.id = dg.despacho_id where dg.guia_id = g.id and dg.activa) r on true where g.courier_id = auth.uid()');
  execute v;
  v := pg_get_functiondef('public.viajes()'::regprocedure); f := 'order by g.ciudad_destino, g.numero)';
  if position(f in v) = 0 then raise exception '%viajes', procedure_error; end if;
  execute replace(v, f, 'order by dg.orden nulls last, g.ciudad_destino, g.numero)');
end $$;

revoke execute on function rutas_entregas(), ubicar_punto(text,uuid,double precision,double precision,boolean), despachar_ruta(jsonb), rutas_avance() from public, anon, authenticated;
grant execute on function rutas_entregas(), ubicar_punto(text,uuid,double precision,double precision,boolean), despachar_ruta(jsonb), rutas_avance() to authenticated;
