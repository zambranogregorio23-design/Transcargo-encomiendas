-- 0002 · Reglas de negocio. La app nunca escribe tablas críticas: llama a estas funciones.

create function hoy_ec() returns date language sql stable set search_path = '' as
$$ select (now() at time zone 'America/Guayaquil')::date $$;

create function mi_rol() returns public.rol_usuario language sql stable security definer set search_path = '' as
$$ select rol from public.perfiles where id = auth.uid() and activo $$;

create function mi_oficina() returns uuid language sql stable security definer set search_path = '' as
$$ select oficina_id from public.perfiles where id = auth.uid() and activo $$;

create function exigir_rol(variadic p_roles public.rol_usuario[]) returns void language plpgsql stable set search_path = '' as $$
begin
  if public.mi_rol() is null or not (public.mi_rol() = any(p_roles)) then
    raise exception 'No tienes permiso para esta acción' using errcode = '42501';
  end if;
end $$;

-- Dígito verificador módulo 11 del SRI (pesos 2..7 de derecha a izquierda)
create function modulo11(p text) returns int language plpgsql immutable set search_path = '' as $$
declare s int := 0; w int := 2; r int;
begin
  for i in reverse length(p)..1 loop
    s := s + substr(p,i,1)::int * w;  w := case w when 7 then 2 else w + 1 end;
  end loop;
  r := 11 - (s % 11);
  return case r when 11 then 0 when 10 then 1 else r end;
end $$;

-- 8 fecha + 2 tipo + 13 RUC + 1 ambiente + 6 serie + 9 secuencial + 8 código + 1 emisión + 1 verificador = 49
create function generar_clave_acceso(p_fecha date, p_tipo text, p_ruc text, p_ambiente int, p_serie text, p_secuencial text, p_codigo text)
returns text language plpgsql immutable set search_path = '' as $$
declare b text := to_char(p_fecha,'DDMMYYYY') || p_tipo || p_ruc || p_ambiente || p_serie || p_secuencial || p_codigo || '1';
begin
  if b !~ '^\d{48}$' then raise exception 'Datos inválidos para la clave de acceso'; end if;
  return b || public.modulo11(b);
end $$;

-- Número de guía: oficina + secuencia + 3 dígitos al azar, para que no se puedan recorrer en orden
create function siguiente_numero_guia(p_oficina uuid) returns text language plpgsql set search_path = '' as $$
declare v record;
begin
  update public.oficinas set sec_guia = sec_guia + 1 where id = p_oficina returning codigo, sec_guia into v;
  return v.codigo || lpad(v.sec_guia::text,6,'0') || lpad(floor(random()*1000)::int::text,3,'0');
end $$;

-- Acepta número de guía, n.º de factura (con o sin guiones) o clave de acceso
create function buscar_guia(p_codigo text) returns uuid language sql stable set search_path = '' as $$
  with c as (select upper(regexp_replace(coalesce(p_codigo,''),'[^0-9A-Za-z]','','g')) v)
  select id from (
    select g.id, g.creado_en from public.guias g, c where g.numero = c.v
    union all
    select g.id, g.creado_en from public.facturas f join public.guias g on g.factura_id = f.id, c
     where (length(c.v) = 15 and f.establecimiento = substr(c.v,1,3) and f.punto_emision = substr(c.v,4,3) and f.secuencial = substr(c.v,7))
        or (length(c.v) = 49 and f.clave_acceso = c.v)
  ) x order by creado_en desc limit 1
$$;

create function registrar_evento(p_guia uuid, p_estado public.estado_guia, p_detalle text, p_nota text default null,
  p_ocurrio timestamptz default null, p_lat double precision default null, p_lng double precision default null)
returns void language sql set search_path = '' as $$
  insert into public.guia_eventos(guia_id, estado, detalle, nota_interna, oficina_id, usuario_id, lat, lng, ocurrio_en)
  values (p_guia, p_estado, p_detalle, p_nota, public.mi_oficina(), auth.uid(), p_lat, p_lng, least(coalesce(p_ocurrio, now()), now()));
$$;

create function saldo_cliente(p_cliente uuid) returns numeric language sql stable set search_path = '' as $$
  select coalesce(sum(total - pagado),0) from public.guias
  where pagador_id = p_cliente and condicion = 'credito' and estado <> 'anulada'
$$;

-- ═════════ PÚBLICO: única función para visitantes sin cuenta ═════════
create function rastrear_guia(p_codigo text) returns jsonb language sql stable security definer set search_path = '' as $$
  with r as (select * from public.recolecciones where codigo = upper(regexp_replace(coalesce(p_codigo,''),'[^0-9A-Za-z]','','g')))
  select jsonb_build_object(
    'numero', g.numero, 'estado', g.estado, 'bultos', g.bultos, 'fragil', g.fragil,
    'origen', o.ciudad, 'destino', g.ciudad_destino, 'provincia_destino', p.nombre,
    'actualizado_en', g.actualizado_en,
    'recoleccion', exists (select 1 from public.recolecciones x where x.guia_id = g.id),
    'eventos', (select jsonb_agg(jsonb_build_object('estado',e.estado,'detalle',e.detalle,'en',e.ocurrio_en) order by e.ocurrio_en, e.id)
                from public.guia_eventos e where e.guia_id = g.id),
    'entrega', (select jsonb_build_object('en', d.entregado_en,
                 -- solo iniciales: "María Vera" → "M. V."
                 'recibio', (select string_agg(upper(left(w,1)) || '.', ' ') from regexp_split_to_table(trim(d.recibe_nombre),'\s+') w),
                 'fotos', (select count(*) from public.entrega_fotos f where f.entrega_id = d.id))
                from public.entregas d where d.guia_id = g.id))
  from public.guias g join public.oficinas o on o.id = g.oficina_origen_id join public.provincias p on p.codigo = g.provincia_destino
  where g.id = coalesce((select guia_id from r), public.buscar_guia(p_codigo))
  union all                                            -- recolección que aún no tiene guía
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

-- ═════════ OFICINA: crear guía + factura en una sola transacción ═════════
create function crear_guia(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (p->>'id')::uuid;  v_of public.oficinas;  v_emp public.empresa;  v_pto public.puntos_emision;
  v_pag public.clientes;  v_des public.clientes;  v_cond public.condicion_pago := (p->>'condicion')::public.condicion_pago;
  v_num text;  v_sec bigint;  v_fac uuid;  v_total numeric := 0;  v_sin numeric := 0;  v_iva numeric := 0;  v_dsc numeric := 0;
  v_rec public.recolecciones;  v_forma public.forma_pago;
begin
  perform public.exigir_rol('admin','oficina');
  if exists (select 1 from public.guias where id = v_id) then            -- reintento por mala señal
    return (select jsonb_build_object('guia_id',id,'numero',numero,'factura_id',factura_id,'repetida',true) from public.guias where id = v_id);
  end if;
  select * into v_of from public.oficinas
   where id = case when public.mi_rol() = 'admin' then coalesce((p->>'oficina_id')::uuid, public.mi_oficina()) else public.mi_oficina() end;
  if v_of.id is null then raise exception 'Selecciona la oficina de origen'; end if;
  select * into v_des from public.clientes where id = (p->>'destinatario_id')::uuid;
  select * into v_pag from public.clientes where id = (p->>'pagador_id')::uuid for update;   -- bloquea el cupo
  if p->>'recoleccion_id' is not null then
    select * into v_rec from public.recolecciones where id = (p->>'recoleccion_id')::uuid for update;
    if v_rec.id is null or v_rec.estado <> 'recolectada' or v_rec.oficina_id <> v_of.id then raise exception 'La recolección no está lista para generar guía'; end if;
    if v_rec.cliente_id is distinct from (p->>'remitente_id')::uuid then raise exception 'El remitente debe ser el cliente de la recolección'; end if;
  end if;
  if v_pag.id is null or v_des.id is null then raise exception 'Faltan los datos de remitente o destinatario'; end if;
  if v_pag.id not in ((p->>'remitente_id')::uuid, v_des.id) then raise exception 'Paga el remitente o el destinatario'; end if;

  -- los totales se calculan aquí; no se confía en los que envíe el navegador
  create temp table if not exists _lineas(linea int, servicio text, descripcion text, cantidad numeric, precio numeric, descuento numeric,
    iva_codigo text, iva_tarifa numeric, base numeric, iva numeric) on commit drop;
  delete from pg_temp._lineas;
  insert into pg_temp._lineas
    select d.ord, s.codigo, coalesce(nullif(d.j->>'descripcion',''), s.nombre), (d.j->>'cantidad')::numeric, round((d.j->>'precio')::numeric,2),
           round(coalesce((d.j->>'descuento')::numeric,0),2), s.iva_codigo, s.iva_tarifa,
           round((d.j->>'cantidad')::numeric * round((d.j->>'precio')::numeric,2),2) - round(coalesce((d.j->>'descuento')::numeric,0),2), 0
      from jsonb_array_elements(p->'detalles') with ordinality d(j,ord) join public.servicios s on s.codigo = d.j->>'servicio' and s.activo;
  if (select count(*) from pg_temp._lineas) <> jsonb_array_length(p->'detalles') then raise exception 'Hay un servicio que no existe'; end if;
  if exists (select 1 from pg_temp._lineas where base < 0) then raise exception 'El descuento supera el valor'; end if;
  update pg_temp._lineas set iva = round(base * iva_tarifa / 100, 2);
  -- el IVA se redondea por tarifa, igual que totalConImpuestos en el XML
  select sum(base), sum(descuento) into v_sin, v_dsc from pg_temp._lineas;
  select sum(round(b * t / 100, 2)) into v_iva from (select sum(base) b, iva_tarifa t from pg_temp._lineas group by iva_codigo, iva_tarifa) x;
  v_total := v_sin + v_iva;
  if v_total is null or v_total <= 0 then raise exception 'El valor del envío debe ser mayor a cero'; end if;

  if v_cond = 'credito' then
    if not v_pag.credito_aprobado then raise exception '% no tiene crédito aprobado', v_pag.razon_social; end if;
    if public.saldo_cliente(v_pag.id) + v_total > v_pag.cupo_credito then
      raise exception 'Supera el cupo: disponible $%', v_pag.cupo_credito - public.saldo_cliente(v_pag.id);
    end if;
  end if;

  if coalesce((p->>'facturar')::boolean, true) then
    select * into v_emp from public.empresa where id = 1;
    if v_emp.id is null then raise exception 'Configura los datos tributarios de la empresa'; end if;
    if v_pag.tipo_identificacion = '07' and v_total > v_emp.tope_consumidor_final then
      raise exception 'Sobre $% se debe identificar al comprador', v_emp.tope_consumidor_final;
    end if;
    select * into v_pto from public.puntos_emision
     where oficina_id = v_of.id and activo and (p->>'punto_id' is null or id = (p->>'punto_id')::uuid) order by codigo limit 1;
    if v_pto.id is null then raise exception 'La oficina no tiene punto de emisión activo'; end if;
    insert into public.secuenciales values (v_pto.id,'01',v_emp.ambiente,1)
      on conflict (punto_id,tipo,ambiente) do update set ultimo = public.secuenciales.ultimo + 1 returning ultimo into v_sec;
    insert into public.facturas(oficina_id, punto_id, ambiente, establecimiento, punto_emision, secuencial, clave_acceso, fecha_emision,
      cliente_id, comprador_tipo, comprador_identificacion, comprador_razon_social, comprador_direccion, comprador_correo,
      total_sin_impuestos, total_descuento, total_iva, importe_total, forma_pago_sri, plazo_dias, estado_sri, creado_por)
    values (v_of.id, v_pto.id, v_emp.ambiente, v_of.establecimiento, v_pto.codigo, lpad(v_sec::text,9,'0'),
      public.generar_clave_acceso(public.hoy_ec(),'01',v_emp.ruc,v_emp.ambiente,v_of.establecimiento||v_pto.codigo,lpad(v_sec::text,9,'0'),
        lpad(floor(random()*100000000)::bigint::text,8,'0')),
      public.hoy_ec(), v_pag.id, v_pag.tipo_identificacion, v_pag.identificacion, v_pag.razon_social, v_pag.direccion, v_pag.correo,
      v_sin, v_dsc, v_iva, v_total,
      case when v_cond = 'pagada' then case p->>'forma_pago' when 'transferencia' then '20' when 'tarjeta' then '19' else '01' end
           when v_cond = 'credito' then '20' else '01' end,
      case when v_cond = 'credito' then v_pag.dias_credito else 0 end,
      case when v_emp.emision_activa then 'pendiente' else 'borrador' end::public.estado_sri, auth.uid())
    returning id into v_fac;
    insert into public.factura_detalles
      select v_fac, linea, servicio, descripcion, cantidad, precio, descuento, iva_codigo, iva_tarifa, base, iva from pg_temp._lineas;
  end if;

  v_num := public.siguiente_numero_guia(v_of.id);
  insert into public.guias(id, numero, factura_id, oficina_origen_id, provincia_destino, ciudad_destino, direccion_destino, referencia_destino,
    destino_lat, destino_lng, remitente_id, destinatario_id, pagador_id, destinatario_nombre, destinatario_telefono, descripcion, bultos,
    peso_kg, valor_declarado, fragil, condicion, total, creado_por)
  values (v_id, v_num, v_fac, v_of.id, p->>'provincia_destino', p->>'ciudad_destino', p->>'direccion_destino', p->>'referencia_destino',
    (p->>'destino_lat')::float8, (p->>'destino_lng')::float8, (p->>'remitente_id')::uuid, v_des.id, v_pag.id, v_des.razon_social, v_des.telefono,
    p->>'descripcion', (p->>'bultos')::smallint, (p->>'peso_kg')::numeric, (p->>'valor_declarado')::numeric,
    coalesce((p->>'fragil')::boolean,false), v_cond, v_total, auth.uid());
  if v_rec.id is not null then
    insert into public.guia_eventos(guia_id, estado, detalle, nota_interna, oficina_id, usuario_id, lat, lng, ocurrio_en)
      values (v_id, 'recolectada', 'Recolectado en ' || v_rec.ciudad, 'Recolección ' || v_rec.codigo, v_of.id, v_rec.courier_id, v_rec.lat, v_rec.lng, v_rec.recogido_en);
    update public.recolecciones set estado = 'con_guia', guia_id = v_id, actualizado_en = now() where id = v_rec.id;
  end if;
  perform public.registrar_evento(v_id, 'generada', 'Recibido en oficina ' || v_of.nombre);

  if v_cond = 'pagada' then
    v_forma := (p->>'forma_pago')::public.forma_pago;
    if v_forma is null then raise exception 'Indica la forma de pago'; end if;
    insert into public.pagos(guia_id, oficina_id, condicion, forma, monto, referencia, recibido_por)
      values (v_id, v_of.id, 'pagada', v_forma, v_total, p->>'referencia_pago', auth.uid());
    update public.guias set pagado = total where id = v_id;
  end if;
  return jsonb_build_object('guia_id',v_id,'numero',v_num,'factura_id',v_fac,'repetida',false);
end $$;

-- ═════════ RECOLECCIÓN ═════════
create function programar_recoleccion(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_of uuid; v_cod text;
begin
  perform public.exigir_rol('admin','oficina');
  select codigo into v_cod from public.recolecciones where id = v_id;
  if found then return jsonb_build_object('codigo',v_cod,'repetida',true); end if;
  v_of := case when public.mi_rol() = 'admin' then coalesce((p->>'oficina_id')::uuid, public.mi_oficina()) else public.mi_oficina() end;
  if v_of is null then raise exception 'Selecciona la oficina'; end if;
  if (p->>'fecha')::date < public.hoy_ec() then raise exception 'La fecha ya pasó'; end if;
  if p->>'courier_id' is not null and not exists (select 1 from public.perfiles where id = (p->>'courier_id')::uuid and rol = 'courier' and activo) then raise exception 'El courier no es válido'; end if;
  v_cod := 'R' || lpad(nextval('public.sec_recoleccion')::text,6,'0') || lpad(floor(random()*1000)::int::text,3,'0');
  insert into public.recolecciones(id, codigo, oficina_id, cliente_id, provincia, ciudad, direccion, referencia, telefono, descripcion, bultos, fecha, franja, courier_id, creado_por)
    values (v_id, v_cod, v_of, (p->>'cliente_id')::uuid, p->>'provincia', p->>'ciudad', p->>'direccion', p->>'referencia', p->>'telefono', p->>'descripcion',
      (p->>'bultos')::smallint, (p->>'fecha')::date, coalesce(p->>'franja','Todo el día'), (p->>'courier_id')::uuid, auth.uid());
  return jsonb_build_object('codigo',v_cod,'repetida',false);
end $$;

-- p_accion: 'reprogramar' (nueva fecha, franja o courier) o 'cancelar'
create function cambiar_recoleccion(p_id uuid, p_accion text, p_fecha date default null, p_franja text default null, p_courier uuid default null, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.recolecciones;
begin
  perform public.exigir_rol('admin','oficina');
  select * into r from public.recolecciones where id = p_id for update;
  if r.id is null or (public.mi_rol() <> 'admin' and r.oficina_id <> public.mi_oficina()) then raise exception 'Recolección no disponible para tu oficina'; end if;
  if r.estado not in ('programada','fallida') then raise exception 'Esta recolección ya no se puede cambiar'; end if;
  if p_accion = 'cancelar' then
    if length(trim(coalesce(p_motivo,''))) < 5 then raise exception 'Escribe el motivo'; end if;
    update public.recolecciones set estado = 'cancelada', motivo = p_motivo, actualizado_en = now() where id = p_id;
  elsif p_accion = 'reprogramar' then
    if p_fecha is null or p_fecha < public.hoy_ec() then raise exception 'La fecha ya pasó'; end if;
    if p_courier is not null and not exists (select 1 from public.perfiles where id = p_courier and rol = 'courier' and activo) then raise exception 'El courier no es válido'; end if;
    update public.recolecciones set estado = 'programada', fecha = p_fecha, franja = coalesce(p_franja, franja), courier_id = p_courier, motivo = null, actualizado_en = now() where id = p_id;
  else raise exception 'Acción no válida'; end if;
end $$;

create function courier_tiene_recoleccion(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.recolecciones where id = p_id and courier_id = auth.uid() and estado = 'programada')
$$;

create function mis_recolecciones() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('courier');
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'codigo',r.codigo,'cliente',c.razon_social,'telefono',coalesce(r.telefono,c.telefono),'ciudad',r.ciudad,
      'direccion',r.direccion,'referencia',r.referencia,'descripcion',r.descripcion,'bultos',r.bultos,'fecha',r.fecha,'franja',r.franja) order by r.fecha, r.codigo)
    from public.recolecciones r join public.clientes c on c.id = r.cliente_id where r.courier_id = auth.uid() and r.estado = 'programada'), '[]');
end $$;

create function registrar_recoleccion(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.recolecciones; v_ruta text;
begin
  perform public.exigir_rol('courier');
  select * into r from public.recolecciones where id = (p->>'id')::uuid for update;
  if r.id is null or r.courier_id is distinct from auth.uid() then raise exception 'Esta recolección no está asignada a ti'; end if;
  if r.estado in ('recolectada','con_guia') then return jsonb_build_object('repetida',true); end if;
  if r.estado <> 'programada' then raise exception 'La recolección % ya no está activa', r.codigo; end if;
  if length(trim(coalesce(p->>'entrega_nombre',''))) < 5 then raise exception 'Escribe quién entrega la carga'; end if;
  v_ruta := r.id || '/recoleccion/paquete.jpg';
  if not exists (select 1 from storage.objects where bucket_id = 'entregas' and name = v_ruta) then raise exception 'Falta la foto de la carga'; end if;
  update public.recolecciones set estado = 'recolectada', entrega_nombre = trim(p->>'entrega_nombre'), bultos_recogidos = (p->>'bultos')::smallint, foto_ruta = v_ruta,
    lat = (p->>'lat')::float8, lng = (p->>'lng')::float8, precision_m = (p->>'precision_m')::real, gps_omitido_motivo = nullif(p->>'gps_omitido_motivo',''),
    recogido_en = least((p->>'recogido_en')::timestamptz, now()), actualizado_en = now() where id = r.id;
  return jsonb_build_object('repetida',false);
end $$;

create function recoleccion_fallida(p_id uuid, p_motivo text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.exigir_rol('courier');
  if exists (select 1 from public.recolecciones where id = p_id and courier_id = auth.uid() and estado = 'fallida') then return; end if;
  if not public.courier_tiene_recoleccion(p_id) then raise exception 'Esta recolección no está asignada a ti'; end if;
  update public.recolecciones set estado = 'fallida', motivo = p_motivo, actualizado_en = now() where id = p_id;
end $$;

-- ═════════ BODEGA ═════════
create function recibir_en_bodega(p_codigo text, p_ocurrio timestamptz default null) returns jsonb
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
  -- lectura hecha sin señal que llega cuando la guía ya avanzó: no se retrocede
  if p_ocurrio < now() - interval '2 minutes' and exists (select 1 from public.guia_eventos where guia_id = g.id and ocurrio_en > p_ocurrio) then
    return jsonb_build_object('numero',g.numero,'repetida',true,'atrasada',true);
  end if;
  if g.estado in ('entregada','anulada') then raise exception 'La guía % ya está %', g.numero, g.estado; end if;
  update public.guias set estado = 'en_bodega', bodega_actual_id = v_of.id, actualizado_en = now() where id = g.id;
  update public.despacho_guias set activa = false where guia_id = g.id and activa;
  perform public.registrar_evento(g.id, 'en_bodega', 'En bodega ' || v_of.ciudad, null, p_ocurrio);
  return jsonb_build_object('numero',g.numero,'repetida',false);
end $$;

create function inventario_bodega() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega');
  return coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'numero',g.numero,'destino',g.ciudad_destino,'provincia',g.provincia_destino,
      'bultos',g.bultos,'fragil',g.fragil,'descripcion',g.descripcion,'desde',g.actualizado_en) order by g.provincia_destino, g.actualizado_en)
    from public.guias g where g.estado = 'en_bodega' and g.bodega_actual_id = public.mi_oficina()), '[]');
end $$;

create function couriers_de_mi_oficina() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega','oficina');
  return coalesce((select jsonb_agg(jsonb_build_object('id',id,'nombre',nombre) order by nombre) from public.perfiles where rol = 'courier' and activo), '[]');
end $$;

create function despachar(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_ids uuid[]; v_malas text; v_prov text; v_of uuid := public.mi_oficina();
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
  if p->>'courier_id' is not null and not exists (select 1 from public.perfiles where id = (p->>'courier_id')::uuid and rol = 'courier' and activo) then
    raise exception 'El courier no es válido';
  end if;
  select nombre into v_prov from public.provincias where codigo = p->>'provincia_destino';
  insert into public.despachos(id, oficina_id, provincia_destino, placa, chofer, courier_id, ayudante, costo_viaje, creado_por)
    values (v_id, v_of, p->>'provincia_destino', upper(trim(p->>'placa')), trim(p->>'chofer'), (p->>'courier_id')::uuid, trim(p->>'ayudante'),
            (p->>'costo_viaje')::numeric, auth.uid());
  insert into public.despacho_guias(despacho_id, guia_id) select v_id, unnest(v_ids);
  update public.guias set estado = 'en_ruta', bodega_actual_id = null, actualizado_en = now() where id = any(v_ids);
  perform public.registrar_evento(x, 'en_ruta', 'En ruta hacia ' || v_prov, 'Placa ' || upper(p->>'placa') || ' · ' || (p->>'chofer')) from unnest(v_ids) x;
  return jsonb_build_object('despacho_id',v_id,'guias',cardinality(v_ids),'repetido',false);
end $$;

-- ═════════ COURIER ═════════
create function courier_tiene_guia(p_guia uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.despacho_guias dg join public.despachos d on d.id = dg.despacho_id
                 join public.guias g on g.id = dg.guia_id
                 where dg.guia_id = p_guia and dg.activa and d.courier_id = auth.uid() and g.estado in ('en_ruta','novedad'))
$$;

create function mis_entregas() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('courier');
  return coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'numero',g.numero,'estado',g.estado,'destinatario',g.destinatario_nombre,
      'telefono',g.destinatario_telefono,'ciudad',g.ciudad_destino,'direccion',g.direccion_destino,'referencia',g.referencia_destino,
      'lat',g.destino_lat,'lng',g.destino_lng,'bultos',g.bultos,'fragil',g.fragil,'descripcion',g.descripcion,
      'por_cobrar', case when g.condicion = 'al_cobro' then g.total - g.pagado else 0 end,'placa',d.placa) order by g.ciudad_destino, g.numero)
    from public.despacho_guias dg join public.despachos d on d.id = dg.despacho_id join public.guias g on g.id = dg.guia_id
    where dg.activa and d.courier_id = auth.uid() and g.estado in ('en_ruta','novedad')), '[]');
end $$;

create function registrar_entrega(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare g public.guias; v_id uuid := (p->>'id')::uuid; v_en timestamptz := least((p->>'entregado_en')::timestamptz, now()); f public.tipo_foto; v_ruta text; v_debe numeric;
begin
  perform public.exigir_rol('courier');
  if exists (select 1 from public.entregas where id = v_id and courier_id = auth.uid()) then return jsonb_build_object('repetida',true); end if;
  select * into g from public.guias where id = (p->>'guia_id')::uuid for update;
  if g.id is null or not public.courier_tiene_guia(g.id) then raise exception 'Esta guía no está asignada a tu ruta'; end if;
  insert into public.entregas(id, guia_id, courier_id, recibe_nombre, recibe_identificacion, recibe_parentesco, lat, lng, precision_m,
      gps_omitido_motivo, observaciones, entregado_en)
    values (v_id, g.id, auth.uid(), trim(p->>'recibe_nombre'), nullif(p->>'recibe_identificacion',''), nullif(p->>'recibe_parentesco',''),
      (p->>'lat')::float8, (p->>'lng')::float8, (p->>'precision_m')::real, nullif(p->>'gps_omitido_motivo',''), nullif(p->>'observaciones',''), v_en);
  foreach f in array enum_range(null::public.tipo_foto) loop              -- las 3 fotos deben existir ya en Storage
    v_ruta := g.id || '/' || v_id || '/' || f || '.jpg';
    if not exists (select 1 from storage.objects where bucket_id = 'entregas' and name = v_ruta) then
      raise exception 'Falta la foto: %', replace(f::text,'_',' ');
    end if;
    insert into public.entrega_fotos values (v_id, f, v_ruta);
  end loop;
  v_debe := g.total - g.pagado;
  if g.condicion = 'al_cobro' and v_debe > 0 then
    if (p->>'cobro_monto')::numeric is distinct from v_debe or p->>'cobro_forma' is null then
      raise exception 'Debes cobrar $% antes de entregar', v_debe;
    end if;
    insert into public.pagos(guia_id, oficina_id, condicion, forma, monto, referencia, recibido_por, recibido_en)
      values (g.id, public.mi_oficina(), 'al_cobro', (p->>'cobro_forma')::public.forma_pago, v_debe, p->>'cobro_referencia', auth.uid(), v_en);
  end if;
  update public.guias set estado = 'entregada', pagado = case when condicion = 'al_cobro' then total else pagado end, actualizado_en = now() where id = g.id;
  update public.despacho_guias set activa = false where guia_id = g.id and activa;
  perform public.registrar_evento(g.id, 'entregada', 'Entregado en ' || g.ciudad_destino, p->>'observaciones', v_en, (p->>'lat')::float8, (p->>'lng')::float8);
  return jsonb_build_object('repetida',false);
end $$;

create function reportar_novedad(p_guia uuid, p_motivo text, p_ocurrio timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.exigir_rol('courier');
  if not public.courier_tiene_guia(p_guia) then raise exception 'Esta guía no está asignada a tu ruta'; end if;
  if exists (select 1 from public.guia_eventos where guia_id = p_guia and estado = 'novedad' and ocurrio_en = p_ocurrio) then return; end if;
  update public.guias set estado = 'novedad', actualizado_en = now() where id = p_guia;
  perform public.registrar_evento(p_guia, 'novedad', 'Intento de entrega sin éxito', p_motivo, p_ocurrio);
end $$;

-- ═════════ CAJA ═════════
create function registrar_cobro(p_guia uuid, p_monto numeric, p_forma public.forma_pago, p_referencia text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.guias;
begin
  perform public.exigir_rol('admin','oficina');
  select * into g from public.guias where id = p_guia for update;
  if g.id is null or (public.mi_rol() <> 'admin' and g.oficina_origen_id <> public.mi_oficina()) then raise exception 'Guía no disponible para tu oficina'; end if;
  if g.estado = 'anulada' or p_monto <= 0 or p_monto > g.total - g.pagado then raise exception 'Saldo pendiente: $%', g.total - g.pagado; end if;
  insert into public.pagos(guia_id, oficina_id, condicion, forma, monto, referencia, recibido_por)
    values (g.id, coalesce(public.mi_oficina(), g.oficina_origen_id), g.condicion, p_forma, p_monto, p_referencia, auth.uid());
  update public.guias set pagado = pagado + p_monto where id = g.id;
end $$;

create function reporte_caja(p_desde date, p_hasta date, p_oficina uuid default null) returns jsonb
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
    'pendientes', coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'en',g.creado_en,'guia',g.numero,'cliente',c.razon_social,'condicion',g.condicion,
        'saldo',g.total-g.pagado,'estado',g.estado) order by g.creado_en)
      from public.guias g join public.clientes c on c.id = g.pagador_id
      where g.estado <> 'anulada' and g.pagado < g.total and (v_of is null or g.oficina_origen_id = v_of)
        and (g.creado_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta), '[]'));
end $$;

-- Un día cerrado no cambia: lo que llega después (p. ej. entregas sin conexión) entra a la caja del siguiente día abierto
create function respetar_cierre() returns trigger language plpgsql security definer set search_path = '' as $$
declare d date := (new.recibido_en at time zone 'America/Guayaquil')::date; ini date := d;
begin
  while exists (select 1 from public.cierres_caja where oficina_id = new.oficina_id and fecha = d) loop d := d + 1; end loop;
  if d <> ini then new.recibido_en := d::timestamp at time zone 'America/Guayaquil'; end if;
  return new;
end $$;
create trigger respetar_cierre before insert on pagos for each row execute function respetar_cierre();

create function cerrar_caja(p_fecha date, p_contado numeric, p_observacion text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_of uuid := public.mi_oficina(); v_res jsonb;
begin
  perform public.exigir_rol('oficina');
  if p_fecha > public.hoy_ec() then raise exception 'No se puede cerrar una fecha futura'; end if;
  select coalesce(jsonb_object_agg(forma, m),'{}') into v_res from (select forma, sum(monto) m from public.pagos
    where oficina_id = v_of and (recibido_en at time zone 'America/Guayaquil')::date = p_fecha group by forma) x;
  insert into public.cierres_caja(oficina_id, fecha, efectivo_sistema, efectivo_contado, resumen, observacion, cerrado_por)
    values (v_of, p_fecha, coalesce((v_res->>'efectivo')::numeric,0), p_contado, v_res, p_observacion, auth.uid());
exception when unique_violation then raise exception 'La caja del % ya está cerrada', p_fecha;
end $$;

create function anular_guia(p_guia uuid, p_motivo text) returns void language plpgsql security definer set search_path = '' as $$
declare g public.guias; e public.estado_sri;
begin
  perform public.exigir_rol('admin','oficina');
  select * into g from public.guias where id = p_guia for update;
  if g.id is null or (public.mi_rol() <> 'admin' and g.oficina_origen_id <> public.mi_oficina()) then raise exception 'Guía no disponible para tu oficina'; end if;
  if g.estado not in ('generada','en_bodega') then raise exception 'Solo se anula antes de salir a ruta'; end if;
  if g.pagado > 0 and public.mi_rol() <> 'admin' then raise exception 'Tiene cobros registrados: solo el administrador puede anularla y devolver el dinero'; end if;
  if length(trim(coalesce(p_motivo,''))) < 5 then raise exception 'Escribe el motivo'; end if;
  select estado_sri into e from public.facturas where id = g.factura_id for update;
  if e in ('firmada','recibida','autorizada') then raise exception 'La factura ya fue enviada al SRI: corresponde nota de crédito o anulación en línea'; end if;
  update public.facturas set estado_sri = 'anulada' where id = g.factura_id;
  insert into public.pagos(guia_id, oficina_id, condicion, forma, monto, referencia, recibido_por)     -- devolución
    select guia_id, oficina_id, condicion, forma, -sum(monto), 'Devolución por anulación', auth.uid() from public.pagos
     where guia_id = g.id group by guia_id, oficina_id, condicion, forma having sum(monto) > 0;
  update public.guias set estado = 'anulada', pagado = 0, bodega_actual_id = null, actualizado_en = now() where id = g.id;
  perform public.registrar_evento(g.id, 'anulada', 'Guía anulada', p_motivo);
end $$;

-- ═════════ GERENCIA ═════════
create function tablero_gerencial(p_desde date, p_hasta date, p_oficina uuid default null, p_provincia text default null, p_estado public.estado_guia default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin');
  return (
  with g as (
    select g.*, o.nombre oficina, pr.nombre provincia,
      -- costo del viaje repartido entre las guías del despacho según su valor
      (select sum(d.costo_viaje * g.total / nullif((select sum(g2.total) from public.despacho_guias x join public.guias g2 on g2.id = x.guia_id where x.despacho_id = d.id),0))
         from public.despacho_guias dg join public.despachos d on d.id = dg.despacho_id where dg.guia_id = g.id and d.costo_viaje is not null) costo
    from public.guias g join public.oficinas o on o.id = g.oficina_origen_id join public.provincias pr on pr.codigo = g.provincia_destino
    where g.estado <> 'anulada' and (g.creado_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta
      and (p_oficina is null or g.oficina_origen_id = p_oficina) and (p_provincia is null or g.provincia_destino = p_provincia)
      and (p_estado is null or g.estado = p_estado))
  select jsonb_build_object(
    'totales', (select jsonb_build_object('ingresos',coalesce(sum(total),0),'guias',count(*),'bultos',coalesce(sum(bultos),0),'cobrado',coalesce(sum(pagado),0),
       'credito_pendiente',coalesce(sum(total-pagado) filter (where condicion='credito'),0),
       'al_cobro_pendiente',coalesce(sum(total-pagado) filter (where condicion='al_cobro'),0)) from g),
    'oficinas', coalesce((select jsonb_agg(x order by x.ingresos desc) from (select oficina nombre, sum(total) ingresos, count(*) guias, sum(bultos) bultos from g group by 1) x),'[]'),
    'provincias', coalesce((select jsonb_agg(x order by x.ingresos desc) from (select provincia nombre, sum(total) ingresos, count(*) guias, sum(bultos) bultos,
        sum(total-pagado) por_cobrar, sum(total) filter (where costo is not null) - sum(costo) margen from g group by 1) x),'[]'),
    'rutas', coalesce((select jsonb_agg(x order by x.ingresos desc) from (select oficina, provincia, sum(total) ingresos, count(*) guias, sum(bultos) bultos,
        sum(total-pagado) por_cobrar, sum(total) filter (where costo is not null) - sum(costo) margen from g group by 1,2) x),'[]'),
    'estados', coalesce((select jsonb_object_agg(estado,n) from (select estado, count(*) n from g group by 1) x),'{}'),
    'dias', coalesce((select jsonb_agg(x order by x.dia) from (select (creado_en at time zone 'America/Guayaquil')::date dia, sum(total) ingresos from g group by 1) x),'[]')));
end $$;

-- ═════════ FIRMA ELECTRÓNICA ═════════ la contraseña entra a Vault y ningún usuario puede volver a leerla
create function guardar_firma(p_ruta text, p_clave text, p_vence date default null) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid; v_ant uuid;
begin
  perform public.exigir_rol('admin');
  select firma_secreto_id into v_ant from public.empresa where id = 1;
  if v_ant is null then v := vault.create_secret(p_clave, 'firma_p12_' || gen_random_uuid());
  else perform vault.update_secret(v_ant, p_clave); v := v_ant; end if;
  update public.empresa set firma_ruta = p_ruta, firma_secreto_id = v, firma_vence = p_vence where id = 1;
end $$;
