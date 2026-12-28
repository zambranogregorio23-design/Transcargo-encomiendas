-- 0004 · El courier no pertenece a una oficina: gerencia le asigna las entregas y liquida lo cobrado en la oficina matriz.
alter table perfiles drop constraint perfiles_check;
alter table perfiles add constraint perfiles_oficina_segun_rol check (rol in ('admin','courier') or oficina_id is not null);

alter table oficinas add column es_matriz boolean not null default false;
create unique index una_sola_matriz on oficinas (es_matriz) where es_matriz;
-- la primera oficina es la matriz; al marcar otra, la anterior deja de serlo
create function cuidar_matriz() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.es_matriz then update public.oficinas set es_matriz = false where es_matriz and id <> new.id;
  elsif tg_op = 'INSERT' and not exists (select 1 from public.oficinas where es_matriz) then new.es_matriz := true;
  elsif tg_op = 'UPDATE' and old.es_matriz and pg_trigger_depth() = 1 then new.es_matriz := true; end if;
  return new;
end $$;
create trigger cuidar_matriz before insert or update of es_matriz on oficinas for each row execute function cuidar_matriz();

alter table guias add column courier_id uuid references perfiles, add column asignada_en timestamptz, add column asignada_por uuid references perfiles;
create index on guias (courier_id) where estado in ('en_bodega','en_ruta','novedad');

create table liquidaciones (
  id                 uuid primary key,
  courier_id         uuid not null references perfiles,
  oficina_id         uuid not null references oficinas,      -- siempre la matriz del momento
  efectivo_sistema   numeric(12,2) not null,
  efectivo_recibido  numeric(12,2) not null check (efectivo_recibido >= 0),
  diferencia         numeric(12,2) generated always as (efectivo_recibido - efectivo_sistema) stored,
  otros_medios       numeric(12,2) not null default 0,       -- transferencias y tarjetas
  observacion        text,
  recibido_por       uuid references perfiles,
  recibido_en        timestamptz not null default now(),
  check (efectivo_recibido = efectivo_sistema or length(trim(observacion)) >= 5)
);
create index on liquidaciones (courier_id, recibido_en desc);

alter table pagos alter column oficina_id drop not null;     -- nulo = el dinero sigue con el courier
alter table pagos add column courier_id uuid references perfiles, add column liquidacion_id uuid references liquidaciones,
  add column cobrado_en timestamptz not null default now(),  -- cuándo pagó el cliente; recibido_en = cuándo entró a una caja
  add constraint pagos_en_caja_o_courier check (oficina_id is not null or courier_id is not null);
create index on pagos (courier_id) where oficina_id is null;
drop trigger respetar_cierre on pagos;
create trigger respetar_cierre before insert or update of oficina_id on pagos for each row execute function respetar_cierre();

-- ═════════ Asignación: solo gerencia ═════════
create function asignar_courier(p_guias uuid[], p_courier uuid) returns integer language plpgsql security definer set search_path = '' as $$
declare v_malas text; n int;
begin
  perform public.exigir_rol('admin');
  if coalesce(cardinality(p_guias),0) = 0 then raise exception 'Marca al menos una guía'; end if;
  if p_courier is not null and not exists (select 1 from public.perfiles where id = p_courier and rol = 'courier' and activo) then raise exception 'El courier no es válido'; end if;
  perform 1 from public.guias where id = any(p_guias) order by id for update;
  select string_agg(numero, ', ') into v_malas from public.guias where id = any(p_guias) and estado in ('entregada','anulada');
  if v_malas is not null then raise exception 'Ya están cerradas: %', v_malas; end if;
  update public.guias set courier_id = p_courier, asignada_en = case when p_courier is null then null else now() end, asignada_por = auth.uid() where id = any(p_guias);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function courier_tiene_guia(p_guia uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.guias where id = p_guia and courier_id = auth.uid() and estado in ('en_ruta','novedad'))
$$;

create or replace function mis_entregas() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('courier');
  return coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'numero',g.numero,'estado',g.estado,'destinatario',g.destinatario_nombre,
      'telefono',g.destinatario_telefono,'ciudad',g.ciudad_destino,'direccion',g.direccion_destino,'referencia',g.referencia_destino,
      'lat',g.destino_lat,'lng',g.destino_lng,'bultos',g.bultos,'fragil',g.fragil,'descripcion',g.descripcion,
      'por_cobrar', case when g.condicion = 'al_cobro' then g.total - g.pagado else 0 end,
      'bodega', (select o.nombre from public.oficinas o where o.id = g.bodega_actual_id)) order by g.ciudad_destino, g.numero)
    from public.guias g where g.courier_id = auth.uid() and g.estado in ('en_bodega','en_ruta','novedad')), '[]');
end $$;

create or replace function inventario_bodega() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega');
  return coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'numero',g.numero,'destino',g.ciudad_destino,'provincia',g.provincia_destino,
      'bultos',g.bultos,'fragil',g.fragil,'descripcion',g.descripcion,'desde',g.actualizado_en,'courier',c.nombre) order by g.provincia_destino, g.actualizado_en)
    from public.guias g left join public.perfiles c on c.id = g.courier_id where g.estado = 'en_bodega' and g.bodega_actual_id = public.mi_oficina()), '[]');
end $$;

-- igual que antes, pero el cobro queda en la caja del courier (sin oficina) hasta liquidarse
create or replace function registrar_entrega(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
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
    insert into public.pagos(guia_id, courier_id, condicion, forma, monto, referencia, recibido_por, recibido_en, cobrado_en)
      values (g.id, auth.uid(), 'al_cobro', (p->>'cobro_forma')::public.forma_pago, v_debe, p->>'cobro_referencia', auth.uid(), v_en, v_en);
  end if;
  update public.guias set estado = 'entregada', pagado = case when condicion = 'al_cobro' then total else pagado end, actualizado_en = now() where id = g.id;
  update public.despacho_guias set activa = false where guia_id = g.id and activa;
  perform public.registrar_evento(g.id, 'entregada', 'Entregado en ' || g.ciudad_destino, p->>'observaciones', v_en, (p->>'lat')::float8, (p->>'lng')::float8);
  return jsonb_build_object('repetida',false);
end $$;

-- ═════════ Caja del courier y liquidación ═════════
create function cobros_de_courier(p_courier uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'guia',g.numero,'cliente',g.destinatario_nombre,'forma',p.forma,'monto',p.monto,'referencia',p.referencia,'en',p.cobrado_en) order by p.cobrado_en),'[]')
  from public.pagos p join public.guias g on g.id = p.guia_id where p.courier_id = p_courier and p.oficina_id is null
$$;

create function mi_caja() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('courier');
  return jsonb_build_object('cobros', public.cobros_de_courier(auth.uid()),
    'liquidaciones', coalesce((select jsonb_agg(x order by x.en desc) from (select recibido_en en, efectivo_recibido, diferencia, otros_medios from public.liquidaciones
       where courier_id = auth.uid() order by recibido_en desc limit 20) x),'[]'),
    'entregas', coalesce((select jsonb_agg(x order by x.en desc) from (select e.entregado_en en, g.numero guia, g.ciudad_destino ciudad, e.recibe_nombre recibio from public.entregas e
       join public.guias g on g.id = e.guia_id where e.courier_id = auth.uid() order by e.entregado_en desc limit 40) x),'[]'));
end $$;

create function puede_liquidar() returns boolean language sql stable security definer set search_path = '' as $$
  select public.mi_rol() = 'admin' or (public.mi_rol() = 'oficina' and exists (select 1 from public.oficinas where id = public.mi_oficina() and es_matriz))
$$;

create function couriers_por_liquidar() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.puede_liquidar(), false) then raise exception 'Los couriers liquidan en la oficina matriz' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'nombre',c.nombre,'cobros',public.cobros_de_courier(c.id)) order by c.nombre)
    from public.perfiles c where exists (select 1 from public.pagos p where p.courier_id = c.id and p.oficina_id is null)), '[]');
end $$;

-- p: id, courier_id, pagos (ids que se vieron en pantalla), efectivo_recibido, observacion
create function liquidar_courier(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_ids uuid[]; v_of uuid; v_efe numeric; v_otr numeric; n int; v_rec numeric := (p->>'efectivo_recibido')::numeric;
begin
  if not coalesce(public.puede_liquidar(), false) then raise exception 'Los couriers liquidan en la oficina matriz' using errcode = '42501'; end if;
  if exists (select 1 from public.liquidaciones where id = v_id) then return jsonb_build_object('repetida',true); end if;
  select id into v_of from public.oficinas where es_matriz;
  if v_of is null then raise exception 'Define cuál es la oficina matriz'; end if;
  select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(p->'pagos') x;
  perform 1 from public.pagos where id = any(v_ids) order by id for update;
  select count(*), coalesce(sum(monto) filter (where forma = 'efectivo'),0), coalesce(sum(monto) filter (where forma <> 'efectivo'),0) into n, v_efe, v_otr
    from public.pagos where id = any(v_ids) and courier_id = (p->>'courier_id')::uuid and oficina_id is null;
  if n = 0 or n <> cardinality(v_ids) then raise exception 'Los cobros cambiaron. Actualiza la pantalla e intenta de nuevo'; end if;
  if v_rec is null or v_rec < 0 then raise exception 'Escribe el efectivo recibido'; end if;
  if v_rec <> v_efe and length(trim(coalesce(p->>'observacion',''))) < 5 then raise exception 'Hay una diferencia de $%: explica el motivo', v_rec - v_efe; end if;
  insert into public.liquidaciones(id, courier_id, oficina_id, efectivo_sistema, efectivo_recibido, otros_medios, observacion, recibido_por)
    values (v_id, (p->>'courier_id')::uuid, v_of, v_efe, v_rec, v_otr, nullif(trim(p->>'observacion'),''), auth.uid());
  update public.pagos set oficina_id = v_of, liquidacion_id = v_id, recibido_en = now() where id = any(v_ids);
  return jsonb_build_object('repetida',false,'diferencia',v_rec - v_efe);
end $$;

alter table liquidaciones enable row level security;
revoke all on liquidaciones from anon, authenticated;
grant select on liquidaciones to authenticated;
create policy leer on liquidaciones for select to authenticated using (mi_rol() = 'admin' or (mi_rol() = 'oficina' and oficina_id = mi_oficina()));
revoke execute on function cuidar_matriz(), asignar_courier(uuid[],uuid), cobros_de_courier(uuid), mi_caja(), puede_liquidar(), couriers_por_liquidar(), liquidar_courier(jsonb) from public, anon, authenticated;
grant execute on function asignar_courier(uuid[],uuid), mi_caja(), puede_liquidar(), couriers_por_liquidar(), liquidar_courier(jsonb) to authenticated;
