-- 0013 · Gerencia revisa los cierres de caja: por oficina, consolidado, con filtros y verificación.
alter table cierres_caja add column revision text check (revision in ('verificado','observado'));
alter table cierres_caja add column revision_nota text;
alter table cierres_caja add column revisado_por uuid references perfiles;
alter table cierres_caja add column revisado_en timestamptz;
alter table cierres_caja add constraint observacion_explicada check (revision is distinct from 'observado' or length(trim(coalesce(revision_nota,''))) >= 5);

-- una fila por oficina y día con movimiento o cierre; los días sin cerrar se calculan al momento
create function cierres_gerencia(p_desde date, p_hasta date, p_oficina uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin');
  if p_desde is null or p_hasta is null or p_desde > p_hasta then raise exception 'Revisa las fechas'; end if;
  if p_hasta - p_desde > 366 then raise exception 'Elige un período de hasta un año'; end if;
  return coalesce((with pg as (
      select oficina_id o, (recibido_en at time zone 'America/Guayaquil')::date f, coalesce(sum(monto) filter (where forma = 'efectivo'),0) efe, coalesce(sum(monto) filter (where forma = 'transferencia'),0) tra, coalesce(sum(monto) filter (where forma = 'tarjeta'),0) tar
      from public.pagos where oficina_id is not null and recibido_en >= p_desde::timestamp at time zone 'America/Guayaquil' and recibido_en < (p_hasta + 1)::timestamp at time zone 'America/Guayaquil' group by 1, 2),
    ga as (select l.oficina_id o, (x.caja_en at time zone 'America/Guayaquil')::date f, sum(x.monto) m from public.gastos x join public.liquidaciones l on l.id = x.liquidacion_id where x.estado = 'aprobado' group by 1, 2),
    de as (select l.oficina_id o, (x.caja_en at time zone 'America/Guayaquil')::date f, sum(x.monto) m from public.depositos x join public.liquidaciones l on l.id = x.liquidacion_id where x.estado = 'aprobado' group by 1, 2),
    re as (select l.oficina_id o, (coalesce((select min(p.recibido_en) from public.pagos p where p.liquidacion_id = l.id), l.recibido_en) at time zone 'America/Guayaquil')::date f,
        jsonb_agg(jsonb_build_object('courier',u.nombre,'en',l.recibido_en,'recibido',l.efectivo_recibido,'depositos',l.depositos,'gastos',l.gastos,'otros',l.otros_medios,'diferencia',l.diferencia,'observacion',l.observacion) order by l.recibido_en) l
      from public.liquidaciones l join public.perfiles u on u.id = l.courier_id group by 1, 2),
    k as (select o, f from pg union select o, f from ga union select o, f from de union select o, f from re union select oficina_id, fecha from public.cierres_caja)
    select jsonb_agg(jsonb_build_object('oficina_id',k.o,'oficina',ofi.nombre,'fecha',k.f,'efectivo',coalesce(pg.efe,0),'transferencia',coalesce(pg.tra,0),'tarjeta',coalesce(pg.tar,0),
        'gastos',coalesce(ga.m,0),'depositos',coalesce(de.m,0),'debe',coalesce(c.efectivo_sistema, coalesce(pg.efe,0) - coalesce(ga.m,0) - coalesce(de.m,0)),'contado',c.efectivo_contado,'diferencia',c.diferencia,
        'observacion',c.observacion,'cerro',cu.nombre,'cerrado_en',c.cerrado_en,'estado',case when c.oficina_id is null then 'sin_cerrar' else coalesce(c.revision,'por_verificar') end,
        'nota',c.revision_nota,'reviso',ru.nombre,'revisado_en',c.revisado_en,'recaudos',coalesce(re.l,'[]')) order by k.f desc, ofi.nombre)
    from k join public.oficinas ofi on ofi.id = k.o left join pg on pg.o = k.o and pg.f = k.f left join ga on ga.o = k.o and ga.f = k.f left join de on de.o = k.o and de.f = k.f left join re on re.o = k.o and re.f = k.f
      left join public.cierres_caja c on c.oficina_id = k.o and c.fecha = k.f left join public.perfiles cu on cu.id = c.cerrado_por left join public.perfiles ru on ru.id = c.revisado_por
    where k.f between p_desde and p_hasta and (p_oficina is null or k.o = p_oficina)), '[]');
end $$;

create function revisar_cierre(p_oficina uuid, p_fecha date, p_revision text, p_nota text default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.exigir_rol('admin');
  if p_revision is null or p_revision not in ('verificado','observado') then raise exception 'Elige el resultado'; end if;
  if p_revision = 'observado' and length(trim(coalesce(p_nota,''))) < 5 then raise exception 'Escribe qué debe revisar la oficina'; end if;
  update public.cierres_caja set revision = p_revision, revision_nota = nullif(trim(p_nota),''), revisado_por = auth.uid(), revisado_en = now() where oficina_id = p_oficina and fecha = p_fecha;
  if not found then raise exception 'Esa oficina aún no cierra la caja de ese día'; end if;
end $$;

revoke execute on function cierres_gerencia(date,date,uuid), revisar_cierre(uuid,date,text,text) from public, anon, authenticated;
grant execute on function cierres_gerencia(date,date,uuid), revisar_cierre(uuid,date,text,text) to authenticated;
