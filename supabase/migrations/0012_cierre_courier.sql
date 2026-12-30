-- 0012 · Cierre del courier: cuenta billetes y monedas y lo envía a la matriz, que verifica vouchers y efectivo al recibir.
create table cierres_courier (
  id              uuid primary key,
  courier_id      uuid not null references perfiles,
  conteo          jsonb not null,                      -- {"2000": 3, "25": 4}: valor en centavos → cantidad
  contado         numeric(12,2) not null check (contado >= 0),
  esperado        numeric(12,2) not null,              -- cobrado en efectivo menos gastos y transferido, al enviar
  observacion     text,
  enviado_en      timestamptz not null default now(),
  liquidacion_id  uuid references liquidaciones,
  check (contado = greatest(esperado, 0) or length(trim(coalesce(observacion,''))) >= 5)
);
create unique index un_cierre_pendiente on cierres_courier (courier_id) where liquidacion_id is null;
create index on cierres_courier (liquidacion_id);
alter table cierres_courier enable row level security;
revoke all on cierres_courier from anon, authenticated;
grant select on cierres_courier to authenticated;
create policy leer on cierres_courier for select to authenticated using (courier_id = auth.uid() or puede_liquidar());

create function cierre_pendiente(p_courier uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('conteo',conteo,'contado',contado,'esperado',esperado,'observacion',observacion,'en',enviado_en) from public.cierres_courier where courier_id = p_courier and liquidacion_id is null
$$;

-- p: id, conteo, observacion. Volver a enviar reemplaza el cierre que la matriz aún no recibe
create function enviar_cierre(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_yo uuid := auth.uid(); v_con numeric; v_esp numeric; v_dif numeric; v_obs text := nullif(trim(p->>'observacion'),''); v_conteo jsonb := coalesce(p->'conteo','{}');
begin
  perform public.exigir_rol('courier');
  if exists (select 1 from public.cierres_courier where id = (p->>'id')::uuid and liquidacion_id is not null) then raise exception 'La matriz ya recibió este cierre'; end if;
  if exists (select 1 from jsonb_each_text(v_conteo) where key not in ('10000','5000','2000','1000','500','100','50','25','10','5','1') or value !~ '^\d{1,5}$') then raise exception 'Revisa las cantidades de billetes y monedas'; end if;
  select round(coalesce(sum(key::numeric * value::numeric),0) / 100, 2) into v_con from jsonb_each_text(v_conteo);
  if not exists (select 1 from public.pagos where courier_id = v_yo and oficina_id is null) and not exists (select 1 from public.gastos where courier_id = v_yo and liquidacion_id is null)
     and not exists (select 1 from public.depositos where courier_id = v_yo and liquidacion_id is null) then raise exception 'No tienes dinero por liquidar'; end if;
  v_esp := coalesce((select sum(monto) from public.pagos where courier_id = v_yo and oficina_id is null and forma = 'efectivo'),0)
         - coalesce((select sum(monto) from public.gastos where courier_id = v_yo and liquidacion_id is null),0)
         - coalesce((select sum(monto) from public.depositos where courier_id = v_yo and liquidacion_id is null),0);
  v_dif := v_con - greatest(v_esp, 0);
  if v_dif <> 0 and length(coalesce(v_obs,'')) < 5 then raise exception 'No cuadra: % $%. Vuelve a contar o explica el motivo', case when v_dif < 0 then 'faltan' else 'sobran' end, abs(v_dif); end if;
  insert into public.cierres_courier(id, courier_id, conteo, contado, esperado, observacion) values ((p->>'id')::uuid, v_yo, v_conteo, v_con, v_esp, v_obs)
    on conflict (courier_id) where liquidacion_id is null do update set conteo = excluded.conteo, contado = excluded.contado, esperado = excluded.esperado, observacion = excluded.observacion, enviado_en = now();
  return jsonb_build_object('contado',v_con,'diferencia',v_dif);
end $$;

-- al registrar la liquidación, el cierre del courier queda unido a ella
create function unir_cierre() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.cierres_courier set liquidacion_id = new.id where courier_id = new.courier_id and liquidacion_id is null;
  return new;
end $$;
create trigger unir_cierre after insert on liquidaciones for each row execute function unir_cierre();

create or replace function couriers_por_liquidar() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.puede_liquidar(), false) then raise exception 'Los couriers liquidan en la oficina matriz' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'nombre',c.nombre,'cobros',public.cobros_de_courier(c.id),'gastos',public.gastos_de_courier(c.id),'depositos',public.depositos_de_courier(c.id),'cierre',public.cierre_pendiente(c.id),
      'guias_por_entregar',(select count(*) from public.entregas e where e.courier_id = c.id and e.verificada_en is null)) order by c.nombre)
    from public.perfiles c where exists (select 1 from public.pagos p where p.courier_id = c.id and p.oficina_id is null)
      or exists (select 1 from public.gastos g where g.courier_id = c.id and g.liquidacion_id is null)
      or exists (select 1 from public.depositos d where d.courier_id = c.id and d.liquidacion_id is null)), '[]');
end $$;

create or replace function mi_caja() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('courier');
  return jsonb_build_object('cobros', public.cobros_de_courier(auth.uid()), 'gastos', public.gastos_de_courier(auth.uid()), 'depositos', public.depositos_de_courier(auth.uid()), 'cierre', public.cierre_pendiente(auth.uid()),
    'depositos_previos', coalesce((select jsonb_agg(x order by x.en desc) from (select depositado_en en, destino, monto, voucher referencia, estado from public.depositos
       where courier_id = auth.uid() and liquidacion_id is not null order by depositado_en desc limit 20) x),'[]'),
    'liquidaciones', coalesce((select jsonb_agg(x order by x.en desc) from (select recibido_en en, efectivo_recibido, gastos, depositos, diferencia, otros_medios from public.liquidaciones
       where courier_id = auth.uid() order by recibido_en desc limit 20) x),'[]'),
    'entregas', coalesce((select jsonb_agg(x order by x.en desc) from (select e.entregado_en en, g.numero guia, g.ciudad_destino ciudad, e.recibe_nombre recibio, e.verificada_en is not null verificada from public.entregas e
       join public.guias g on g.id = e.guia_id where e.courier_id = auth.uid() order by e.entregado_en desc limit 60) x),'[]'));
end $$;

revoke execute on function cierre_pendiente(uuid), enviar_cierre(jsonb), unir_cierre() from public, anon, authenticated;
grant execute on function enviar_cierre(jsonb) to authenticated;
