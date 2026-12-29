-- 0010 · Voucher de las transferencias de clientes y transferencias del courier a la empresa, verificados al liquidar en la matriz.
create function norma_voucher(p text) returns text language sql immutable set search_path = '' as $$ select nullif(upper(regexp_replace(coalesce(p,''),'[^0-9A-Za-z]','','g')),'') $$;

alter table pagos add column voucher_ruta text;
create index on pagos (norma_voucher(referencia)) where forma = 'transferencia';

-- efectivo que el courier transfiere en el camino, por seguridad: se descuenta de lo que debe entregar
create table depositos (
  id              uuid primary key,                -- lo genera el teléfono: reintentar no duplica
  courier_id      uuid not null references perfiles,
  destino         text not null check (destino in ('dueno','oficina')),
  monto           numeric(12,2) not null check (monto > 0),
  voucher         text not null check (length(norma_voucher(voucher)) >= 3),
  foto_ruta       text not null unique,
  depositado_en   timestamptz not null,
  estado          estado_gasto not null default 'pendiente',
  liquidacion_id  uuid references liquidaciones,
  caja_en         timestamptz,
  creado_en       timestamptz not null default now()
);
create index on depositos (courier_id, depositado_en desc);
create index on depositos (liquidacion_id);
create index on depositos (norma_voucher(voucher));
alter table depositos enable row level security;
revoke all on depositos from anon, authenticated;
grant select on depositos to authenticated;
create policy leer on depositos for select to authenticated using (courier_id = auth.uid() or puede_liquidar());

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values ('vouchers','vouchers',false,3145728,array['image/jpeg']);
create policy voucher_subir on storage.objects for insert to authenticated with check (bucket_id = 'vouchers' and (storage.foldername(name))[1] = auth.uid()::text and public.mi_rol() = 'courier');
create policy voucher_ver on storage.objects for select to authenticated using (bucket_id = 'vouchers' and (public.puede_liquidar() or (storage.foldername(name))[1] = auth.uid()::text));

-- avisa si el mismo número ya se usó; no bloquea, porque un cliente puede pagar varias guías con una sola transferencia
create function voucher_repetido(p_voucher text, p_id uuid) returns text language sql stable set search_path = '' as $$
  select string_agg(x, ', ') from (
    select 'guía ' || g.numero x from public.pagos p join public.guias g on g.id = p.guia_id where p.forma = 'transferencia' and p.monto > 0 and p.id <> p_id and public.norma_voucher(p.referencia) = public.norma_voucher(p_voucher)
    union all
    select 'transferencia de ' || c.nombre || ' por $' || d.monto from public.depositos d join public.perfiles c on c.id = d.courier_id where d.id <> p_id and public.norma_voucher(d.voucher) = public.norma_voucher(p_voucher)) t
$$;

create function registrar_deposito(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_ruta text := auth.uid() || '/' || (p->>'id') || '.jpg';
begin
  perform public.exigir_rol('courier');
  if exists (select 1 from public.depositos where id = v_id and courier_id = auth.uid()) then return jsonb_build_object('repetido',true); end if;
  if length(coalesce(public.norma_voucher(p->>'voucher'),'')) < 3 then raise exception 'Escribe el número del voucher'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'vouchers' and name = v_ruta) then raise exception 'Falta la foto del voucher'; end if;
  insert into public.depositos(id, courier_id, destino, monto, voucher, foto_ruta, depositado_en)
    values (v_id, auth.uid(), p->>'destino', round((p->>'monto')::numeric,2), trim(p->>'voucher'), v_ruta, least((p->>'depositado_en')::timestamptz, now()));
  return jsonb_build_object('repetido',false);
end $$;

create function quitar_deposito(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.exigir_rol('courier');
  delete from public.depositos where id = p_id and courier_id = auth.uid() and liquidacion_id is null;
  if not found then raise exception 'Esa transferencia ya fue liquidada'; end if;
end $$;

create or replace function cobros_de_courier(p_courier uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'guia',g.numero,'cliente',g.destinatario_nombre,'forma',p.forma,'monto',p.monto,'referencia',p.referencia,'voucher_ruta',p.voucher_ruta,
    'repetido',case when p.forma = 'transferencia' then public.voucher_repetido(p.referencia, p.id) end,'en',p.cobrado_en) order by p.cobrado_en),'[]')
  from public.pagos p join public.guias g on g.id = p.guia_id where p.courier_id = p_courier and p.oficina_id is null
$$;

create function depositos_de_courier(p_courier uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'destino',destino,'monto',monto,'referencia',voucher,'voucher_ruta',foto_ruta,'repetido',public.voucher_repetido(voucher, id),'en',depositado_en) order by depositado_en),'[]')
  from public.depositos where courier_id = p_courier and liquidacion_id is null
$$;

alter table liquidaciones drop constraint liquidacion_explicada;
alter table liquidaciones drop column diferencia;
alter table liquidaciones add column depositos numeric(12,2) not null default 0;
alter table liquidaciones add column diferencia numeric(12,2) generated always as (efectivo_recibido - (efectivo_sistema - gastos - depositos)) stored;
alter table liquidaciones add constraint liquidacion_explicada check (efectivo_recibido = efectivo_sistema - gastos - depositos or length(trim(coalesce(observacion,''))) >= 5);

create or replace function registrar_entrega(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare g public.guias; v_id uuid := (p->>'id')::uuid; v_en timestamptz := least((p->>'entregado_en')::timestamptz, now()); f public.tipo_foto; v_ruta text; v_debe numeric; v_vou text;
begin
  perform public.exigir_rol('courier');
  if exists (select 1 from public.entregas where id = v_id and courier_id = auth.uid()) then return jsonb_build_object('repetida',true); end if;
  select * into g from public.guias where id = (p->>'guia_id')::uuid for update;
  if g.id is null or not public.courier_tiene_guia(g.id) then raise exception 'Esta guía no está asignada a tu ruta'; end if;
  insert into public.entregas(id, guia_id, courier_id, recibe_nombre, recibe_identificacion, recibe_parentesco, lat, lng, precision_m,
      gps_omitido_motivo, observaciones, entregado_en)
    values (v_id, g.id, auth.uid(), trim(p->>'recibe_nombre'), nullif(p->>'recibe_identificacion',''), nullif(p->>'recibe_parentesco',''),
      (p->>'lat')::float8, (p->>'lng')::float8, (p->>'precision_m')::real, nullif(p->>'gps_omitido_motivo',''), nullif(p->>'observaciones',''), v_en);
  foreach f in array enum_range(null::public.tipo_foto) loop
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
    if p->>'cobro_forma' = 'transferencia' then
      if length(coalesce(public.norma_voucher(p->>'cobro_referencia'),'')) < 3 then raise exception 'Escribe el número del voucher'; end if;
      v_vou := auth.uid() || '/' || v_id || '.jpg';
      if not exists (select 1 from storage.objects where bucket_id = 'vouchers' and name = v_vou) then raise exception 'Falta la foto del voucher'; end if;
    end if;
    insert into public.pagos(guia_id, courier_id, condicion, forma, monto, referencia, voucher_ruta, recibido_por, recibido_en, cobrado_en)
      values (g.id, auth.uid(), 'al_cobro', (p->>'cobro_forma')::public.forma_pago, v_debe, nullif(trim(p->>'cobro_referencia'),''), v_vou, auth.uid(), v_en, v_en);
  end if;
  update public.guias set estado = 'entregada', pagado = case when condicion = 'al_cobro' then total else pagado end, actualizado_en = now() where id = g.id;
  update public.despacho_guias set activa = false where guia_id = g.id and activa;
  perform public.registrar_evento(g.id, 'entregada', 'Entregado en ' || g.ciudad_destino, p->>'observaciones', v_en, (p->>'lat')::float8, (p->>'lng')::float8);
  return jsonb_build_object('repetida',false);
end $$;

create or replace function couriers_por_liquidar() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.puede_liquidar(), false) then raise exception 'Los couriers liquidan en la oficina matriz' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'nombre',c.nombre,'cobros',public.cobros_de_courier(c.id),'gastos',public.gastos_de_courier(c.id),'depositos',public.depositos_de_courier(c.id),
      'guias_por_entregar',(select count(*) from public.entregas e where e.courier_id = c.id and e.verificada_en is null)) order by c.nombre)
    from public.perfiles c where exists (select 1 from public.pagos p where p.courier_id = c.id and p.oficina_id is null)
      or exists (select 1 from public.gastos g where g.courier_id = c.id and g.liquidacion_id is null)
      or exists (select 1 from public.depositos d where d.courier_id = c.id and d.liquidacion_id is null)), '[]');
end $$;

-- p: id, courier_id, pagos[] (transferencias no marcadas quedan pendientes), gastos[], rechazados[], depositos[] (verificados), depositos_rechazados[], efectivo_recibido, observacion
create or replace function liquidar_courier(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_cou uuid := (p->>'courier_id')::uuid; v_ids uuid[]; v_gas uuid[]; v_rech uuid[]; v_dep uuid[]; v_dre uuid[]; v_td numeric; k int; v_of uuid; v_efe numeric; v_otr numeric; v_tg numeric; n int; m int;
  v_rec numeric := (p->>'efectivo_recibido')::numeric; v_dif numeric;
begin
  if not coalesce(public.puede_liquidar(), false) then raise exception 'Los couriers liquidan en la oficina matriz' using errcode = '42501'; end if;
  if exists (select 1 from public.liquidaciones where id = v_id) then return jsonb_build_object('repetida',true); end if;
  select id into v_of from public.oficinas where es_matriz;
  if v_of is null then raise exception 'Define cuál es la oficina matriz'; end if;
  select coalesce(array_agg(distinct x::uuid),'{}') into v_ids  from jsonb_array_elements_text(coalesce(p->'pagos','[]')) x;
  select coalesce(array_agg(distinct x::uuid),'{}') into v_gas  from jsonb_array_elements_text(coalesce(p->'gastos','[]')) x;
  select coalesce(array_agg(distinct x::uuid),'{}') into v_rech from jsonb_array_elements_text(coalesce(p->'rechazados','[]')) x;
  select coalesce(array_agg(distinct x::uuid),'{}') into v_dep  from jsonb_array_elements_text(coalesce(p->'depositos','[]')) x;
  select coalesce(array_agg(distinct x::uuid),'{}') into v_dre  from jsonb_array_elements_text(coalesce(p->'depositos_rechazados','[]')) x;
  if v_gas && v_rech or v_dep && v_dre then raise exception 'Un registro no puede estar aprobado y rechazado'; end if;
  perform 1 from public.pagos where id = any(v_ids) order by id for update;
  perform 1 from public.gastos where id = any(v_gas || v_rech) order by id for update;
  perform 1 from public.depositos where id = any(v_dep || v_dre) order by id for update;
  select count(*), coalesce(sum(monto) filter (where forma = 'efectivo'),0), coalesce(sum(monto) filter (where forma <> 'efectivo'),0) into n, v_efe, v_otr
    from public.pagos where id = any(v_ids) and courier_id = v_cou and oficina_id is null;
  select count(*), coalesce(sum(monto) filter (where id = any(v_gas)),0) into m, v_tg from public.gastos where id = any(v_gas || v_rech) and courier_id = v_cou and liquidacion_id is null;
  select count(*), coalesce(sum(monto) filter (where id = any(v_dep)),0) into k, v_td from public.depositos where id = any(v_dep || v_dre) and courier_id = v_cou and liquidacion_id is null;
  if n + m + k = 0 or k <> cardinality(v_dep) + cardinality(v_dre) or n <> cardinality(v_ids) or m <> cardinality(v_gas) + cardinality(v_rech) then raise exception 'Los registros del courier cambiaron. Actualiza la pantalla e intenta de nuevo'; end if;
  if v_rec is null then raise exception 'Escribe el efectivo recibido'; end if;
  v_dif := v_rec - (v_efe - v_tg - v_td);
  if v_dif <> 0 and length(trim(coalesce(p->>'observacion',''))) < 5 then raise exception 'Hay una diferencia de $%: explica el motivo', v_dif; end if;
  insert into public.liquidaciones(id, courier_id, oficina_id, efectivo_sistema, gastos, depositos, efectivo_recibido, otros_medios, observacion, recibido_por)
    values (v_id, v_cou, v_of, v_efe, v_tg, v_td, v_rec, v_otr, nullif(trim(p->>'observacion'),''), auth.uid());
  update public.pagos set oficina_id = v_of, liquidacion_id = v_id, recibido_en = now() where id = any(v_ids);
  update public.gastos set liquidacion_id = v_id, estado = case when id = any(v_gas) then 'aprobado' else 'rechazado' end::public.estado_gasto,
    caja_en = case when id = any(v_gas) then public.dia_abierto(v_of, now()) end where id = any(v_gas || v_rech);
  update public.depositos set liquidacion_id = v_id, estado = case when id = any(v_dep) then 'aprobado' else 'rechazado' end::public.estado_gasto,
    caja_en = case when id = any(v_dep) then public.dia_abierto(v_of, now()) end where id = any(v_dep || v_dre);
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
    'depositos', coalesce((select jsonb_agg(jsonb_build_object('en',x.caja_en,'courier',u.nombre,'destino',x.destino,'voucher',x.voucher,'monto',x.monto) order by x.caja_en)
      from public.depositos x join public.liquidaciones l on l.id = x.liquidacion_id join public.perfiles u on u.id = x.courier_id
      where x.estado = 'aprobado' and (v_of is null or l.oficina_id = v_of) and (x.caja_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta), '[]'),
    'pendientes', coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'en',g.creado_en,'guia',g.numero,'cliente',c.razon_social,'condicion',g.condicion,
        'saldo',g.total-g.pagado,'estado',g.estado) order by g.creado_en)
      from public.guias g join public.clientes c on c.id = g.pagador_id
      where g.estado <> 'anulada' and g.pagado < g.total and (v_of is null or g.oficina_origen_id = v_of)
        and (g.creado_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta), '[]'));
end $$;

create or replace function cerrar_caja(p_fecha date, p_contado numeric, p_observacion text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_of uuid := public.mi_oficina(); v_res jsonb; v_gas numeric; v_dep numeric;
begin
  perform public.exigir_rol('oficina');
  if p_fecha > public.hoy_ec() then raise exception 'No se puede cerrar una fecha futura'; end if;
  select coalesce(jsonb_object_agg(forma, m),'{}') into v_res from (select forma, sum(monto) m from public.pagos
    where oficina_id = v_of and (recibido_en at time zone 'America/Guayaquil')::date = p_fecha group by forma) x;
  select coalesce(sum(x.monto),0) into v_gas from public.gastos x join public.liquidaciones l on l.id = x.liquidacion_id
    where l.oficina_id = v_of and x.estado = 'aprobado' and (x.caja_en at time zone 'America/Guayaquil')::date = p_fecha;
  select coalesce(sum(x.monto),0) into v_dep from public.depositos x join public.liquidaciones l on l.id = x.liquidacion_id
    where l.oficina_id = v_of and x.estado = 'aprobado' and (x.caja_en at time zone 'America/Guayaquil')::date = p_fecha;
  insert into public.cierres_caja(oficina_id, fecha, efectivo_sistema, efectivo_contado, resumen, observacion, cerrado_por)
    values (v_of, p_fecha, coalesce((v_res->>'efectivo')::numeric,0) - v_gas - v_dep, p_contado, v_res || jsonb_build_object('gastos_courier',v_gas,'depositos_courier',v_dep), p_observacion, auth.uid());
exception when unique_violation then raise exception 'La caja del % ya está cerrada', p_fecha;
end $$;

create or replace function mi_caja() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('courier');
  return jsonb_build_object('cobros', public.cobros_de_courier(auth.uid()), 'gastos', public.gastos_de_courier(auth.uid()), 'depositos', public.depositos_de_courier(auth.uid()),
    'depositos_previos', coalesce((select jsonb_agg(x order by x.en desc) from (select depositado_en en, destino, monto, voucher referencia, estado from public.depositos
       where courier_id = auth.uid() and liquidacion_id is not null order by depositado_en desc limit 20) x),'[]'),
    'liquidaciones', coalesce((select jsonb_agg(x order by x.en desc) from (select recibido_en en, efectivo_recibido, gastos, depositos, diferencia, otros_medios from public.liquidaciones
       where courier_id = auth.uid() order by recibido_en desc limit 20) x),'[]'),
    'entregas', coalesce((select jsonb_agg(x order by x.en desc) from (select e.entregado_en en, g.numero guia, g.ciudad_destino ciudad, e.recibe_nombre recibio, e.verificada_en is not null verificada from public.entregas e
       join public.guias g on g.id = e.guia_id where e.courier_id = auth.uid() order by e.entregado_en desc limit 60) x),'[]'));
end $$;

create or replace function cuenta_courier(p_courier uuid, p_desde date, p_hasta date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.puede_liquidar(), false) then raise exception 'No tienes permiso para esta acción' using errcode = '42501'; end if;
  return jsonb_build_object(
    'cobros', coalesce((select jsonb_agg(jsonb_build_object('guia',g.numero,'cliente',g.destinatario_nombre,'forma',p.forma,'monto',p.monto,'referencia',p.referencia,'voucher_ruta',p.voucher_ruta,'en',p.cobrado_en,'liquidado',p.liquidacion_id is not null) order by p.cobrado_en)
      from public.pagos p join public.guias g on g.id = p.guia_id where p.courier_id = p_courier and (p.cobrado_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta),'[]'),
    'gastos', coalesce((select jsonb_agg(jsonb_build_object('categoria',categoria,'detalle',detalle,'monto',monto,'estado',estado,'en',gastado_en) order by gastado_en)
      from public.gastos where courier_id = p_courier and (gastado_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta),'[]'),
    'depositos', coalesce((select jsonb_agg(jsonb_build_object('destino',destino,'monto',monto,'referencia',voucher,'voucher_ruta',foto_ruta,'estado',estado,'en',depositado_en) order by depositado_en)
      from public.depositos where courier_id = p_courier and (depositado_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta),'[]'),
    'entregas', (select jsonb_build_object('total',count(*),'verificadas',count(verificada_en)) from public.entregas where courier_id = p_courier and (entregado_en at time zone 'America/Guayaquil')::date between p_desde and p_hasta));
end $$;

revoke execute on function norma_voucher(text), voucher_repetido(text,uuid), registrar_deposito(jsonb), quitar_deposito(uuid), depositos_de_courier(uuid) from public, anon, authenticated;
grant execute on function registrar_deposito(jsonb), quitar_deposito(uuid) to authenticated;
