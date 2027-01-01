-- 0018 · Gerencia edita a cualquier usuario: nombre, rol y oficina (el correo o cédula y la contraseña, en la función `usuarios`).
create function editar_usuario(p_id uuid, p_nombre text, p_rol text default null, p_oficina uuid default null) returns void language plpgsql security definer set search_path = '' as $$
declare u public.perfiles; v_rol public.rol_usuario;
begin
  perform public.exigir_rol('admin');
  if length(trim(coalesce(p_nombre,''))) < 3 then raise exception 'Escribe el nombre'; end if;
  if p_id <> auth.uid() and exists (select 1 from public.proveedores where user_id = p_id) then raise exception 'No puedes editar la cuenta del proveedor del sistema'; end if;
  select * into u from public.perfiles where id = p_id for update;
  if u.id is null then                                                   -- usuario de un cliente a crédito: nunca recibe rol de personal
    if p_oficina is null then raise exception 'Elige la oficina'; end if;
    update public.accesos_cliente set nombre = trim(p_nombre), oficina_id = p_oficina where user_id = p_id;
    if not found then raise exception 'El usuario no existe'; end if;
    return;
  end if;
  v_rol := coalesce(p_rol::public.rol_usuario, u.rol);
  if v_rol <> u.rol then
    if p_id = auth.uid() then raise exception 'No puedes cambiar tu propio rol'; end if;
    if u.rol = 'courier' and (exists (select 1 from public.guias where courier_id = p_id and estado in ('en_bodega','en_ruta','novedad'))
      or exists (select 1 from public.recolecciones where courier_id = p_id and estado = 'programada')
      or exists (select 1 from public.pagos where courier_id = p_id and liquidacion_id is null) or exists (select 1 from public.gastos where courier_id = p_id and liquidacion_id is null)
      or exists (select 1 from public.depositos where courier_id = p_id and liquidacion_id is null)) then
      raise exception 'Este courier tiene guías o dinero pendientes. Reasigna sus guías y cierra su caja antes de cambiarle el rol'; end if;
  end if;
  if v_rol = 'oficina' and p_oficina is null then raise exception 'Elige la oficina'; end if;
  update public.perfiles set nombre = trim(p_nombre), rol = v_rol, oficina_id = case when v_rol = 'oficina' then p_oficina when v_rol = 'admin' then coalesce(p_oficina, oficina_id) end where id = p_id;
end $$;
revoke execute on function editar_usuario(uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function editar_usuario(uuid,text,text,uuid) to authenticated;
