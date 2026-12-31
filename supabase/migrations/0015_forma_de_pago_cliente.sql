-- 0015 · El cliente elige la forma de pago de su guía: cancelada, por cobrar o a crédito.
-- «Cancelada» no significa cobrada: queda con saldo hasta que la oficina registra el dinero, y sin eso no sale a bodega.
create or replace function crear_guia_cliente(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p->>'id')::uuid; v_cli public.clientes; v_a public.accesos_cliente; v_des uuid; d jsonb := p->'destinatario'; v_nom text := trim(d->>'nombre'); v_ide text := trim(d->>'identificacion');
  v_bul int; v_base numeric; v_iva numeric; v_total numeric; v_num text; n int; v_prov text := p->>'provincia_destino'; g public.guias; v_cond text := coalesce(p->>'condicion','credito');
begin
  perform public.mi_cliente();
  select * into v_a from public.accesos_cliente where user_id = auth.uid();
  select * into v_cli from public.clientes where id = v_a.cliente_id for update;      -- bloquea el cupo
  select * into g from public.guias where id = v_id;
  if g.id is not null then
    if g.remitente_id <> v_cli.id then raise exception 'No tienes permiso para esta acción' using errcode = '42501'; end if;
    return jsonb_build_object('numero',g.numero,'repetida',true);
  end if;
  if v_cond not in ('pagada','al_cobro','credito') then raise exception 'Elige la forma de pago'; end if;
  if v_cond = 'credito' and not v_cli.credito_aprobado then raise exception 'Tu crédito no está activo. Comunícate con la oficina'; end if;
  if length(coalesce(v_nom,'')) < 3 or coalesce(v_ide,'') = '' then raise exception 'Completa el nombre y la identificación de quien recibe'; end if;
  if length(trim(coalesce(p->>'ciudad_destino',''))) < 2 or length(trim(coalesce(p->>'direccion_destino',''))) < 5 then raise exception 'Completa la ciudad y la dirección de entrega'; end if;
  if length(trim(coalesce(p->>'descripcion',''))) < 3 then raise exception 'Describe el contenido'; end if;

  select count(*) into n from jsonb_array_elements(coalesce(p->'lineas','[]'));
  if n = 0 then raise exception 'Indica cuántos bultos envías'; end if;
  if exists (select 1 from jsonb_array_elements(p->'lineas') l where coalesce(l->>'cantidad','') !~ '^[1-9]\d{0,2}$') then raise exception 'Revisa la cantidad de bultos'; end if;
  select count(*), sum((l->>'cantidad')::int), sum((l->>'cantidad')::int * t.precio) into strict v_bul, n, v_base
    from jsonb_array_elements(p->'lineas') l join public.tarifas_cliente t on t.id = (l->>'tarifa_id')::uuid and t.cliente_id = v_cli.id and t.activa and (t.provincia is null or t.provincia = v_prov);
  if v_bul <> jsonb_array_length(p->'lineas') then raise exception 'Una tarifa cambió o no aplica a ese destino. Actualiza la pantalla'; end if;
  v_bul := n;
  if v_bul > 999 then raise exception 'Máximo 999 bultos por guía'; end if;
  select round(v_base * iva_tarifa / 100, 2) into v_iva from public.servicios where codigo = 'CARGA';
  v_total := v_base + coalesce(v_iva,0);
  if v_cond = 'credito' and public.saldo_cliente(v_cli.id) + v_total > v_cli.cupo_credito then
    raise exception 'Supera tu cupo: disponible $%', greatest(v_cli.cupo_credito - public.saldo_cliente(v_cli.id), 0);
  end if;

  select id into v_des from public.clientes where identificacion = v_ide;             -- si ya existe no se modifica su ficha
  if v_des is null then
    insert into public.clientes(tipo_identificacion, identificacion, razon_social, telefono, direccion, creado_por)
      values (d->>'tipo_identificacion', v_ide, v_nom, nullif(trim(d->>'telefono'),''), trim(p->>'direccion_destino') || ', ' || trim(p->>'ciudad_destino'), null) returning id into v_des;
    insert into public.cliente_direcciones(cliente_id, provincia, ciudad, direccion, referencia) values (v_des, v_prov, trim(p->>'ciudad_destino'), trim(p->>'direccion_destino'), nullif(trim(p->>'referencia_destino'),''));
  end if;
  v_num := public.siguiente_numero_guia(v_a.oficina_id);
  insert into public.guias(id, numero, oficina_origen_id, provincia_destino, ciudad_destino, direccion_destino, referencia_destino, remitente_id, destinatario_id, pagador_id, destinatario_nombre, destinatario_telefono,
    descripcion, bultos, peso_kg, valor_declarado, fragil, condicion, total, creado_por, creada_por_cliente)
  values (v_id, v_num, v_a.oficina_id, v_prov, trim(p->>'ciudad_destino'), trim(p->>'direccion_destino'), nullif(trim(p->>'referencia_destino'),''), v_cli.id, v_des, case when v_cond = 'al_cobro' then v_des else v_cli.id end, v_nom, nullif(trim(d->>'telefono'),''),
    trim(p->>'descripcion'), v_bul, (p->>'peso_kg')::numeric, (p->>'valor_declarado')::numeric, coalesce((p->>'fragil')::boolean,false), v_cond::public.condicion_pago, v_total, null, auth.uid());
  insert into public.guia_bultos select v_id, l.ord, t.nombre, (l.j->>'cantidad')::int, t.precio from jsonb_array_elements(p->'lineas') with ordinality l(j,ord) join public.tarifas_cliente t on t.id = (l.j->>'tarifa_id')::uuid;
  insert into public.guia_eventos(guia_id, estado, detalle, nota_interna, oficina_id) values (v_id, 'generada', 'Guía creada por el remitente', 'La creó ' || v_a.nombre || ' desde el portal de clientes', v_a.oficina_id);
  return jsonb_build_object('numero',v_num,'total',v_total,'repetida',false);
end $$;

create or replace function guias_cliente(p_numero text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_cli uuid := public.mi_cliente();
begin
  return coalesce((select jsonb_agg(x.j order by x.creado_en desc) from (
    select g.creado_en, jsonb_build_object('numero',g.numero,'estado',g.estado,'creado_en',g.creado_en,'en_camino',g.enviada_bodega_en is not null,'destinatario_nombre',g.destinatario_nombre,'destinatario_telefono',g.destinatario_telefono,
      'provincia_destino',g.provincia_destino,'ciudad_destino',g.ciudad_destino,'direccion_destino',g.direccion_destino,'referencia_destino',g.referencia_destino,'descripcion',g.descripcion,'bultos',g.bultos,'peso_kg',g.peso_kg,
      'valor_declarado',g.valor_declarado,'fragil',g.fragil,'condicion',g.condicion,'total',g.total,'pagado',g.pagado,'destinatario',jsonb_build_object('identificacion',d.identificacion),
      'remitente',jsonb_build_object('razon_social',c.razon_social,'telefono',c.telefono),'oficina',jsonb_build_object('ciudad',o.ciudad),
      'lineas',coalesce((select jsonb_agg(jsonb_build_object('nombre',b.nombre,'cantidad',b.cantidad,'precio',b.precio) order by b.linea) from public.guia_bultos b where b.guia_id = g.id),'[]')) j
    from public.guias g join public.clientes c on c.id = g.remitente_id join public.clientes d on d.id = g.destinatario_id join public.oficinas o on o.id = g.oficina_origen_id
    where (g.remitente_id = v_cli or (g.pagador_id = v_cli and g.condicion = 'credito')) and (p_numero is null or g.numero = p_numero) order by g.creado_en desc limit 200) x), '[]');
end $$;

create function exigir_pago_cancelada() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'La guía % está como cancelada y falta cobrar $%. Registra el cobro antes de darle salida', new.numero, new.total - new.pagado;
end $$;
create trigger exigir_pago_cancelada before update of estado, enviada_bodega_en on guias for each row
  when (new.condicion = 'pagada' and new.pagado < new.total and (new.estado not in ('generada','anulada') or (new.estado = 'generada' and new.enviada_bodega_en is not null)))
  execute function exigir_pago_cancelada();
revoke execute on function exigir_pago_cancelada() from public, anon, authenticated;
