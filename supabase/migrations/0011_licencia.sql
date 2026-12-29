-- 0011 · Licencia de uso: la controla solo el proveedor del sistema. Suspendida = no se aceptan envíos nuevos;
-- lo ya recibido se termina de entregar, cobrar y liquidar, y la información sigue disponible.
create table proveedores (user_id uuid primary key references auth.users on delete cascade);   -- se asigna desde el panel de Supabase, nunca desde la app
create table licencia (
  id              int primary key default 1 check (id = 1),
  cliente         text not null default '',
  contacto        text not null default '',            -- cómo comunicarse con el proveedor
  vence           date,                                -- nulo = sin vencimiento
  dias_aviso      smallint not null default 5 check (dias_aviso between 0 and 60),
  dias_gracia     smallint not null default 5 check (dias_gracia between 0 and 60),
  suspendida      boolean not null default false,
  motivo          text,
  actualizada_en  timestamptz not null default now()
);
insert into licencia default values;
create table licencia_cambios (id bigint generated always as identity primary key, en timestamptz not null default now(), usuario_id uuid, accion text not null, detalle text);
alter table proveedores enable row level security; alter table licencia enable row level security; alter table licencia_cambios enable row level security;
revoke all on proveedores, licencia, licencia_cambios from anon, authenticated;

create function es_proveedor() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.proveedores where user_id = auth.uid())
$$;

create function licencia_situacion() returns text language sql stable security definer set search_path = '' as $$
  select case when suspendida or public.hoy_ec() > vence + dias_gracia then 'suspendida' when public.hoy_ec() > vence then 'gracia'
    when public.hoy_ec() >= vence - dias_aviso then 'por_vencer' else 'activa' end from public.licencia
$$;

create function estado_licencia() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_pro boolean := public.es_proveedor();
begin
  if public.mi_rol() is null and not v_pro then return jsonb_build_object('proveedor',false); end if;
  return (select jsonb_build_object('proveedor',v_pro,'estado',public.licencia_situacion(),'vence',l.vence,'suspende',l.vence + l.dias_gracia + 1,'contacto',l.contacto,'motivo',case when l.suspendida then l.motivo end)
    || case when v_pro then jsonb_build_object('cliente',l.cliente,'dias_aviso',l.dias_aviso,'dias_gracia',l.dias_gracia,'suspendida',l.suspendida,
      'cambios',(select coalesce(jsonb_agg(jsonb_build_object('en',x.en,'accion',x.accion,'detalle',x.detalle) order by x.id desc),'[]') from (select * from public.licencia_cambios order by id desc limit 40) x)) else '{}' end
    from public.licencia l);
end $$;

-- p: accion = datos | renovar | suspender | reactivar
create function administrar_licencia(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.licencia; v_acc text := p->>'accion'; v_meses int; v_det text;
begin
  if not public.es_proveedor() then raise exception 'Solo el proveedor del sistema administra la licencia' using errcode = '42501'; end if;
  select * into l from public.licencia for update;
  if v_acc = 'datos' then
    l.cliente := trim(coalesce(p->>'cliente','')); l.contacto := trim(coalesce(p->>'contacto','')); l.vence := nullif(p->>'vence','')::date;
    l.dias_aviso := (p->>'dias_aviso')::int; l.dias_gracia := (p->>'dias_gracia')::int; v_det := 'Vence: ' || coalesce(to_char(l.vence,'DD/MM/YYYY'),'sin vencimiento') || ', gracia ' || l.dias_gracia || ' días';
  elsif v_acc = 'renovar' then
    v_meses := (p->>'meses')::int; if v_meses is null or v_meses not between 1 and 36 then raise exception 'Elige cuántos meses pagó'; end if;
    -- si paga atrasado dentro de la gracia no pierde ni gana días; si ya estaba suspendido por vencimiento cuenta desde hoy
    l.vence := ((case when l.vence is null or public.hoy_ec() > l.vence + l.dias_gracia then public.hoy_ec() else l.vence end) + make_interval(months => v_meses))::date;
    l.suspendida := false; l.motivo := null; v_det := v_meses || case when v_meses = 1 then ' mes' else ' meses' end || ', vence ' || to_char(l.vence,'DD/MM/YYYY') || coalesce('. ' || nullif(trim(p->>'nota'),''),'');
  elsif v_acc = 'suspender' then
    if length(trim(coalesce(p->>'motivo',''))) < 5 then raise exception 'Escribe el motivo de la suspensión'; end if;
    l.suspendida := true; l.motivo := trim(p->>'motivo'); v_det := l.motivo;
  elsif v_acc = 'reactivar' then
    l.suspendida := false; l.motivo := null;
  else raise exception 'Acción no válida'; end if;
  update public.licencia set cliente = l.cliente, contacto = l.contacto, vence = l.vence, dias_aviso = l.dias_aviso, dias_gracia = l.dias_gracia, suspendida = l.suspendida, motivo = l.motivo, actualizada_en = now() where id = 1;
  insert into public.licencia_cambios(usuario_id, accion, detalle) values (auth.uid(), v_acc, v_det);
  return public.estado_licencia();
end $$;

-- el bloqueo vive en la base: vale para la web, el APK instalado y cualquier otra app
create function exigir_licencia() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.licencia_situacion() = 'suspendida' then
    raise exception 'Servicio suspendido: no se pueden registrar envíos nuevos. Comunícate con tu proveedor%', coalesce(': ' || (select nullif(contacto,'') from public.licencia), '') using errcode = '42501';
  end if;
  return new;
end $$;
create trigger exigir_licencia before insert on guias for each row execute function exigir_licencia();
create trigger exigir_licencia before insert on recolecciones for each row execute function exigir_licencia();

revoke execute on function es_proveedor(), licencia_situacion(), estado_licencia(), administrar_licencia(jsonb), exigir_licencia() from public, anon, authenticated;
grant execute on function estado_licencia(), administrar_licencia(jsonb) to authenticated;
