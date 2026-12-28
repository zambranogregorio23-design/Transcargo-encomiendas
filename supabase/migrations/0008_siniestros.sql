-- 0008 · Siniestros: bodega reporta mercadería dañada con foto de la guía; la oficina de origen, la matriz y gerencia verifican.
create type estado_siniestro as enum ('reportado','confirmado','descartado');
create table siniestros (
  id                 uuid primary key,                -- lo genera el teléfono: reintentar no duplica
  numero             bigint generated always as identity unique,
  guia_id            uuid not null references guias,
  oficina_origen_id  uuid not null references oficinas,
  bodega_id          uuid not null references oficinas,
  tipo               text not null check (tipo in ('Rota','Golpeada o abollada','Mojada','Derramada','Empaque abierto o roto','Contenido incompleto','Otro')),
  bultos_afectados   smallint not null check (bultos_afectados > 0),
  detalle            text,
  fotos              text[] not null check (cardinality(fotos) between 1 and 4),
  reportado_por      uuid not null references perfiles,
  ocurrio_en         timestamptz not null,
  creado_en          timestamptz not null default now(),
  estado             estado_siniestro not null default 'reportado',
  resolucion         text,
  verificado_por     uuid references perfiles,
  verificado_en      timestamptz,
  check (tipo <> 'Otro' or length(trim(coalesce(detalle,''))) >= 3),
  check (estado = 'reportado' or (verificado_en is not null and length(trim(coalesce(resolucion,''))) >= 5))
);
create index on siniestros (guia_id);
create index on siniestros (oficina_origen_id, creado_en desc);
create index on siniestros (bodega_id, creado_en desc);
alter table siniestros enable row level security;
revoke all on siniestros from anon, authenticated;
grant select on siniestros to authenticated;
create policy leer on siniestros for select to authenticated using (puede_liquidar()
  or (mi_rol() = 'oficina' and oficina_origen_id = mi_oficina()) or (mi_rol() = 'bodega' and bodega_id = mi_oficina()));

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values ('siniestros','siniestros',false,3145728,array['image/jpeg']);
create policy siniestro_subir on storage.objects for insert to authenticated with check (bucket_id = 'siniestros' and (storage.foldername(name))[1] = auth.uid()::text and public.mi_rol() = 'bodega');
create policy siniestro_ver on storage.objects for select to authenticated using (bucket_id = 'siniestros' and exists (select 1 from public.siniestros s where name = any(s.fotos)));

-- p: id, codigo, tipo, bultos_afectados, detalle, ocurrio, fotos ['guia','dano1',…]
create function reportar_siniestro(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; g public.guias; v_of uuid := public.mi_oficina(); v_num bigint; v_fotos text[]; v_b int := coalesce((p->>'bultos_afectados')::int, 1);
begin
  perform public.exigir_rol('bodega');
  if v_of is null then raise exception 'Tu usuario no tiene bodega asignada'; end if;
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
  insert into public.siniestros(id, guia_id, oficina_origen_id, bodega_id, tipo, bultos_afectados, detalle, fotos, reportado_por, ocurrio_en)
    values (v_id, g.id, g.oficina_origen_id, v_of, p->>'tipo', v_b, nullif(trim(p->>'detalle'),''), v_fotos, auth.uid(), least(coalesce((p->>'ocurrio')::timestamptz, now()), now()))
    returning numero into v_num;
  return jsonb_build_object('numero',v_num,'guia',g.numero,'repetido',false);
end $$;

create function siniestros_visibles(p_guia text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rol public.rol_usuario := public.mi_rol(); v_of uuid := public.mi_oficina(); v_todo boolean := coalesce(public.puede_liquidar(), false);
begin
  perform public.exigir_rol('admin','oficina','bodega');
  return coalesce((select jsonb_agg(x.s order by x.pend desc, x.creado_en desc) from (
    select s.creado_en, s.estado = 'reportado' pend, jsonb_build_object('id',s.id,'numero',s.numero,'guia',g.numero,'estado',s.estado,'tipo',s.tipo,'bultos_afectados',s.bultos_afectados,'bultos',g.bultos,
      'detalle',s.detalle,'fotos',s.fotos,'en',s.ocurrio_en,'reporto',r.nombre,'bodega',b.nombre,'origen',o.nombre,'contenido',g.descripcion,'fragil',g.fragil,'estado_guia',g.estado,
      'destinatario',g.destinatario_nombre,'ciudad',g.ciudad_destino,'remitente',case when v_rol <> 'bodega' then c.razon_social end,'remitente_telefono',case when v_rol <> 'bodega' then c.telefono end,
      'valor_declarado',case when v_rol <> 'bodega' then g.valor_declarado end,'resolucion',s.resolucion,'verifico',v.nombre,'verificado_en',s.verificado_en) s
    from public.siniestros s join public.guias g on g.id = s.guia_id join public.oficinas o on o.id = s.oficina_origen_id join public.oficinas b on b.id = s.bodega_id
      join public.clientes c on c.id = g.remitente_id join public.perfiles r on r.id = s.reportado_por left join public.perfiles v on v.id = s.verificado_por
    where (v_todo or (v_rol = 'oficina' and s.oficina_origen_id = v_of) or (v_rol = 'bodega' and s.bodega_id = v_of)) and (p_guia is null or g.numero = p_guia)
    order by s.estado = 'reportado' desc, s.creado_en desc limit 200) x), '[]');
end $$;

create function verificar_siniestro(p_id uuid, p_estado public.estado_siniestro, p_resolucion text) returns void language plpgsql security definer set search_path = '' as $$
declare s public.siniestros;
begin
  perform public.exigir_rol('admin','oficina');
  select * into s from public.siniestros where id = p_id for update;
  if s.id is null or not (coalesce(public.puede_liquidar(), false) or s.oficina_origen_id = public.mi_oficina()) then raise exception 'Este siniestro pertenece a otra oficina' using errcode = '42501'; end if;
  if p_estado is null or p_estado = 'reportado' then raise exception 'Elige el resultado'; end if;
  if length(trim(coalesce(p_resolucion,''))) < 5 then raise exception 'Explica qué se decidió'; end if;
  if s.estado <> 'reportado' and public.mi_rol() <> 'admin' then raise exception 'Ya fue verificado. Solo gerencia puede cambiar el resultado'; end if;
  update public.siniestros set estado = p_estado, resolucion = trim(p_resolucion), verificado_por = auth.uid(), verificado_en = now() where id = p_id;
end $$;

revoke execute on function reportar_siniestro(jsonb), siniestros_visibles(text), verificar_siniestro(uuid,estado_siniestro,text) from public, anon, authenticated;
grant execute on function reportar_siniestro(jsonb), siniestros_visibles(text), verificar_siniestro(uuid,estado_siniestro,text) to authenticated;
