-- 0003 · RLS y permisos. Principio: todo cerrado; se abre lo mínimo por rol.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop; end $$;
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function rastrear_guia(text) to anon, authenticated;
grant execute on function mi_rol(), mi_oficina(), courier_tiene_guia(uuid), crear_guia(jsonb), recibir_en_bodega(text,timestamptz), inventario_bodega(),
  couriers_de_mi_oficina(), despachar(jsonb), mis_entregas(), registrar_entrega(jsonb), reportar_novedad(uuid,text,timestamptz),
  programar_recoleccion(jsonb), cambiar_recoleccion(uuid,text,date,text,uuid,text), courier_tiene_recoleccion(uuid), mis_recolecciones(), registrar_recoleccion(jsonb),
  recoleccion_fallida(uuid,text), registrar_cobro(uuid,numeric,forma_pago,text), reporte_caja(date,date,uuid), cerrar_caja(date,numeric,text), anular_guia(uuid,text),
  tablero_gerencial(date,date,uuid,text,estado_guia), guardar_firma(text,text,date) to authenticated;

-- Catálogos: lectura para el personal, edición solo del administrador
grant select on provincias, oficinas, puntos_emision, servicios, empresa, perfiles to authenticated;
grant insert, update on oficinas, puntos_emision, servicios, perfiles to authenticated;
grant insert, update (ruc, razon_social, nombre_comercial, direccion_matriz, obligado_contabilidad, contribuyente_especial, agente_retencion,
  regimen_rimpe, ambiente, emision_activa, tope_consumidor_final) on empresa to authenticated;
create policy leer on provincias     for select to authenticated using (mi_rol() is not null);
create policy leer on oficinas       for select to authenticated using (mi_rol() is not null);
create policy leer on puntos_emision for select to authenticated using (mi_rol() is not null);
create policy leer on servicios      for select to authenticated using (mi_rol() is not null);
create policy leer on empresa        for select to authenticated using (mi_rol() in ('admin','oficina'));
create policy leer on perfiles       for select to authenticated using (id = auth.uid() or mi_rol() = 'admin');
create policy admin_oficinas  on oficinas       for all to authenticated using (mi_rol() = 'admin') with check (mi_rol() = 'admin');
create policy admin_puntos    on puntos_emision for all to authenticated using (mi_rol() = 'admin') with check (mi_rol() = 'admin');
create policy admin_servicios on servicios      for all to authenticated using (mi_rol() = 'admin') with check (mi_rol() = 'admin');
create policy admin_empresa   on empresa        for all to authenticated using (mi_rol() = 'admin') with check (mi_rol() = 'admin');
create policy admin_perfiles  on perfiles       for all to authenticated using (mi_rol() = 'admin') with check (mi_rol() = 'admin');

-- Clientes: compartidos entre oficinas; el crédito solo lo aprueba el administrador
grant select, insert, update on clientes, cliente_direcciones to authenticated;
create policy personal on clientes            for all to authenticated using (mi_rol() in ('admin','oficina')) with check (mi_rol() in ('admin','oficina'));
create policy personal on cliente_direcciones for all to authenticated using (mi_rol() in ('admin','oficina')) with check (mi_rol() in ('admin','oficina'));
create function proteger_credito() returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and public.mi_rol() is distinct from 'admin' then
    if tg_op = 'INSERT' then new.credito_aprobado := false; new.cupo_credito := 0;
    elsif (new.credito_aprobado, new.cupo_credito, new.dias_credito) is distinct from (old.credito_aprobado, old.cupo_credito, old.dias_credito) then
      raise exception 'Solo el administrador aprueba el crédito' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger proteger_credito before insert or update on clientes for each row execute function proteger_credito();

-- Operación: solo lectura directa; se escribe por funciones. Bodega y courier leen por funciones sin datos financieros.
grant select on recolecciones, guias, guia_eventos, facturas, factura_detalles, entregas, entrega_fotos, pagos, cierres_caja, despachos, despacho_guias to authenticated;
create policy leer on guias            for select to authenticated using (mi_rol() = 'admin' or (mi_rol() = 'oficina' and oficina_origen_id = mi_oficina()));
create policy leer on recolecciones    for select to authenticated using (mi_rol() = 'admin' or (mi_rol() = 'oficina' and oficina_id = mi_oficina()));
create policy leer on facturas         for select to authenticated using (mi_rol() = 'admin' or (mi_rol() = 'oficina' and oficina_id = mi_oficina()));
create policy leer on pagos            for select to authenticated using (mi_rol() = 'admin' or (mi_rol() = 'oficina' and oficina_id = mi_oficina()));
create policy leer on cierres_caja     for select to authenticated using (mi_rol() = 'admin' or (mi_rol() = 'oficina' and oficina_id = mi_oficina()));
create policy leer on despachos        for select to authenticated using (mi_rol() = 'admin' or (mi_rol() = 'bodega' and oficina_id = mi_oficina()));
create policy leer on guia_eventos     for select to authenticated using (exists (select 1 from guias g where g.id = guia_id));
create policy leer on factura_detalles for select to authenticated using (exists (select 1 from facturas f where f.id = factura_id));
create policy leer on entregas         for select to authenticated using (exists (select 1 from guias g where g.id = guia_id));
create policy leer on entrega_fotos    for select to authenticated using (exists (select 1 from entregas e where e.id = entrega_id));
create policy leer on despacho_guias   for select to authenticated using (exists (select 1 from despachos d where d.id = despacho_id));

-- Archivos: buckets privados
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values
  ('entregas','entregas',false,3145728,array['image/jpeg']), ('firmas','firmas',false,1048576,null), ('comprobantes','comprobantes',false,2097152,null);
create policy pod_subir on storage.objects for insert to authenticated with check (bucket_id = 'entregas'
  and case when (storage.foldername(name))[1] ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
           then public.courier_tiene_guia(((storage.foldername(name))[1])::uuid) or public.courier_tiene_recoleccion(((storage.foldername(name))[1])::uuid) else false end);
create policy pod_ver on storage.objects for select to authenticated using (bucket_id = 'entregas'
  and (exists (select 1 from public.entrega_fotos f where f.ruta = name) or exists (select 1 from public.recolecciones r where r.foto_ruta = name)));
create policy firma_subir on storage.objects for insert to authenticated with check (bucket_id = 'firmas' and public.mi_rol() = 'admin');
-- sin política de lectura en "firmas": solo el servicio de emisión (service_role) puede abrir el .p12
