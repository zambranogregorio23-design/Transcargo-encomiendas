-- 0017 · Supabase rechaza en la API todo DELETE o UPDATE sin WHERE (extensión safeupdate).
-- crear_guia hacía dos sobre su tabla temporal: vaciarla y calcular el IVA de cada línea.
do $$
declare v text := pg_get_functiondef('public.crear_guia(jsonb)'::regprocedure); a text := 'delete from pg_temp._lineas;'; b text := 'update pg_temp._lineas set iva = round(base * iva_tarifa / 100, 2);';
begin
  if position(a in v) = 0 or position(b in v) = 0 then raise exception 'crear_guia no tiene el texto esperado'; end if;
  execute replace(replace(v, a, rtrim(a,';') || ' where true;'), b, rtrim(b,';') || ' where true;');
end $$;
