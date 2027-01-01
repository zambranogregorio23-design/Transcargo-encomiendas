-- como en la API de Supabase: sin WHERE se rechaza. Se omite si la extensión no está instalada
do $$ begin load 'safeupdate'; exception when others then raise notice 'safeupdate no instalado: no se prueba ese bloqueo'; end $$;
-- Prueba de extremo a extremo: estados, dinero, idempotencia y permisos.
\set ON_ERROR_STOP 1
create function t_como(u text) returns void language sql as $$ select set_config('t.uid',u,false) $$;
create function t_falla(q text, patron text) returns void language plpgsql as $$ begin
  begin execute q; exception when others then
    if sqlerrm !~* patron then raise exception 'Error inesperado: % (esperaba %)', sqlerrm, patron; end if; return; end;
  raise exception 'Debió fallar: %', q; end $$;
create function t_igual(a anyelement, b anyelement, m text) returns void language plpgsql as $$ begin
  if a is distinct from b then raise exception '%: % <> %', m, a, b; end if; end $$;
grant execute on function t_como(text), t_falla(text,text), t_igual(anyelement,anyelement,text) to public;
\set A '00000000-0000-0000-0000-0000000000a1'
\set O '00000000-0000-0000-0000-0000000000a2'
\set B '00000000-0000-0000-0000-0000000000a3'
\set C '00000000-0000-0000-0000-0000000000a4'
\set O2 '00000000-0000-0000-0000-0000000000a5'
insert into auth.users values (:'A'),(:'O'),(:'B'),(:'C'),(:'O2');
insert into perfiles select u::uuid, n, r::rol_usuario, (select id from oficinas where codigo = o) from (values
 (:'A','Admin','admin',null),(:'O','Oficina UIO','oficina','UIO'),(:'B','Bodeguero','bodega',null),(:'C','Courier','courier',null),(:'O2','Oficina GYE','oficina','GYE')) v(u,n,r,o);
-- vector de módulo 11 calculado aparte
select t_igual(modulo11('41261533'), 6, 'modulo11');
set role authenticated;
select t_como(:'O');
insert into clientes(id,tipo_identificacion,identificacion,razon_social,credito_aprobado,cupo_credito) values
 ('00000000-0000-0000-0000-0000000000c1','05','1710034065','Remitente Prueba',true,9999),('00000000-0000-0000-0000-0000000000c2','05','0926687856','Destino Prueba',false,0),
 ('00000000-0000-0000-0000-0000000000c3','07','9999999999999','CONSUMIDOR FINAL',false,0);
select t_igual((select cupo_credito from clientes where identificacion='1710034065'), 0::numeric, 'la oficina no se autoaprueba crédito');
select t_igual((select count(*) from clientes where razon_social ilike '%prueba%'),2::bigint,'búsqueda');
select t_falla($$update clientes set cupo_credito=5000 where true$$,'administrador');
\set J '"remitente_id":"00000000-0000-0000-0000-0000000000c1","destinatario_id":"00000000-0000-0000-0000-0000000000c2","provincia_destino":"09","ciudad_destino":"Guayaquil","direccion_destino":"Calle 1","descripcion":"Caja","bultos":2,"detalles":[{"servicio":"CARGA","cantidad":1,"precio":10},{"servicio":"EMBALAJE","cantidad":1,"precio":2.33}]'
select crear_guia(('{"id":"00000000-0000-0000-0000-000000000001","condicion":"pagada","forma_pago":"efectivo","pagador_id":"00000000-0000-0000-0000-0000000000c1",'||:'J'||'}')::jsonb);
select t_igual((crear_guia(('{"id":"00000000-0000-0000-0000-000000000001","condicion":"pagada","forma_pago":"efectivo","pagador_id":"00000000-0000-0000-0000-0000000000c1",'||:'J'||'}')::jsonb)->>'repetida'),'true','idempotente');
select crear_guia(('{"id":"00000000-0000-0000-0000-000000000002","condicion":"al_cobro","pagador_id":"00000000-0000-0000-0000-0000000000c2",'||:'J'||'}')::jsonb);
select t_igual((select count(*) from guias),2::bigint,'dos guías');
select t_igual((select importe_total from facturas order by secuencial limit 1),12.68,'10 + 2.33 + 15% de 2.33');
select t_igual((select right(clave_acceso,1)::int = 0 or length(clave_acceso)=49 from facturas limit 1),true,'clave 49');
select t_igual((select array_agg(numero order by numero) from facturas),array['001-001-000000001','001-001-000000002'],'secuencial');
select t_falla(format('select crear_guia(%L)','{"id":"00000000-0000-0000-0000-000000000003","condicion":"credito","pagador_id":"00000000-0000-0000-0000-0000000000c1",'||:'J'||'}'),'crédito aprobado');
select t_falla($$insert into pagos(guia_id,oficina_id,condicion,forma,monto) select id,oficina_origen_id,'pagada','efectivo',5 from guias limit 1$$,'permission denied');
select t_falla($$update guias set estado='entregada' where true$$,'permission denied');
select t_falla($$select tablero_gerencial('2020-01-01','2030-01-01')$$,'permiso');
select t_falla($$select firma_secreto_id from storage.objects$$,'does not exist');
select t_como(:'O2'); select t_igual((select count(*) from guias),0::bigint,'otra sucursal no ve las guías');
-- recolección: programar, recoger, generar guía y rastrear desde el inicio
select t_como(:'O');
select programar_recoleccion('{"id":"00000000-0000-0000-0000-0000000000f1","cliente_id":"00000000-0000-0000-0000-0000000000c1","provincia":"17","ciudad":"Sangolquí","direccion":"Calle 9","descripcion":"Cajas","bultos":3,"fecha":"2999-01-01","courier_id":"00000000-0000-0000-0000-0000000000a4"}')->>'codigo' as rc \gset
select t_igual(rastrear_guia(:'rc')->>'estado','por_recolectar','portal antes de recoger');
select t_como(:'C'); select t_igual(jsonb_array_length(mis_recolecciones()),1,'recolección asignada');
\set RR '"id":"00000000-0000-0000-0000-0000000000f1","entrega_nombre":"Pedro Páez","bultos":2,"lat":-0.33,"lng":-78.44,"recogido_en":"2026-01-01T09:00:00-05:00"'
select t_falla(format('select registrar_recoleccion(%L)','{'||:'RR'||'}'),'Falta la foto');
insert into storage.objects(bucket_id,name) values('entregas','00000000-0000-0000-0000-0000000000f1/recoleccion/paquete.jpg');
select registrar_recoleccion(('{'||:'RR'||'}')::jsonb); select t_igual(registrar_recoleccion(('{'||:'RR'||'}')::jsonb)->>'repetida','true','recolección idempotente');
select t_como(:'O'); select t_igual(rastrear_guia(:'rc')->>'estado','recolectada','portal tras recoger');
select crear_guia(('{"id":"00000000-0000-0000-0000-0000000000f9","recoleccion_id":"00000000-0000-0000-0000-0000000000f1","facturar":false,"condicion":"al_cobro","pagador_id":"00000000-0000-0000-0000-0000000000c2",'||:'J'||'}')::jsonb);
select t_igual(rastrear_guia(:'rc')->'eventos'->0->>'estado','recolectada','la guía conserva la recolección'); select t_igual(rastrear_guia(:'rc')->>'estado','generada','el código de recolección lleva a la guía');
select t_igual((rastrear_guia(:'rc')::text ~ 'Pedro|Calle 9|Remitente'),false,'recolección sin datos sensibles');
select anular_guia('00000000-0000-0000-0000-0000000000f9','fin de la prueba');
-- crédito: cupo respetado
select t_como(:'A'); update clientes set credito_aprobado=true, cupo_credito=20 where identificacion='1710034065';
select t_como(:'O');
select crear_guia(('{"id":"00000000-0000-0000-0000-000000000004","condicion":"credito","pagador_id":"00000000-0000-0000-0000-0000000000c1",'||:'J'||'}')::jsonb);
select t_falla(format('select crear_guia(%L)','{"id":"00000000-0000-0000-0000-000000000005","condicion":"credito","pagador_id":"00000000-0000-0000-0000-0000000000c1",'||:'J'||'}'),'disponible \$7.32');
select t_falla($$select recibir_en_bodega('x')$$,'permiso');
-- bodega
select numero as n1 from guias where id='00000000-0000-0000-0000-000000000001' \gset
select numero as n2 from guias where id='00000000-0000-0000-0000-000000000002' \gset
select id as uio from oficinas where codigo='UIO' \gset
select t_como(:'O2'); select t_falla(format('select enviar_a_bodega(array[%L]::uuid[],%L)','00000000-0000-0000-0000-000000000001',:'uio'),'no son de tu oficina');
select t_como(:'O'); select t_igual(enviar_a_bodega(array['00000000-0000-0000-0000-000000000001']::uuid[]),1,'oficina da salida'); select t_igual(enviar_a_bodega(array['00000000-0000-0000-0000-000000000001']::uuid[]),0,'sin duplicar');
select t_como(:'B'); select t_igual(jsonb_array_length(por_recibir()),1,'bodega la espera');
select t_igual((select count(*) from guias),0::bigint,'bodega no lee la tabla');
select t_igual(recibir_en_bodega(:'n1')->>'repetida','false','escaneo'); select t_igual(recibir_en_bodega(lower(:'n1'))->>'repetida','true','re-escaneo');
select t_falla($$select despachar('{"id":"00000000-0000-0000-0000-0000000000d1","provincia_destino":"09","placa":"PBA-1234","chofer":"Ch","ayudante":"Ay","guias":["00000000-0000-0000-0000-000000000001","00000000-0000-0000-0000-000000000002"]}')$$,'No están en bodega');
select t_igual(jsonb_array_length(por_recibir()),0,'ya no se espera'); select recibir_en_bodega('001-001-000000002');
select despachar('{"id":"00000000-0000-0000-0000-0000000000d1","provincia_destino":"09","placa":"pba-1234","chofer":"Ch","ayudante":"Courier","costo_viaje":8,"guias":["00000000-0000-0000-0000-000000000001","00000000-0000-0000-0000-000000000002"]}');
select t_igual(recibir_en_bodega(:'n1', now() - interval '1 hour')->>'atrasada','true','lectura atrasada no retrocede');
-- courier
select t_como(:'C');
select t_igual(jsonb_array_length(mis_entregas()),0,'sin asignar no ve nada');
-- el bodeguero asigna carro y courier al dar salida; al volver a bodega queda libre
select t_como(:'B'); select recibir_en_bodega(:'n1');
select despachar('{"id":"00000000-0000-0000-0000-0000000000d2","provincia_destino":"09","placa":"PBA-1234","chofer":"Ch","ayudante":"Courier","courier_id":"00000000-0000-0000-0000-0000000000a4","guias":["00000000-0000-0000-0000-000000000001"]}');
select t_como(:'C'); select t_igual(jsonb_array_length(mis_entregas()),1,'asignada por bodega');
select t_como(:'B'); select recibir_en_bodega(:'n1'); select t_como(:'C'); select t_igual(jsonb_array_length(mis_entregas()),0,'libre al volver');
select t_como(:'B'); select despachar('{"id":"00000000-0000-0000-0000-0000000000d3","provincia_destino":"09","placa":"PBA-1234","chofer":"Ch","ayudante":"Ay","guias":["00000000-0000-0000-0000-000000000001"]}'); select t_como(:'C');
-- corregir un viaje: otro carro, otro courier, sacar y volver a meter carga
select t_como(:'B');
select v->>'id' as vid, v->>'version' as ver from jsonb_array_elements(viajes()) v where v->'guias' @> '[{"id":"00000000-0000-0000-0000-000000000002"}]' \gset
select t_falla(format('select corregir_viaje(%L)','{"id":"'||:'vid'||'","version":9,"guias":[]}'),'ya corrigió');
select corregir_viaje(('{"id":"'||:'vid'||'","version":1,"placa":"gbc-777","chofer":"Otro","ayudante":"Ay","provincia_destino":"09","courier_id":"00000000-0000-0000-0000-0000000000a4","motivo":"carro equivocado","guias":["00000000-0000-0000-0000-000000000002"]}')::jsonb);
select t_igual((select v->>'placa' from jsonb_array_elements(viajes()) v where v->>'id' = :'vid'),'GBC-777','carro corregido');
select t_como(:'C'); select t_igual(jsonb_array_length(mis_entregas()),1,'courier corregido');
select t_como(:'O2'); select t_falla(format('select corregir_viaje(%L)','{"id":"'||:'vid'||'","version":2,"guias":[]}'),'permiso');
select t_como(:'B'); select t_igual(corregir_viaje(('{"id":"'||:'vid'||'","version":2,"guias":[]}')::jsonb)->>'version','3','sacar toda la carga');
select t_igual(jsonb_array_length(inventario_bodega()),1,'la carga vuelve a bodega'); select t_como(:'C'); select t_igual(jsonb_array_length(mis_entregas()),0,'el courier ya no la ve');
select t_como(:'B'); select despachar('{"id":"00000000-0000-0000-0000-0000000000d4","provincia_destino":"09","placa":"PBA-1234","chofer":"Ch","ayudante":"Ay","guias":["00000000-0000-0000-0000-000000000002"]}');
select t_falla($$select despachar('{"id":"00000000-0000-0000-0000-0000000000d5","provincia_destino":"09","placa":"PBA-1234","chofer":"Ch","ayudante":"Ay","salida_en":"2020-01-01T00:00:00Z","guias":["00000000-0000-0000-0000-000000000002"]}')$$,'No están en bodega');
select t_como(:'C');
select t_falla($$select asignar_courier(array['00000000-0000-0000-0000-000000000001'::uuid],'00000000-0000-0000-0000-0000000000a4')$$,'permiso');
select t_como(:'A'); select t_igual(asignar_courier(array['00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002']::uuid[],'00000000-0000-0000-0000-0000000000a4'),2,'gerencia asigna');
select t_falla($$select asignar_courier(array['00000000-0000-0000-0000-000000000001']::uuid[],'00000000-0000-0000-0000-0000000000a3')$$,'courier no es válido');
select t_como(:'C'); select t_igual(jsonb_array_length(mis_entregas()),2,'ruta');
select t_falla($$insert into storage.objects(bucket_id,name) values('entregas','00000000-0000-0000-0000-000000000004/x/paquete.jpg')$$,'row-level');
\set E '"id":"00000000-0000-0000-0000-0000000000e2","guia_id":"00000000-0000-0000-0000-000000000002","recibe_nombre":"María Vera","lat":-2.17,"lng":-79.92,"entregado_en":"2026-01-01T10:00:00-05:00"'
select t_falla(format('select registrar_entrega(%L)','{'||:'E'||'}'),'Falta la foto');
insert into storage.objects(bucket_id,name) select 'entregas','00000000-0000-0000-0000-000000000002/00000000-0000-0000-0000-0000000000e2/'||f||'.jpg' from unnest(array['paquete','receptor','guia_firmada']) f;
select t_falla(format('select registrar_entrega(%L)','{'||replace(:'E','"lat":-2.17,"lng":-79.92,','')||'}'),'entrega_con_ubicacion');
select t_falla(format('select registrar_entrega(%L)','{'||:'E'||'}'),'cobrar \$12.68');
select registrar_entrega(('{'||:'E'||',"cobro_monto":12.68,"cobro_forma":"efectivo"}')::jsonb);
select t_igual(registrar_entrega(('{'||:'E'||'}')::jsonb)->>'repetida','true','entrega idempotente');
-- gastos del courier y verificación de la guía firmada
select registrar_gasto('{"id":"00000000-0000-0000-0000-0000000000c7","categoria":"Peaje","monto":2,"gastado_en":"2026-01-01T09:00:00-05:00"}');
select t_igual(registrar_gasto('{"id":"00000000-0000-0000-0000-0000000000c7","categoria":"Peaje","monto":2,"gastado_en":"2026-01-01T09:00:00-05:00"}')->>'repetido','true','gasto idempotente');
select registrar_gasto('{"id":"00000000-0000-0000-0000-0000000000c8","categoria":"Alimentación","monto":3,"gastado_en":"2026-01-01T09:00:00-05:00"}');
select registrar_gasto('{"id":"00000000-0000-0000-0000-0000000000c9","categoria":"Parqueo","monto":1,"gastado_en":"2026-01-01T09:00:00-05:00"}'); select quitar_gasto('00000000-0000-0000-0000-0000000000c9');
select t_falla($$select registrar_gasto('{"id":"00000000-0000-0000-0000-0000000000ca","categoria":"Otro","monto":1,"gastado_en":"2026-01-01T09:00:00-05:00"}')$$,'check');
select t_igual(jsonb_array_length(mi_caja()->'gastos'),2,'gastos en su caja'); select t_falla($$select verificar_entrega('001-001-000000002')$$,'matriz');
select t_como(:'O2'); select t_falla($$select verificar_entrega('001-001-000000002')$$,'matriz');
reset role; select t_igual(constancia_entrega('001-001-000000002','0926687856')->>'error','La oficina aún está verificando la constancia','constancia antes de verificar'); set role authenticated;
select t_como(:'O'); select t_igual(jsonb_array_length(entregas_por_verificar()),1,'por verificar'); select t_falla(format('select verificar_entrega(%L)',:'n1'),'aún no tiene entrega');
select t_igual(verificar_entrega('001-001-000000002')->>'recibio','María Vera','verificación por escaneo'); select t_igual(verificar_entrega('001-001-000000002')->>'repetida','true','re-escaneo de verificación');
select t_falla($$select constancia_entrega('001-001-000000002','0926687856')$$,'permission denied');
reset role; select t_igual(constancia_entrega('001-001-000000002','0926687856')->>'recibio','María Vera','el cliente ve quién recibió'); select t_igual(jsonb_array_length(constancia_entrega('001-001-000000002','1710034065')->'fotos'),3,'y las fotos');
select t_igual(constancia_entrega('001-001-000000002','1111111111')->>'error' like 'El dato no%',true,'dato ajeno') from generate_series(1,6); select t_igual(constancia_entrega('001-001-000000002','0926687856')->>'error' like 'Demasiados%',true,'freno de intentos');
set role authenticated; select t_como(:'O'); select t_igual((select count(*) from empleados),0::bigint,'la oficina no ve la nómina');
select t_como(:'A'); insert into empleados(nombre,cedula,cargo,sueldo) values ('Chofer Prueba','1710034065','Chofer',600); select t_como(:'B'); select t_igual(personal_viaje()->0->>'nombre','Chofer Prueba','nombres para el viaje');
select t_como(:'C');
-- voucher del cliente y transferencias del courier a la empresa
select t_como(:'O'); select crear_guia(('{"id":"00000000-0000-0000-0000-000000000006","condicion":"al_cobro","pagador_id":"00000000-0000-0000-0000-0000000000c2",'||:'J'||'}')::jsonb); select numero as n6 from guias where id='00000000-0000-0000-0000-000000000006' \gset
select t_como(:'B'); select recibir_en_bodega(:'n6'); select despachar('{"id":"00000000-0000-0000-0000-0000000000d6","provincia_destino":"09","placa":"PBA-1234","chofer":"Ch","ayudante":"Ay","courier_id":"00000000-0000-0000-0000-0000000000a4","guias":["00000000-0000-0000-0000-000000000006"]}');
select t_como(:'C'); insert into storage.objects(bucket_id,name) select 'entregas','00000000-0000-0000-0000-000000000006/00000000-0000-0000-0000-0000000000e6/'||f||'.jpg' from unnest(array['paquete','receptor','guia_firmada']) f;
\set E6 '"id":"00000000-0000-0000-0000-0000000000e6","guia_id":"00000000-0000-0000-0000-000000000006","recibe_nombre":"Juan Vera","lat":-2.17,"lng":-79.92,"entregado_en":"2026-01-01T10:00:00-05:00","cobro_monto":12.68,"cobro_forma":"transferencia"'
select t_falla(format('select registrar_entrega(%L)','{'||:'E6'||'}'),'número del voucher'); select t_falla(format('select registrar_entrega(%L)','{'||:'E6'||',"cobro_referencia":"AB-778899"}'),'foto del voucher');
insert into storage.objects(bucket_id,name) values ('vouchers','00000000-0000-0000-0000-0000000000a4/00000000-0000-0000-0000-0000000000e6.jpg');
select t_falla($$insert into storage.objects(bucket_id,name) values ('vouchers','otro/x.jpg')$$,'row-level');
select registrar_entrega(('{'||:'E6'||',"cobro_referencia":"AB-778899"}')::jsonb);
\set DP '"id":"00000000-0000-0000-0000-0000000000f7","destino":"dueno","monto":4,"depositado_en":"2026-01-01T11:00:00-05:00"'
select t_falla(format('select registrar_deposito(%L)','{'||:'DP'||'}'),'número del voucher'); select t_falla(format('select registrar_deposito(%L)','{'||:'DP'||',"voucher":"ab 778899"}'),'Falta la foto');
insert into storage.objects(bucket_id,name) select 'vouchers','00000000-0000-0000-0000-0000000000a4/00000000-0000-0000-0000-0000000000f'||i||'.jpg' from unnest(array[7,8,9]) i;
select registrar_deposito(('{'||:'DP'||',"voucher":"ab 778899"}')::jsonb); select t_igual(registrar_deposito(('{'||:'DP'||',"voucher":"ab 778899"}')::jsonb)->>'repetido','true','depósito idempotente');
select registrar_deposito('{"id":"00000000-0000-0000-0000-0000000000f8","destino":"oficina","monto":1,"voucher":"555","depositado_en":"2026-01-01T11:00:00-05:00"}'); select registrar_deposito('{"id":"00000000-0000-0000-0000-0000000000f9","destino":"oficina","monto":9,"voucher":"556","depositado_en":"2026-01-01T11:00:00-05:00"}'); select quitar_deposito('00000000-0000-0000-0000-0000000000f9');
select t_igual(jsonb_array_length(mi_caja()->'depositos'),2,'depósitos en su caja'); select t_igual(mi_caja()->'depositos'->0->>'repetido','guía '||:'n6','avisa voucher repetido');
select t_falla($$select voucher_repetido('1','00000000-0000-0000-0000-0000000000f7')$$,'permission denied');
select c->>'id' as pt from jsonb_array_elements(mi_caja()->'cobros') c where c->>'forma'='transferencia' \gset
select t_como(:'O2'); select t_igual((select count(*) from storage.objects where bucket_id='vouchers'),0::bigint,'otra oficina no ve vouchers'); select t_igual((select count(*) from depositos),0::bigint,'ni depósitos');
select t_como(:'O'); select t_igual((select count(*) from storage.objects where bucket_id='vouchers'),4::bigint,'la matriz ve los vouchers');
select t_como(:'C');
-- caja del courier: no entra a ninguna oficina hasta liquidarse en la matriz
select t_igual(((select c from jsonb_array_elements(mi_caja()->'cobros') c where c->>'forma'='efectivo')->>'monto')::numeric,12.68,'cobro en su caja'); select t_falla($$select couriers_por_liquidar()$$,'matriz');
select c->>'id' as pg from jsonb_array_elements(mi_caja()->'cobros') c where c->>'forma'='efectivo' \gset
select t_como(:'O'); select t_igual(jsonb_array_length(reporte_caja('2020-01-01','2030-01-01')->'pagos'),1,'la caja aún no lo cuenta');
select t_como(:'O2'); select t_falla($$select couriers_por_liquidar()$$,'matriz');
select t_falla($$select enviar_cierre('{"id":"00000000-0000-0000-0000-0000000000e1","conteo":{"100":1}}')$$,'permiso');
select t_como(:'C'); select t_falla($$select enviar_cierre('{"id":"00000000-0000-0000-0000-0000000000e1","conteo":{"100":1}}')$$,'No cuadra: faltan'); select t_falla($$select enviar_cierre('{"id":"00000000-0000-0000-0000-0000000000e1","conteo":{"300":1}}')$$,'Revisa'); select t_falla($$select enviar_cierre('{"id":"00000000-0000-0000-0000-0000000000e1","conteo":{"100":-1}}')$$,'Revisa');
select (select sum((x->>'monto')::numeric) from jsonb_array_elements(mi_caja()->'cobros') x where x->>'forma'='efectivo') - (select sum((x->>'monto')::numeric) from jsonb_array_elements(mi_caja()->'gastos') x) - (select sum((x->>'monto')::numeric) from jsonb_array_elements(mi_caja()->'depositos') x) as esp \gset
select t_igual(enviar_cierre('{"id":"00000000-0000-0000-0000-0000000000e1","conteo":{"100":1},"observacion":"Me falta dinero"}')->>'contado','1.00','cierre con diferencia explicada');
select t_igual((enviar_cierre(jsonb_build_object('id','00000000-0000-0000-0000-0000000000e2','conteo',jsonb_build_object('1',(:esp*100)::int)))->>'diferencia')::numeric,0::numeric,'cierre cuadrado reemplaza al anterior'); select t_igual((select count(*) from cierres_courier),1::bigint,'un solo cierre pendiente'); select t_falla($$insert into cierres_courier(id,courier_id,conteo,contado,esperado) values (gen_random_uuid(),auth.uid(),'{}',0,0)$$,'permission denied');
select t_como(:'O2'); select t_igual((select count(*) from cierres_courier),0::bigint,'otra oficina no ve cierres');
select t_como(:'O'); select t_igual((couriers_por_liquidar()->0->'cierre'->>'contado')::numeric,:esp::numeric,'matriz ve el conteo'); select t_igual(jsonb_array_length(couriers_por_liquidar()),1,'matriz lo ve');
select t_falla(format('select liquidar_courier(%L)','{"id":"00000000-0000-0000-0000-0000000000b1","courier_id":"00000000-0000-0000-0000-0000000000a4","gastos":["00000000-0000-0000-0000-0000000000c7"],"rechazados":["00000000-0000-0000-0000-0000000000c8"],"efectivo_recibido":10,"pagos":["'||:'pg'||'"]}'),'diferencia de \$-0.68');
select liquidar_courier(('{"id":"00000000-0000-0000-0000-0000000000b1","courier_id":"00000000-0000-0000-0000-0000000000a4","gastos":["00000000-0000-0000-0000-0000000000c7"],"rechazados":["00000000-0000-0000-0000-0000000000c8"],"depositos":["00000000-0000-0000-0000-0000000000f7"],"depositos_rechazados":["00000000-0000-0000-0000-0000000000f8"],"efectivo_recibido":6.68,"pagos":["'||:'pg'||'"]}')::jsonb);
select t_igual((select liquidacion_id::text from cierres_courier),'00000000-0000-0000-0000-0000000000b1','cierre unido a la liquidación'); select t_igual((reporte_caja('2020-01-01','2030-01-01')->'depositos'->0->>'monto')::numeric,4::numeric,'depósito verificado sale del efectivo'); select t_igual(jsonb_array_length(reporte_caja('2020-01-01','2030-01-01')->'depositos'),1,'el rechazado no cuenta');
select t_igual(jsonb_array_length(couriers_por_liquidar()->0->'cobros'),1,'la transferencia no verificada queda pendiente'); select t_igual((select depositos from liquidaciones),4::numeric,'liquidación con depósito');
select t_igual(cuenta_courier('00000000-0000-0000-0000-0000000000a4','2020-01-01','2030-01-01')->'depositos' @> '[{"estado":"rechazado","monto":1}]',true,'depósito rechazado visible');
select t_igual(liquidar_courier('{"id":"00000000-0000-0000-0000-0000000000b1"}')->>'repetida','true','liquidación idempotente');
select t_falla(format('select liquidar_courier(%L)','{"id":"00000000-0000-0000-0000-0000000000b2","courier_id":"00000000-0000-0000-0000-0000000000a4","efectivo_recibido":12.68,"pagos":["'||:'pg'||'"]}'),'cambiaron');
select t_igual(jsonb_array_length(reporte_caja('2020-01-01','2030-01-01')->'pagos'),2,'ya entró a la matriz');
select t_igual((reporte_caja('2020-01-01','2030-01-01')->'gastos'->0->>'monto')::numeric,2::numeric,'gasto aprobado sale de la caja'); select t_igual((cuenta_courier('00000000-0000-0000-0000-0000000000a4','2020-01-01','2030-01-01')->'gastos'->1->>'estado'),'rechazado','cuenta del courier');
select t_como(:'A'); select t_igual((select codigo::text from oficinas where es_matriz),'UIO','primera oficina = matriz');
update oficinas set es_matriz = true where codigo = 'GYE'; select t_igual((select string_agg(codigo,',') from oficinas where es_matriz),'GYE','cambio de matriz');
update oficinas set es_matriz = true where codigo = 'UIO';
select t_como(:'C');
select reportar_novedad('00000000-0000-0000-0000-000000000001','Local cerrado',now());
select t_igual(jsonb_array_length(mis_entregas()),1,'queda una');
-- siniestros
select t_como(:'B'); \set SI '"id":"00000000-0000-0000-0000-0000000000e9","tipo":"Mojada","bultos_afectados":1,"fotos":["guia","dano1"]'
select t_falla(format('select reportar_siniestro(%L)','{'||:'SI'||',"codigo":"NOEXISTE"}'),'No existe');
select t_falla(format('select reportar_siniestro(%L)','{'||:'SI'||',"codigo":"'||:'n1'||'"}'),'Falta una foto');
insert into storage.objects(bucket_id,name) select 'siniestros','00000000-0000-0000-0000-0000000000a3/00000000-0000-0000-0000-0000000000e9/'||f||'.jpg' from unnest(array['guia','dano1']) f;
select t_falla($$insert into storage.objects(bucket_id,name) values ('siniestros','otro/x/guia.jpg')$$,'row-level');
select t_falla(format('select reportar_siniestro(%L)','{'||replace(:'SI','"guia",','')||',"codigo":"'||:'n1'||'"}'),'foto de la guía');
select t_falla(format('select reportar_siniestro(%L)','{'||replace(:'SI',':1,',':99,')||',"codigo":"'||:'n1'||'"}'),'bultos');
select t_falla(format('select reportar_siniestro(%L)','{'||replace(:'SI','Mojada','Otro')||',"codigo":"'||:'n1'||'"}'),'check');
select t_igual(reportar_siniestro(('{'||:'SI'||',"codigo":"'||:'n1'||'"}')::jsonb)->>'repetido','false','reporte');
select t_igual(reportar_siniestro(('{'||:'SI'||',"codigo":"'||:'n1'||'"}')::jsonb)->>'repetido','true','reporte idempotente');
select t_igual(siniestros_visibles()->0->>'guia',:'n1','bodega lo ve'); select t_igual(siniestros_visibles()->0->>'remitente',null,'bodega sin datos del cliente');
select t_falla($$select verificar_siniestro('00000000-0000-0000-0000-0000000000e9','confirmado','caja mojada')$$,'permiso');
select t_como(:'C'); select t_falla($$select siniestros_visibles()$$,'permiso'); select t_igual((select count(*) from siniestros),0::bigint,'courier no los ve'); select t_falla(format('select reportar_siniestro(%L)','{'||:'SI'||'}'),'permiso');
select t_como(:'O2'); select t_igual(jsonb_array_length(siniestros_visibles()),0,'otra sucursal no lo ve'); select t_igual((select count(*) from storage.objects where bucket_id='siniestros'),0::bigint,'ni sus fotos'); select t_falla($$select verificar_siniestro('00000000-0000-0000-0000-0000000000e9','confirmado','caja mojada')$$,'otra oficina');
select t_como(:'O'); select t_igual((select count(*) from storage.objects where bucket_id='siniestros'),2::bigint,'la oficina ve las fotos'); select t_falla($$select verificar_siniestro('00000000-0000-0000-0000-0000000000e9','confirmado','')$$,'Explica');
select verificar_siniestro('00000000-0000-0000-0000-0000000000e9','confirmado','Se avisó al cliente'); select t_falla($$select verificar_siniestro('00000000-0000-0000-0000-0000000000e9','descartado','otra cosa')$$,'Solo gerencia');
select t_falla($$update siniestros set estado='reportado' where true$$,'permission denied');
select t_como(:'A'); select verificar_siniestro('00000000-0000-0000-0000-0000000000e9','descartado','Empaque sin daño'); select t_igual(siniestros_visibles(:'n1')->0->>'estado','descartado','gerencia corrige');
select t_igual((rastrear_guia(:'n1')::text ~* 'siniestro|mojada'),false,'el público no ve siniestros');
-- público
reset role; set role anon; select t_como('');
select t_igual(rastrear_guia('001-001-000000002')->'entrega'->>'recibio','M. V.','iniciales');
select t_igual((rastrear_guia(:'n1')::text ~ 'Remitente|Destino Prueba|Placa|12.68|Local cerrado'),false,'sin datos sensibles');
select t_falla('select * from guias','permission denied'); select t_falla($$select mi_rol()$$,'permission denied');
-- caja, cierre y tablero
reset role; set role authenticated; select t_como(:'O');
select cerrar_caja(hoy_ec_t, 19.36) from (select (now() at time zone 'America/Guayaquil')::date hoy_ec_t) x;
-- cierres para gerencia
select (now() at time zone 'America/Guayaquil')::date::text as hoy, (select mi_oficina()::text) as uio_id \gset
select t_falla(format('select cierres_gerencia(%L,%L)',:'hoy',:'hoy'),'permiso'); select t_falla(format('select revisar_cierre(%L,%L,%L)',:'uio_id',:'hoy','verificado'),'permiso'); select t_falla($$update cierres_caja set revision='verificado' where true$$,'permission denied');
select t_como(:'A'); select t_igual((c->>'estado')||' '||(c->>'diferencia'),'por_verificar 0.00','cierre visible') from jsonb_array_elements(cierres_gerencia(:'hoy',:'hoy',:'uio_id'::uuid)) c;
select t_igual((c->>'efectivo')::numeric - (c->>'gastos')::numeric - (c->>'depositos')::numeric,(c->>'debe')::numeric,'cuadra con lo guardado') from jsonb_array_elements(cierres_gerencia(:'hoy',:'hoy',:'uio_id'::uuid)) c; select t_igual(jsonb_array_length(c->'recaudos'),1,'recaudo del courier') from jsonb_array_elements(cierres_gerencia(:'hoy',:'hoy',:'uio_id'::uuid)) c;
select t_falla(format('select revisar_cierre(%L,%L,%L)',:'uio_id',:'hoy','observado'),'Escribe qué'); select t_falla(format('select revisar_cierre(%L,%L,%L)',:'uio_id','2020-01-01','verificado'),'aún no cierra'); select t_falla($$select cierres_gerencia('2020-01-01','2026-01-01')$$,'un año');
select revisar_cierre(:'uio_id',:'hoy','observado','Falta un respaldo'); select revisar_cierre(:'uio_id',:'hoy','verificado'); select t_igual(cierres_gerencia(:'hoy',:'hoy',:'uio_id'::uuid)->0->>'estado','verificado','verificado');
select t_como(:'O');
select t_igual((select diferencia from cierres_caja),0::numeric,'cuadre');
select registrar_cobro('00000000-0000-0000-0000-000000000004',5,'transferencia');
select t_igual((select count(*) from pagos where recibido_en > now()),1::bigint,'cobro tras cierre pasa al día siguiente');
select t_falla($$select anular_guia('00000000-0000-0000-0000-000000000004','error de datos')$$,'solo el administrador');
select t_como(:'A'); select anular_guia('00000000-0000-0000-0000-000000000004','error de datos');
select t_igual((select sum(monto) from pagos where guia_id='00000000-0000-0000-0000-000000000004'),0::numeric,'devolución');
select t_igual((tablero_gerencial('2020-01-01','2030-01-01')->'totales'->>'ingresos')::numeric,38.04,'ingresos sin anuladas');
select t_igual((tablero_gerencial('2020-01-01','2030-01-01')->'provincias'->0->>'margen')::numeric,4.68,'margen');
select guardar_firma('firma.p12','secreta','2027-01-01');
-- clientes a crédito: precio fijo y usuario sin acceso interno
\set K '00000000-0000-0000-0000-0000000000ab'
reset role; alter table auth.users add column if not exists email text; insert into auth.users(id) values (:'K'),('00000000-0000-0000-0000-0000000000ac'); insert into accesos_cliente(user_id,cliente_id,oficina_id,nombre) select :'K'::uuid,'00000000-0000-0000-0000-0000000000c1',id,'Compras' from oficinas where codigo='UIO'; set role authenticated;
select t_como(:'O'); select t_falla($$insert into tarifas_cliente(cliente_id,nombre,precio) values ('00000000-0000-0000-0000-0000000000c1','Caja',1)$$,'row-level'); select t_falla($$select creditos_lista()$$,'permiso');
select t_como(:'A'); update clientes set credito_aprobado = true, cupo_credito = saldo from (select 100 + coalesce(sum(total-pagado),0) saldo from guias where pagador_id='00000000-0000-0000-0000-0000000000c1' and condicion='credito' and estado<>'anulada') x where id='00000000-0000-0000-0000-0000000000c1';
insert into tarifas_cliente(id,cliente_id,nombre,precio,provincia) values ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000c1','Caja mediana',4.50,null),('00000000-0000-0000-0000-0000000000d2','00000000-0000-0000-0000-0000000000c1','Saco',8,'09'),('00000000-0000-0000-0000-0000000000d3','00000000-0000-0000-0000-0000000000c2','Ajena',1,null);
select t_falla($$insert into tarifas_cliente(cliente_id,nombre,precio) values ('00000000-0000-0000-0000-0000000000c1','caja mediana ',1)$$,'tarifa_unica');
select t_como(:'K'); select t_igual(mi_acceso_cliente()->>'nombre','Compras','acceso'); select t_igual(jsonb_array_length(portal_cliente()->'tarifas'),2,'solo sus tarifas');
select t_igual((select count(*) from guias)+(select count(*) from clientes)+(select count(*) from perfiles)+(select count(*) from tarifas_cliente)+(select count(*) from accesos_cliente)+(select count(*) from pagos)+(select count(*) from empresa)+(select count(*) from storage.objects),0::bigint,'el cliente no lee tablas internas');
select t_falla($$select crear_guia('{}')$$,'permiso'); select t_falla($$select inventario_bodega()$$,'permiso'); select t_falla($$select reporte_caja('2020-01-01','2030-01-01')$$,'permiso'); select t_falla($$select creditos_lista()$$,'permiso');
\set G '"id":"00000000-0000-0000-0000-0000000000fa","provincia_destino":"09","ciudad_destino":"Guayaquil","direccion_destino":"Calle 9 y Av. 1","descripcion":"Repuestos","total":0.01,"destinatario":{"tipo_identificacion":"05","identificacion":"0926687856","nombre":"Otro Nombre","telefono":"0990000000"}'
select t_falla(format('select crear_guia_cliente(%L)','{'||:'G'||'}'),'cuántos bultos'); select t_falla(format('select crear_guia_cliente(%L)','{'||:'G'||',"lineas":[{"tarifa_id":"00000000-0000-0000-0000-0000000000d3","cantidad":1}]}'),'tarifa'); select t_falla(format('select crear_guia_cliente(%L)','{'||:'G'||',"lineas":[{"tarifa_id":"00000000-0000-0000-0000-0000000000d1","cantidad":-1}]}'),'cantidad');
select t_falla(format('select crear_guia_cliente(%L)','{'||replace(:'G','"09"','"17"')||',"lineas":[{"tarifa_id":"00000000-0000-0000-0000-0000000000d2","cantidad":1}]}'),'no aplica'); select t_falla(format('select crear_guia_cliente(%L)','{'||:'G'||',"lineas":[{"tarifa_id":"00000000-0000-0000-0000-0000000000d1","cantidad":50}]}'),'Supera tu cupo');
select t_igual((crear_guia_cliente(('{'||:'G'||',"lineas":[{"tarifa_id":"00000000-0000-0000-0000-0000000000d1","cantidad":3,"precio":0.01},{"tarifa_id":"00000000-0000-0000-0000-0000000000d2","cantidad":2,"precio":0.01}]}')::jsonb)->>'total')::numeric,29.50,'precio acordado, no el enviado');
select t_igual(crear_guia_cliente(('{'||:'G'||',"lineas":[]}')::jsonb)->>'repetida','true','idempotente'); select t_igual((guias_cliente()->0->>'bultos')::int,5,'bultos sumados'); select t_igual((portal_cliente()->>'cupo')::numeric-(portal_cliente()->>'saldo')::numeric,70.50,'cupo disponible');
select guias_cliente()->0->>'numero' as nk \gset
select t_falla($$update tarifas_cliente set precio=0.01 where true$$,'x') where false; update tarifas_cliente set precio = 0.01 where true; select t_igual((portal_cliente()->'tarifas'->0->>'precio')::numeric,4.50,'el cliente no cambia precios');
select t_como('00000000-0000-0000-0000-0000000000ac'); select t_falla($$select guias_cliente()$$,'permiso'); select t_falla($$select portal_cliente()$$,'permiso');
select t_como(:'B'); select recibir_en_bodega(:'nk'); select t_como(:'A'); update tarifas_cliente set precio = 10 where id='00000000-0000-0000-0000-0000000000d1'; select t_igual((creditos_lista()->0->>'saldo') is not null,true,'gerencia ve saldos'); update accesos_cliente set activo=false where user_id=:'K';
select t_como(:'K'); select t_falla($$select guias_cliente()$$,'permiso'); select t_como(:'A'); update accesos_cliente set activo=true where user_id=:'K'; select t_como(:'K'); select t_igual((guias_cliente(:'nk')->0->>'total')::numeric,29.50,'cambiar tarifa no altera la guía'); select t_igual((select razon_social from clientes where identificacion='0926687856'),null,'sin leer clientes');
select t_como(:'A'); select t_igual((select razon_social from clientes where identificacion='0926687856'),'Destino Prueba','no altera la ficha existente');
-- el cliente elige la forma de pago
select t_como(:'A'); update clientes set credito_aprobado=false where id='00000000-0000-0000-0000-0000000000c1'; select t_como(:'K');
\set L ',"lineas":[{"tarifa_id":"00000000-0000-0000-0000-0000000000d2","cantidad":2}]'
select t_falla(format('select crear_guia_cliente(%L)','{'||replace(:'G','00fa"','00fb"')||:'L'||',"condicion":"credito"}'),'crédito no está activo'); select t_falla(format('select crear_guia_cliente(%L)','{'||replace(:'G','00fa"','00fb"')||:'L'||',"condicion":"gratis"}'),'forma de pago');
select crear_guia_cliente(('{'||replace(:'G','00fa"','00fb"')||:'L'||',"condicion":"pagada","pagado":16}')::jsonb)->>'numero' as np \gset
select crear_guia_cliente(('{'||replace(:'G','00fa"','00fc"')||:'L'||',"condicion":"al_cobro"}')::jsonb)->>'numero' as nq \gset
select t_igual((guias_cliente(:'np')->0->>'pagado')::numeric,0::numeric,'cancelada nace sin cobrar'); select t_igual(jsonb_array_length(guias_cliente(:'nq')),1,'ve sus guías por cobrar'); select t_igual(guias_cliente(:'nq')->0->>'condicion','al_cobro','por cobrar');
select t_como(:'A'); select t_igual((select pagador_id=destinatario_id from guias where numero=:'nq'),true,'por cobrar paga quien recibe');
select t_falla($$select enviar_a_bodega(array['00000000-0000-0000-0000-0000000000fb']::uuid[])$$,'falta cobrar'); select t_como(:'B'); select t_falla(format('select recibir_en_bodega(%L)',:'np'),'falta cobrar');
select t_como(:'A'); select registrar_cobro('00000000-0000-0000-0000-0000000000fb',16,'efectivo'); select t_igual(enviar_a_bodega(array['00000000-0000-0000-0000-0000000000fb','00000000-0000-0000-0000-0000000000fc']::uuid[]),2,'cobrada sale; por cobrar sale');
update clientes set credito_aprobado=true where id='00000000-0000-0000-0000-0000000000c1';
-- camiones, domicilio y usuarios: solo gerencia
select t_como(:'A'); insert into camiones(id,placa,anio,marca,chasis,chofer,valor_mensual) values ('00000000-0000-0000-0000-0000000000e1','ABC-1234',2018,'Hino','JHDFC4JKU8XX12345','Marco Ruiz',800);
select t_falla($$insert into camiones(placa,anio,marca,chasis,chofer,valor_mensual) values ('ABC-1234',2018,'Hino','OTRO12345','Marco Ruiz',800)$$,'duplicate'); select t_falla($$insert into camiones(placa,anio,marca,chasis,chofer,valor_mensual) values ('abc1',2018,'Hino','OTRO12345','Marco Ruiz',800)$$,'camiones_placa_check');
\set M '"camion_id":"00000000-0000-0000-0000-0000000000e1","mes":"2026-12-01","forma":"efectivo","pagado_el":"2026-01-05"'
select t_igual((pagar_camion(('{"id":"00000000-0000-0000-0000-0000000000f1","tipo":"adelanto","monto":200,'||:'M'||'}')::jsonb)->>'falta')::numeric,600.00,'adelanto'); select t_igual(pagar_camion(('{"id":"00000000-0000-0000-0000-0000000000f1","tipo":"adelanto","monto":200,'||:'M'||'}')::jsonb)->>'repetido','true','no duplica');
update camiones set valor_mensual=900 where placa='ABC-1234'; select t_falla(format('select pagar_camion(%L)','{"id":"00000000-0000-0000-0000-0000000000f2","tipo":"parcial","monto":600.01,'||:'M'||'}'),'lo que falta de ese mes');
select t_falla(format('select pagar_camion(%L)','{"id":"00000000-0000-0000-0000-0000000000f2","tipo":"parcial","monto":-5,'||:'M'||'}'),'valor pagado');
select pagar_camion(('{"id":"00000000-0000-0000-0000-0000000000f2","tipo":"parcial","monto":100,'||:'M'||'}')::jsonb); select t_igual((pagar_camion(('{"id":"00000000-0000-0000-0000-0000000000f3","tipo":"total","monto":1,'||:'M'||'}')::jsonb)->>'monto')::numeric,500.00,'total paga lo que falta');
select t_falla(format('select pagar_camion(%L)','{"id":"00000000-0000-0000-0000-0000000000f4","tipo":"parcial","monto":1,'||:'M'||'}'),'pagado por completo'); select anular_pago_camion('00000000-0000-0000-0000-0000000000f3','Se registró mal'); select t_igual((pagar_camion(('{"id":"00000000-0000-0000-0000-0000000000f4","tipo":"total",'||:'M'||'}')::jsonb)->>'monto')::numeric,500.00,'anular libera');
select t_falla($$update camion_pagos set monto=1 where true$$,'permission denied'); select t_igual(jsonb_typeof(usuarios_lista()->0->'nombre'),'string','lista de usuarios');
select t_como(:'B'); select t_igual(camiones_viaje(),'[{"placa":"ABC-1234","chofer":"Marco Ruiz","capacidad_kg":null}]'::jsonb,'bodega solo ve placa y chofer'); select t_igual((select count(*) from camiones)+(select count(*) from camion_pagos)+(select count(*) from empleados),0::bigint,'bodega no ve valores'); select t_falla($$select usuarios_lista()$$,'permiso');
select t_como(:'C'); select t_falla($$select camiones_viaje()$$,'permiso'); select t_falla(format('select pagar_camion(%L)','{'||:'M'||'}'),'permiso'); select t_como(:'O'); select t_falla($$select usuarios_lista()$$,'permiso'); select t_falla($$select anular_pago_camion('00000000-0000-0000-0000-0000000000f4','porque sí')$$,'permiso');
-- editar usuarios
select t_como(:'O'); select t_falla(format('select editar_usuario(%L,%L)',:'O','Otro Nombre'),'permiso'); select t_como(:'K'); select t_falla(format('select editar_usuario(%L,%L)',:'K','Otro Nombre'),'permiso');
select t_como(:'A'); select t_falla(format('select editar_usuario(%L,%L,%L)',:'A','Jefe Uno','courier'),'propio rol'); select editar_usuario(:'A','Jefe Editado','admin'); select t_igual((select nombre from perfiles where id=:'A'),'Jefe Editado','se edita a sí mismo');
select t_falla(format('select editar_usuario(%L,%L,%L)',:'B','Bodega Uno','oficina'),'Elige la oficina'); select editar_usuario(:'B','Bodega Editada','bodega'); select t_igual((select rol::text||nombre from perfiles where id=:'B'),'bodegaBodega Editada','edita bodega');
select editar_usuario(:'K','Compras Editado',null,(select id from oficinas where codigo='UIO')); select t_igual((select nombre from accesos_cliente where user_id=:'K'),'Compras Editado','edita cliente'); select t_igual((select count(*) from perfiles where id=:'K'),0::bigint,'cliente nunca es personal');
reset role; update guias set courier_id=:'C', estado='en_ruta' where numero=:'nq'; set role authenticated; select t_falla(format('select editar_usuario(%L,%L,%L)',:'C','Courier Uno','bodega'),'pendientes'); select editar_usuario(:'C','Courier Editado','courier');
-- rutas
select t_como(:'O'); select t_falla($$select rutas_entregas()$$,'permiso'); select t_falla($$select rutas_avance()$$,'permiso'); select t_como(:'C'); select t_falla($$select ubicar_punto('guia',gen_random_uuid(),-1,-79)$$,'permiso'); select t_como(:'K'); select t_falla($$select despachar_ruta('{}')$$,'permiso');
select t_como(:'A'); \set RU '"provincia_destino":"09","ciudad_destino":"Guayaquil","direccion_destino":"Calle 1","descripcion":"Caja","bultos":2,"condicion":"al_cobro","pagador_id":"00000000-0000-0000-0000-0000000000c2","remitente_id":"00000000-0000-0000-0000-0000000000c1","destinatario_id":"00000000-0000-0000-0000-0000000000c2","detalles":[{"servicio":"CARGA","cantidad":1,"precio":10}],"facturar":false'
select crear_guia(('{"oficina_id":"'||(select id from oficinas where codigo='UIO')||'","id":"00000000-0000-0000-0000-0000000001'||n||'",'||:'RU'||'}')::jsonb)->>'numero' from generate_series(11,13) n;
select max(numero) filter (where id::text like '%111') as ra, max(numero) filter (where id::text like '%112') as rb, max(numero) filter (where id::text like '%113') as rc from guias where id::text like '00000000-0000-0000-0000-00000000011_' \gset
select t_como(:'B'); select recibir_en_bodega(:'ra'); select recibir_en_bodega(:'rb'); select recibir_en_bodega(:'rc');
select t_igual((select count(*) from jsonb_array_elements(rutas_entregas()->'entregas') x where x->>'id' like '%-00000000011_'),3::bigint,'carga para rutas'); select t_igual((select bool_and(x->'sugerida' <> 'null') from jsonb_array_elements(rutas_entregas()->'entregas') x where x->>'id' like '%-00000000011_'),true,'sugiere donde ya se entregó');
select t_falla($$select ubicar_punto('guia','00000000-0000-0000-0000-000000000111',40,-3)$$,'fuera de Ecuador'); select t_falla($$select ubicar_punto('guia',gen_random_uuid(),-1,-79)$$,'No se encontró'); select ubicar_punto('guia','00000000-0000-0000-0000-000000000111',-2.1,-79.9,true); select ubicar_punto('guia','00000000-0000-0000-0000-000000000112',-2.2,-79.8);
select despachar_ruta(('{"id":"00000000-0000-0000-0000-0000000001d1","provincia_destino":"09","placa":"ABC-1234","chofer":"Marco Ruiz","ayudante":"Sin ayudante","courier_id":"'||:'C'||'","distancia_km":42.5,"fin_estimado":"2027-01-01T18:00:00-05:00","paradas":[{"guia_id":"00000000-0000-0000-0000-000000000113","llegada":"2027-01-01T09:00:00-05:00","lat":-2.15,"lng":-79.85},{"guia_id":"00000000-0000-0000-0000-000000000111","llegada":"2027-01-01T10:00:00-05:00"},{"guia_id":"00000000-0000-0000-0000-000000000112","llegada":"2027-01-01T11:00:00-05:00"}]}')::jsonb);
select t_igual((select string_agg(right(x->>'id',3),',' order by n) from jsonb_array_elements((select v->'guias' from jsonb_array_elements(viajes()) v where v->>'id'='00000000-0000-0000-0000-0000000001d1')) with ordinality y(x,n)),'113,111,112','el manifiesto sigue la ruta');
select t_igual((select jsonb_array_length(r->'paradas') from jsonb_array_elements(rutas_avance()) r where (r->>'distancia_km')::numeric=42.5),3,'avance');
select t_como(:'C'); select t_igual((select string_agg(right(x->>'id',3)||coalesce(x->>'orden','-')||case when x->>'lat' is null then 'x' else '' end,',' order by n) from jsonb_array_elements(mis_entregas()) with ordinality y(x,n) where x->>'id' like '%-00000000011_'),'1131,1112x,1123','el courier ve el orden, sin puntos dudosos');
-- licencia: ni el administrador del cliente puede tocarla
select t_igual(estado_licencia()->>'estado','activa','sin vencimiento'); select t_igual(estado_licencia()->>'proveedor','false','admin no es proveedor');
select t_falla($$select administrar_licencia('{"accion":"reactivar"}')$$,'Solo el proveedor'); select t_falla($$update licencia set vence=null where true$$,'permission denied'); select t_falla($$insert into proveedores values (auth.uid())$$,'permission denied');
reset role; insert into auth.users values ('00000000-0000-0000-0000-0000000000aa'); insert into proveedores values ('00000000-0000-0000-0000-0000000000aa'); set role authenticated; select t_como('00000000-0000-0000-0000-0000000000aa');
select t_igual(administrar_licencia('{"accion":"renovar","meses":1,"nota":"Pago enero"}')->>'vence',(((now() at time zone 'America/Guayaquil')::date + interval '1 month')::date)::text,'un mes');
select t_igual(administrar_licencia('{"accion":"renovar","meses":2}')->>'vence',((((now() at time zone 'America/Guayaquil')::date + interval '1 month')::date + interval '2 months')::date)::text,'suma sobre lo pagado');
select t_igual((administrar_licencia(jsonb_build_object('accion','datos','cliente','Cliente','contacto','099','vence',(now() at time zone 'America/Guayaquil')::date + v,'dias_aviso',5,'dias_gracia',5))->>'estado'),e,'día '||v) from (values (10,'activa'),(5,'por_vencer'),(0,'por_vencer'),(-1,'gracia'),(-5,'gracia'),(-6,'suspendida')) x(v,e);
select t_igual((select count(*) from guias),0::bigint,'el proveedor no ve los envíos del cliente');
select t_como(:'O'); select t_falla(format('select crear_guia(%L)','{"id":"00000000-0000-0000-0000-000000000009","condicion":"pagada","forma_pago":"efectivo","pagador_id":"00000000-0000-0000-0000-0000000000c1",'||:'J'||'}'),'Servicio suspendido'); select t_igual(estado_licencia()->>'cliente',null,'el cliente no ve datos internos');
select t_falla($$select programar_recoleccion('{"id":"00000000-0000-0000-0000-0000000000f9","cliente_id":"00000000-0000-0000-0000-0000000000c1","provincia":"17","ciudad":"Quito","direccion":"Calle 9","descripcion":"Cajas","bultos":3,"fecha":"2999-01-01"}')$$,'Servicio suspendido');
select t_como(:'B'); select recibir_en_bodega(:'n1'); select despachar('{"id":"00000000-0000-0000-0000-0000000000da","provincia_destino":"09","placa":"PBA-1234","chofer":"Ch","ayudante":"Ay","guias":["00000000-0000-0000-0000-000000000001"]}'); -- lo ya recibido sí se termina
select t_como('00000000-0000-0000-0000-0000000000aa'); select t_igual(administrar_licencia('{"accion":"renovar","meses":1}')->>'estado','activa','pago reactiva'); select t_falla($$select administrar_licencia('{"accion":"suspender"}')$$,'motivo'); select t_igual(administrar_licencia('{"accion":"suspender","motivo":"Incumplimiento"}')->>'estado','suspendida','suspensión manual'); select t_igual(administrar_licencia('{"accion":"reactivar"}')->>'estado','activa','reactivar');
select t_como(:'O'); select crear_guia(('{"id":"00000000-0000-0000-0000-000000000009","condicion":"pagada","forma_pago":"efectivo","pagador_id":"00000000-0000-0000-0000-0000000000c1",'||:'J'||'}')::jsonb);
reset role; select t_igual((select v from vault.s),'secreta','vault');
\echo 'OK: todas las pruebas pasaron'
