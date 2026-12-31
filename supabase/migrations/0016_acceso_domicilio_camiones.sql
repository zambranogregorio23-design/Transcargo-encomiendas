-- 0016 · Acceso con cédula, domicilio del empleado y camiones con su pago mensual.

-- ═════════ Usuarios ═════════ con qué entra cada uno (solo gerencia). La cédula se guarda como correo interno que no recibe mensajes
create function usuarios_lista() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin');
  return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'nombre',p.nombre,'rol',p.rol,'activo',p.activo,'oficina_id',p.oficina_id,
      'usuario',regexp_replace(u.email,'@transcargo-encomiendas\.netlify\.app$',''),'oficina',case when o.id is not null then jsonb_build_object('nombre',o.nombre) end) order by p.nombre)
    from public.perfiles p join auth.users u on u.id = p.id left join public.oficinas o on o.id = p.oficina_id), '[]');
end $$;

-- ═════════ Domicilio ═════════ dato personal: solo gerencia
alter table empleados add column casa_foto text, add column casa_lat double precision check (casa_lat between -90 and 90), add column casa_lng double precision check (casa_lng between -180 and 180),
  add constraint casa_completa check ((casa_lat is null) = (casa_lng is null));
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values ('domicilios','domicilios',false,3145728,array['image/jpeg']);
create policy casa_subir on storage.objects for insert to authenticated with check (bucket_id = 'domicilios' and public.mi_rol() = 'admin');
create policy casa_ver on storage.objects for select to authenticated using (bucket_id = 'domicilios' and public.mi_rol() = 'admin');
create policy casa_borrar on storage.objects for delete to authenticated using (bucket_id = 'domicilios' and public.mi_rol() = 'admin');

-- ═════════ Camiones ═════════
create table camiones (
  id                    uuid primary key default gen_random_uuid(),
  placa                 text not null unique check (placa ~ '^[A-Z]{2,3}-\d{3,4}$'),
  anio                  smallint not null check (anio between 1950 and 2100),
  marca                 text not null check (length(trim(marca)) >= 2),
  modelo                text,
  color                 text,
  tipo                  text,
  capacidad_tn          numeric(6,2) check (capacidad_tn > 0),
  chasis                text not null unique check (chasis ~ '^[A-Z0-9-]{5,25}$'),
  motor                 text,
  chofer                text not null check (length(trim(chofer)) >= 5),
  chofer_cedula         text,
  chofer_telefono       text,
  licencia_vence        date,
  propietario           text,
  propietario_cedula    text,
  propietario_telefono  text,
  matricula_vence       date,
  seguro_vence          date,
  valor_mensual         numeric(12,2) not null check (valor_mensual > 0),
  activo                boolean not null default true,
  notas                 text,
  creado_en             timestamptz not null default now()
);
create table camion_meses (       -- valor pactado de cada mes: cambiar la ficha no altera los meses ya pagados
  camion_id uuid not null references camiones, mes date not null check (extract(day from mes) = 1), valor numeric(12,2) not null, primary key (camion_id, mes)
);
create table camion_pagos (
  id              uuid primary key,                -- lo genera la app: reintentar no duplica
  camion_id       uuid not null,
  mes             date not null,
  tipo            text not null check (tipo in ('total','parcial','adelanto')),
  monto           numeric(12,2) not null check (monto > 0),
  forma           forma_pago not null,
  referencia      text,
  nota            text,
  pagado_el       date not null,
  registrado_por  uuid not null references perfiles,
  anulado_en      timestamptz,
  anulado_motivo  text,
  creado_en       timestamptz not null default now(),
  foreign key (camion_id, mes) references camion_meses
);
create index on camion_pagos (camion_id, mes);
create index on camion_pagos (registrado_por);
alter table camiones enable row level security; alter table camion_meses enable row level security; alter table camion_pagos enable row level security;
revoke all on camiones, camion_meses, camion_pagos from anon, authenticated;
grant select, insert, update on camiones to authenticated; grant select on camion_meses, camion_pagos to authenticated;
create policy gerencia on camiones for all to authenticated using (mi_rol() = 'admin') with check (mi_rol() = 'admin');
create policy gerencia on camion_meses for select to authenticated using (mi_rol() = 'admin');
create policy gerencia on camion_pagos for select to authenticated using (mi_rol() = 'admin');

-- p: id, camion_id, mes (AAAA-MM-01), tipo, monto (se ignora si es total), forma, referencia, nota, pagado_el
create function pagar_camion(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_mes date := date_trunc('month', (p->>'mes')::date)::date; c public.camiones; v_pagado numeric; v_valor numeric; v_falta numeric; v_monto numeric; v_hoy date := (now() at time zone 'America/Guayaquil')::date;
begin
  perform public.exigir_rol('admin');
  select * into c from public.camiones where id = (p->>'camion_id')::uuid for update;
  if c.id is null then raise exception 'El camión no existe'; end if;
  if exists (select 1 from public.camion_pagos where id = v_id) then return jsonb_build_object('repetido',true); end if;
  if v_mes is null or v_mes > v_hoy + 366 then raise exception 'Revisa el mes'; end if;
  if (p->>'pagado_el')::date > v_hoy then raise exception 'La fecha de pago no puede ser futura'; end if;
  if p->>'forma' = 'transferencia' and length(trim(coalesce(p->>'referencia',''))) < 3 then raise exception 'Escribe el número de la transferencia'; end if;
  select coalesce(sum(monto),0) into v_pagado from public.camion_pagos where camion_id = c.id and mes = v_mes and anulado_en is null;
  insert into public.camion_meses values (c.id, v_mes, c.valor_mensual)
    on conflict (camion_id, mes) do update set valor = case when v_pagado = 0 then excluded.valor else public.camion_meses.valor end returning valor into v_valor;
  v_falta := v_valor - v_pagado;
  if v_falta <= 0 then raise exception 'Ese mes ya está pagado por completo'; end if;
  v_monto := case when p->>'tipo' = 'total' then v_falta else round((p->>'monto')::numeric, 2) end;
  if v_monto is null or v_monto <= 0 then raise exception 'Escribe el valor pagado'; end if;
  if v_monto > v_falta then raise exception 'Es más de lo que falta de ese mes: $%', v_falta; end if;
  insert into public.camion_pagos(id, camion_id, mes, tipo, monto, forma, referencia, nota, pagado_el, registrado_por)
    values (v_id, c.id, v_mes, p->>'tipo', v_monto, (p->>'forma')::public.forma_pago, nullif(trim(p->>'referencia'),''), nullif(trim(p->>'nota'),''), coalesce((p->>'pagado_el')::date, v_hoy), auth.uid());
  return jsonb_build_object('monto',v_monto,'falta',v_falta - v_monto,'repetido',false);
end $$;

create function anular_pago_camion(p_id uuid, p_motivo text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin');
  if length(trim(coalesce(p_motivo,''))) < 5 then raise exception 'Escribe el motivo'; end if;
  update public.camion_pagos set anulado_en = now(), anulado_motivo = trim(p_motivo) where id = p_id and anulado_en is null;
  if not found then raise exception 'El pago no existe o ya está anulado'; end if;
end $$;

-- placas y choferes para dar salida, sin mostrar valores ni datos del dueño
create function camiones_viaje() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin','bodega');
  return coalesce((select jsonb_agg(jsonb_build_object('placa',placa,'chofer',chofer) order by placa) from public.camiones where activo), '[]');
end $$;
revoke execute on function usuarios_lista(), pagar_camion(jsonb), anular_pago_camion(uuid,text), camiones_viaje() from public, anon, authenticated;
grant execute on function usuarios_lista(), pagar_camion(jsonb), anular_pago_camion(uuid,text), camiones_viaje() to authenticated;
